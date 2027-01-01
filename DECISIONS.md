# Decisions (authoritative for the loop)

Last updated 2027-01-01.

## Confirmed by owner
- Seat label: opaque, parent-only, accepted as consent evidence (counsel confirmed). Format <parent-word>.<code>; key is seat.id; no history; never logged; owner-only via RLS.
- Bede always runs self-hosted. The portal hosts no Bede inference and no learner state.
- Portal is part of the monthly seat; price, minimums, term, seat cap come from the signed contract, never from code constants.
- Faith curricula are optional, never mandated. On by default for family and co-op plans; off by default for school plans unless the contract allows (allow_faith_content). Portal never records a family's faith choices. Copy describes content factually; no historical claims about the Constitution.
- US English everywhere: license, catalog, behavior.

## Defaults chosen to unblock (owner may override)
- Exchange replies expire after 12 months unless both parties keep them.
- Operators read reply bodies only for reported items or ticketed support cases; MFA, separate role, audit entry per read; agents never read bodies.
- Launch: account, seat, consent, Exchange, catalog, entitlements. No payments. bede_support stored NULL. Render behind Cloudflare. Local Postgres for DB tests.
- Price book is inquiry material; prices require written confirmation before appearing in the product.
- Locuto is free and is not a priced line item.
- Co-op billing by agreement ID, no roster. School plans accept no learner data until a qualification flag is set.

## Judgment calls made while building (owner has not confirmed)
- Migration 0009 stops if any consent record exists, because old records hold real names. The owner decides what happens to them.
- The seat price comes from SEAT_PRICE_MINOR. It has no default, and checkout fails without it.
- The notice has a new section on the seat label, version 2027-01-01.1. Counsel has not approved it, and the locuto direct notice does not have it yet.
- One agreement ID belongs to one account. Grouping family accounts under one ID would be the roster that portal.md section 10 forbids.
- For school plans, the qualification flag blocks adding seats.
- All replies expire at 12 months. The "keep" exception is not built. The host must schedule `npm run retention`.
- A moderator reads reply bodies with a second factor and either an open report or a ticket. Each reply read is logged.
- Only a moderator can publish a catalog candidate.
- The faith content flags in the seed data were set by the builder. They need owner review.
- The F01 and H02 gates each failed twice because of faults in new tests. The builder fixed them and continued instead of writing BLOCKED.md.

## Open (owner to decide)
- Amendment 2 groups family accounts by co-op agreement ID and sets a ten-family minimum. This conflicts with portal.md section 10. The count is not built.
- "No payments" at launch conflicts with the code: a one-time Stripe charge is still how a parent gives consent.
- The seat is monthly, but checkout charges once.

## Off-limits to the loop (write BLOCKED.md and stop)
Second on-call administrator; Locuto core license lane; hosted per-account enclaves / Kubernetes; any change to prices; any live migration or production credential.
