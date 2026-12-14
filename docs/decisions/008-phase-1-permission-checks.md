# 008: Phase 1 permission checks in authorize()

Date: 2026-12-14. Decided by: Claude, under Matt's go-ahead to fix the blocked saves.

## Context
`src/lib/auth/authorize.ts` was a stub that denied everything. 28 server actions call it, so saving rules, polls, votes, disputes, decisions, obligations, payments, season records, awards and recaps always failed. The full role catalogue in `docs/permission-model-spec.md` is not built yet: the `roles`, `role_permissions` and `member_permission_overrides` tables exist but nothing writes them.

## Decision
`authorize()` reads the league's `commissioner_id` and the caller's membership row, then applies a fixed table:
- The commissioner (by `leagues.commissioner_id`, or an active membership with role `commissioner`) may take every action.
- An active member of any other role may read rules, governance and history, vote, and raise disputes.
- An active guest may only read.
- Everyone else, any unknown action, and any read error: denied.
Finances stay commissioner-only. Co-commissioner, treasurer and other spec roles act as plain members for now.

## Alternatives
- Implement the full role and override model from the spec now. Larger, and needs schema writes and seed data that do not exist yet.
- Replace each `authorize()` call with an inline commissioner check, as the other action files do. Loses the single place where the role model will later plug in.

## Consequences
- The pages already hide commissioner-only forms from members (`ctx.isCommissioner`). The poll vote panel and the dispute links and form are now hidden from guests too, so the UI and the actions agree.
- When the role catalogue lands, `decide()` is the one function to extend.
- `closePoll` keeps its own fallback that lets a poll's creator close it.
