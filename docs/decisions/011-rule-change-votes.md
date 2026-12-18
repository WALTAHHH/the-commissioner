# 011: Rule change votes are binding Yes/No polls linked to a rule

## Context
Matt picked "vote to change a rule" as a top feature (2026-12-18). The league already has binding polls that record a decision when they pass, and rules with an append-only version history. Changing a rule after a vote needs several rows written together (rule, version, decision, proposal status), and PostgREST has no transactions.

## Decision
- A new table, `rule_change_proposals` (`drizzle/0020`), links one poll to one rule and keeps the text before the vote and the proposed text.
- `create_rule_change_poll` writes the poll, its two options ("Yes, change the rule", "No, keep it as it is") and the proposal in one transaction. A per-rule lock refuses a second proposal while one is pending: an open vote, or a passed change not yet applied (applying it later would overwrite a newer change).
- When `closePoll` closes such a poll and Yes wins and meets the threshold, `apply_rule_change` updates the rule, appends a rule version, records the decision and marks the proposal applied, in one transaction and at most once. If Yes does not pass, the proposal is marked rejected and the usual decision logic runs.
- The rule is changed at close only when the caller holds the `closePoll` permission. A poll creator who has lost it may still close the poll, but the change waits for the commissioner.
- If the proposal cannot be read, `closePoll` stops before closing the poll.
- If the apply call fails at close, the proposal stays pending and the poll page offers the commissioner "Apply the change", which re-checks the result first, and marks a vote that did not pass as rejected.
- Starting a vote uses the existing commissioner-only `createPoll` permission, and the retry uses `closePoll`. No permission changed.
- Both functions are `SECURITY DEFINER`, callable by `service_role` only. The table is server only (RLS on, no policies, no grants to anon or authenticated).
- Until 0020 is applied, rule reads return "no proposal" and the start form says the database needs an update. Every other page works as before.

## Alternatives
- New columns on `polls`: every existing poll query would select columns that do not exist until the migration runs.
- Encoding the proposal in the poll description: no reliable way to apply it.
- Letting members propose changes: a permission change; left for Matt to decide.

## Consequences
- Polls still close only when the commissioner closes them (no timer), so a passed rule change takes effect at that moment.
- A rule change applies the whole proposed text, even if the commissioner edited the rule while the vote ran. The poll page shows the text the league voted on.
