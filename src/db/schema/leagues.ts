import {
  pgTable,
  uuid,
  text,
  timestamp,
  boolean,
  integer,
  uniqueIndex,
  index,
  date,
} from 'drizzle-orm/pg-core';
import { authUsers } from './auth';

export const leagues = pgTable('leagues', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  description: text('description'),
  slug: text('slug').notNull().unique(),
  sport: text('sport').notNull().default('football'),
  format: text('format').notNull().default('redraft'),
  commissionerId: uuid('commissioner_id').references(() => authUsers.id).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  financialVisibility: text('financial_visibility'),
  paymentInstructions: text('payment_instructions'),
  currency: text('currency').default('USD'),
  /** Public hall of fame link token; NULL while sharing is off (migration 0022). */
  hallOfFameToken: text('hall_of_fame_token'),
}, (table) => [
  uniqueIndex('leagues_slug_idx').on(table.slug),
]);

export const leagueSeasons = pgTable('league_seasons', {
  id: uuid('id').primaryKey().defaultRandom(),
  leagueId: uuid('league_id').references(() => leagues.id).notNull(),
  seasonYear: integer('season_year').notNull(),
  isCurrent: boolean('is_current').default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex('league_seasons_league_year_idx').on(table.leagueId, table.seasonYear),
]);

export type League = typeof leagues.$inferSelect;
export type NewLeague = typeof leagues.$inferInsert;
export type LeagueSeason = typeof leagueSeasons.$inferSelect;
export type NewLeagueSeason = typeof leagueSeasons.$inferInsert;
/** Key dates (migration 0021): draft, trade deadline, playoffs and so on. */
export const leagueEvents = pgTable('league_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  leagueId: uuid('league_id').references(() => leagues.id).notNull(),
  title: text('title').notNull(),
  kind: text('kind').default('other').notNull(),
  eventDate: date('event_date').notNull(),
  notes: text('notes'),
  createdBy: uuid('created_by').references(() => authUsers.id).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, (table) => [
  index('league_events_league_date_idx').on(table.leagueId, table.eventDate),
]);

export type LeagueEvent = typeof leagueEvents.$inferSelect;
export type NewLeagueEvent = typeof leagueEvents.$inferInsert;
