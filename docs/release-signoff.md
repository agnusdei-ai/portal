# Release sign-off

The release gate (`npm run release-gate`) reads this file. Each item needs a box checked and a
reference: a counsel memo, a ticket, or a decision entry. "Accepted" means the owner accepts it as a
known risk.

## Counsel items (blueprint section 3.2)

- [ ] State privacy or minors' data laws: answered or accepted. Reference:
- [ ] Identity vendor checks and biometric laws: answered or accepted. Reference:
- [ ] Privacy and security copy, given operator-readable replies: answered or accepted. Reference:
- [ ] Future child-facing Bede features: answered or accepted. Reference:

## Bot and impersonation exclusion (blueprint section 9)

- [ ] Human-only admission and no session delegation verified. Reference:
- [ ] Counsel: the seat-label wording in notice version 2027-01-01.1 (`src/lib/consent/notice.ts`), which says Agnus Dei can read the label and the payment processor receives it. Reference:
