# 010: Dues-reminder limits are checked and recorded in one database call

## Context
`sendDueReminders` limits reminders to one per obligation and 25 per league in 24 hours, counted from `dues_reminder_sent` activity events. It read the recent events, sent the email, then wrote the event. PostgREST has no transactions, so two calls at the same moment could both pass the read and both send.

## Decision
A Postgres function, `reserve_dues_reminder` (`drizzle/0019`), takes a per-league transaction lock (`pg_advisory_xact_lock`), checks both limits, and writes the event, all in one transaction. The app sends only when it answers `reserved`, and deletes that event if the send fails. The function is `SECURITY DEFINER` and callable by `service_role` only.

Until the function exists in the database, the app logs that it is missing and uses the older read-then-write check.

## Alternatives
- A unique index on the event: covers the per-obligation rule only, not the league cap, and a 24-hour window does not fit a plain unique key.
- A separate reservations table: more schema for the same result; the activity event already is the record.

## Consequences
- The event is written just before the email goes out, so the activity feed can briefly show a reminder whose send then fails; it is removed when that happens.
- If the app crashes between reserving and sending, one slot is used without an email. That fails safe (fewer emails, never more).
- Any future limit on outbound email can follow the same pattern.
