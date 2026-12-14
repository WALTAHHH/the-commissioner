# 005: First integration: Sleeper (non-commercial until monetization)

Date: 2026-11. Recorded by Hermanito before the Web Factory handover; moved here from the root `decisions.md` on 2026-12-14.

## Context
Needed a fantasy platform to integrate for roster/league data import.

## Decision
Sleeper as the first integration target.

## Alternatives
ESPN (unofficial API, legally unclear), Yahoo (24hr data retention restriction).

## Rationale
Sleeper has a clean unofficial API, no auth required for public league data, and is non-commercial friendly for now. ESPN is legally risky; Yahoo's 24hr retention restriction is incompatible with historical data features.

## Consequences
ESPN and Yahoo deferred. If the product monetizes, revisit Sleeper TOS and renegotiate or formalize access.
