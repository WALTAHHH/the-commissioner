/**
 * A small in-memory stand-in for the Supabase service-role client, for the
 * plain tsx test scripts (no test runner, no database, no network).
 *
 * It covers only the PostgREST builder calls the app uses: select / insert /
 * update / delete, the filters eq, is, gt, gte, in, plus limit, order,
 * maybeSingle and single. Each table can declare its columns: a select or
 * write naming an unknown column fails with PGRST204, as PostgREST does.
 * Unique keys can be declared too, and a write that breaks one fails with
 * 23505. `rpc` calls a handler the test registers. A table listed in
 * `missingTables` fails with PGRST205, as an unapplied migration does.
 *
 * It is a model, not Postgres: no foreign keys, no triggers, no types.
 */

export type Row = Record<string, unknown>
type DbError = { code: string; message: string }
type Result = { data: unknown; error: DbError | null }

export interface TableSpec {
  columns: readonly string[]
  /** Each entry is a set of columns that must be unique together (NULLs never collide). */
  unique?: readonly (readonly string[])[]
}

type Filter = (row: Row) => boolean
type RpcHandler = (args: Record<string, unknown>, db: FakeSupabase) => Result

let idCounter = 0
export function fakeId(): string {
  idCounter += 1
  // Shaped like a uuid so isUuid() style checks pass.
  return `00000000-0000-4000-8000-${idCounter.toString(16).padStart(12, '0')}`
}

function unknownColumn(table: string, column: string): DbError {
  return {
    code: 'PGRST204',
    message: `Could not find the '${column}' column of '${table}' in the schema cache`,
  }
}

function parseColumns(select: string | undefined): string[] | '*' {
  if (!select || select.trim() === '*') return '*'
  return select
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean)
}

class Query implements PromiseLike<Result> {
  private filters: Filter[] = []
  private filterColumns: string[] = []
  private op: 'select' | 'insert' | 'update' | 'delete' = 'select'
  private payload: Row | Row[] | null = null
  private returning: string[] | '*' | null = null
  private limitN: number | null = null
  private orderBy: { column: string; ascending: boolean } | null = null
  private mode: 'many' | 'maybeSingle' | 'single' = 'many'

  constructor(
    private readonly db: FakeSupabase,
    private readonly table: string,
  ) {}

  select(columns?: string): this {
    if (this.op === 'select') {
      this.returning = parseColumns(columns)
    } else {
      // insert/update/delete(...).select(...) returns the written rows.
      this.returning = parseColumns(columns)
    }
    return this
  }

  insert(values: Row | Row[]): this {
    this.op = 'insert'
    this.payload = values
    return this
  }

  update(values: Row): this {
    this.op = 'update'
    this.payload = values
    return this
  }

  delete(): this {
    this.op = 'delete'
    return this
  }

  private addFilter(column: string, fn: Filter): this {
    this.filterColumns.push(column)
    this.filters.push(fn)
    return this
  }

  eq(column: string, value: unknown): this {
    return this.addFilter(column, (r) => r[column] === value)
  }
  is(column: string, value: null | boolean): this {
    return this.addFilter(column, (r) => (r[column] ?? null) === value)
  }
  gt(column: string, value: string | number): this {
    return this.addFilter(column, (r) => r[column] != null && (r[column] as string | number) > value)
  }
  gte(column: string, value: string | number): this {
    return this.addFilter(column, (r) => r[column] != null && (r[column] as string | number) >= value)
  }
  in(column: string, values: readonly unknown[]): this {
    return this.addFilter(column, (r) => values.includes(r[column]))
  }
  limit(n: number): this {
    this.limitN = n
    return this
  }
  order(column: string, options?: { ascending?: boolean }): this {
    this.orderBy = { column, ascending: options?.ascending ?? true }
    return this
  }
  maybeSingle(): PromiseLike<Result> {
    this.mode = 'maybeSingle'
    return this
  }
  single(): PromiseLike<Result> {
    this.mode = 'single'
    return this
  }

  then<A = Result, B = never>(
    onFulfilled?: ((value: Result) => A | PromiseLike<A>) | null,
    onRejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    let result: Result
    try {
      result = this.run()
    } catch (err) {
      return Promise.reject(err).then(onFulfilled, onRejected)
    }
    this.db.log.push({ table: this.table, op: this.op, error: result.error?.code ?? null })
    return Promise.resolve(result).then(onFulfilled, onRejected)
  }

  private run(): Result {
    if (this.db.missingTables.has(this.table)) {
      return {
        data: null,
        error: {
          code: 'PGRST205',
          message: `Could not find the table 'public.${this.table}' in the schema cache`,
        },
      }
    }
    const spec = this.db.specs[this.table]
    const rows = this.db.tables[this.table] ?? (this.db.tables[this.table] = [])
    const known = (c: string) => !spec || spec.columns.includes(c)

    for (const c of this.filterColumns) {
      if (!known(c)) return { data: null, error: unknownColumn(this.table, c) }
    }
    if (Array.isArray(this.returning)) {
      for (const c of this.returning) {
        if (!known(c)) return { data: null, error: unknownColumn(this.table, c) }
      }
    }

    const matches = () => rows.filter((r) => this.filters.every((f) => f(r)))
    let out: Row[]

    if (this.op === 'select') {
      out = matches()
    } else if (this.op === 'insert') {
      const incoming = Array.isArray(this.payload) ? this.payload : [this.payload ?? {}]
      out = []
      for (const values of incoming) {
        for (const c of Object.keys(values)) {
          if (!known(c)) return { data: null, error: unknownColumn(this.table, c) }
        }
        const row: Row = { ...this.db.defaults(this.table), ...values }
        const clash = this.db.uniqueClash(this.table, row, null)
        if (clash) return { data: null, error: clash }
        rows.push(row)
        out.push(row)
      }
    } else if (this.op === 'update') {
      const values = this.payload as Row
      for (const c of Object.keys(values)) {
        if (!known(c)) return { data: null, error: unknownColumn(this.table, c) }
      }
      const targets = matches()
      for (const row of targets) {
        const clash = this.db.uniqueClash(this.table, { ...row, ...values }, row)
        if (clash) return { data: null, error: clash }
      }
      for (const row of targets) Object.assign(row, values)
      out = targets
    } else {
      const targets = matches()
      this.db.tables[this.table] = rows.filter((r) => !targets.includes(r))
      out = targets
    }

    if (this.orderBy) {
      const { column, ascending } = this.orderBy
      out = [...out].sort((a, b) => {
        const x = a[column] as string
        const y = b[column] as string
        return (x < y ? -1 : x > y ? 1 : 0) * (ascending ? 1 : -1)
      })
    }
    if (this.limitN !== null) out = out.slice(0, this.limitN)

    // Writes return no rows unless .select() was chained (PostgREST default).
    if (this.op !== 'select' && this.returning === null) {
      return { data: null, error: null }
    }
    const projected = out.map((r) => project(r, this.returning ?? '*'))

    if (this.mode === 'many') return { data: projected, error: null }
    if (projected.length > 1) {
      return { data: null, error: { code: 'PGRST116', message: 'multiple rows returned' } }
    }
    if (projected.length === 0 && this.mode === 'single') {
      return { data: null, error: { code: 'PGRST116', message: 'no rows returned' } }
    }
    return { data: projected[0] ?? null, error: null }
  }
}

function project(row: Row, columns: string[] | '*'): Row {
  if (columns === '*') return { ...row }
  const out: Row = {}
  for (const c of columns) out[c] = row[c] ?? null
  return out
}

export class FakeSupabase {
  tables: Record<string, Row[]> = {}
  specs: Record<string, TableSpec> = {}
  rpcs: Record<string, RpcHandler> = {}
  /** Tables that answer PGRST205, as for a migration not applied yet. */
  missingTables = new Set<string>()
  /** Every finished builder call, in order: handy for asserting what ran. */
  log: { table: string; op: string; error: string | null }[] = []

  constructor(specs: Record<string, TableSpec>) {
    this.specs = specs
    for (const name of Object.keys(specs)) this.tables[name] = []
  }

  defaults(table: string): Row {
    const spec = this.specs[table]
    const row: Row = {}
    if (spec?.columns.includes('id')) row.id = fakeId()
    if (spec?.columns.includes('created_at')) row.created_at = new Date().toISOString()
    return row
  }

  uniqueClash(table: string, candidate: Row, self: Row | null): DbError | null {
    const keys = this.specs[table]?.unique ?? []
    for (const key of keys) {
      if (key.some((c) => candidate[c] == null)) continue
      const other = (this.tables[table] ?? []).find(
        (r) => r !== self && key.every((c) => r[c] === candidate[c]),
      )
      if (other) {
        return {
          code: '23505',
          message: `duplicate key value violates unique constraint on ${table} (${key.join(', ')})`,
        }
      }
    }
    return null
  }

  seed(table: string, row: Row): Row {
    const full = { ...this.defaults(table), ...row }
    ;(this.tables[table] ??= []).push(full)
    return full
  }

  from(table: string): Query {
    return new Query(this, table)
  }

  async rpc(name: string, args: Record<string, unknown>): Promise<Result> {
    const handler = this.rpcs[name]
    if (!handler) {
      return {
        data: null,
        error: { code: 'PGRST202', message: `Could not find the function public.${name}` },
      }
    }
    return handler(args, this)
  }
}
