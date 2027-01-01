# Runbook: suspected data exposure

Treat a credible report as real until you have shown that it is not.

## First hour

1. Write down the time, who reported it, and what they saw. Do not copy the exposed data
   into the note.
2. Stop the leak. Revert the deploy ([rollback](rollback.md)), block the path at Cloudflare,
   or take the application offline.
3. Rotate any key that could have been used ([key rotation](key-rotation.md)).
4. Keep the evidence. Export host, Cloudflare, and Supabase logs before they age out.

## What is at stake

| Data | Where | Who can read it |
| --- | --- | --- |
| Seat labels and consent records | `consent` schema | Server code only |
| Exchange replies | `listing_replies` | The two parties, and operators through the audited function |
| Identity check outcomes | `verification_attestations` | The account and server code |
| Who posted a listing | `listings.posted_by_account` | Server code only |

The Portal stores no child name, no card number, and no identity document.

## Find out what happened

- `operator_reads` lists each reply an operator read, with the ticket.
- `abuse_events` lists blocked submissions and ended sessions.
- The deployed commit tells you which code was running.

## Tell people

The owner and counsel decide who must be told and by when. Do not promise a deadline or
describe the scope until it is confirmed.

Only one on-call administrator is named today. If they cannot be reached, there is no backup.
