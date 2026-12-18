# 014: Emailing members about announcements and polls

Date: 2026-12-18. Status: accepted, waiting on Matt's approval of the PR.

## Decision
- Sending is a button press, never automatic. Posting an announcement or opening a poll sends nothing on its own. The commissioner or a co-commissioner (`createAnnouncement` / `createPoll` in `authorize()`) presses "Email members" and confirms.
- Each announcement or poll is emailed at most once. The action claims `emailed_at` with `WHERE emailed_at IS NULL` before sending. If the email service refuses the first request, the claim is released so it can be retried. If it stops part way through a large league (more than 100 recipients), the claim stays, so nobody gets a second copy.
- One email per member, addressed to them alone, through Resend's batch endpoint. Active members only, never the sender, never a member who turned these emails off (`league_members.email_updates`, default on).
- A member changes only their own switch. Removed or invited members get nothing.
- Dues reminders are separate (decision 010) and ignore this switch: they are about money a member owes.

## Why
- An email cannot be unsent, so the person sending sees and confirms each send.
- Members can stop the emails without leaving the league or asking the commissioner.

## Known gaps
- A placeholder member with an email typed in by the commissioner gets these emails, as with dues reminders, but cannot reach the switch until they sign up.
- If the email service times out after quietly accepting the first batch, the claim is released and a retry could send a second copy. Resend idempotency keys would close this; not added yet.
- A poll past its closing time cannot be emailed, even before anyone closes it.
