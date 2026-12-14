# 002: Payment processing: deferred post-PMF

Date: 2026-11. Recorded by Hermanito before the Web Factory handover; moved here from the root `decisions.md` on 2026-12-14.

## Context
Leagues handle dues and payouts — financial processing is a natural feature.

## Decision
Deferred to Phase 3, post-PMF.

## Alternatives
Stripe integration in Phase 1 or 2.

## Rationale
PMF must be established before adding payment complexity. Auth and core governance features (rules, invites, membership) are the right focus first. Payment processing adds compliance and support burden that isn't worth taking on until the core product retains users.

## Consequences
Phase 3 is blocked on PMF signal from Phase 1/2.
