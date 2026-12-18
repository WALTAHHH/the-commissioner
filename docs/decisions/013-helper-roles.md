# 013: Co-commissioner and treasurer roles

## Context
Matt picked "co-commissioner and treasurer roles" from the feature list (2026-12-18). The Phase 1 table (decision 008) let only the commissioner manage anything; the spec's other roles acted as members. `league_members.role` already accepted `co_commissioner` and `treasurer` (placeholder slots could carry them), but nothing used them and nothing could set them on an existing member.

## Decision
- `decide()` in `src/lib/auth/authorize.ts` gains two action lists:
  - `MONEY_ACTIONS`: the full finances view, obligations, payments, prizes and dues reminders. Treasurer and co-commissioner.
  - `LEAGUE_MANAGER_ACTIONS`: rules, polls, disputes, decisions, history records, announcements and key dates. Co-commissioner only.
- Everything else stays with the commissioner: members, invitations, roles, league settings and payment instructions, season rollover, integrations (ESPN cookies), hall of fame sharing, the season checklist. Those actions are in neither list, so they are denied to helper roles by default.
- A role counts only on an active membership row, as before. A removed treasurer has no powers.
- Write actions that checked `leagues.commissioner_id` directly for these areas (prizes, reminders, announcements, key dates) now call `authorize()` with a named action, like the rest.
- `loadLeagueContext` adds `canManageMoney` and `canManageLeague`, worked out by the same `decide()`, so pages show controls exactly when the action would allow them.
- Only `leagues.commissioner_id` may change roles (`setMemberRole` in `app/actions/members.ts`), never a co-commissioner. The roles on offer are member, co-commissioner, treasurer and guest; nobody can be made commissioner, and the commissioner's own row cannot be changed.

## Alternatives
- The full permission catalogue with per-member overrides (`docs/permission-model-spec.md`): far more surface for two roles people asked for.
- A treasurer who may also edit payment instructions: left with the commissioner, because it changes where members send money.
