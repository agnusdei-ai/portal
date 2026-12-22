# Agnus Dei — parent portal

Agnus Dei Portal helps homeschooling families find co-ops, browse curriculum
and exchange learning materials. The public directories are open to everyone.
Verified adults with eligible accounts can post listings and reply through the
Portal. Bede's household learning data belongs on hardware the family controls.

**Messaging today:** Exchange replies are stored by the Portal and **are not
end-to-end encrypted**. Operators may read them for safety and fraud review.
The proposed future private-conversation path allows members to choose **Locuto
(preferred) or Signal**, and neither app is required for membership or identity
verification. There is currently no automatic Signal or Locuto proof-of-control
in the Portal. See [messaging guidance](src/app/portal/messaging/page.tsx),
[the copy guide](docs/voice-and-security.md), and
[the implementation checklist](docs/implementation-checklist.md).

**Release status:** pre-release. This README describes the code, not a
production deployment claim. The earlier September 30, 2026 target is historical,
not a current launch commitment. See [CHANGELOG.md](CHANGELOG.md).

### Google sign-in: staging operator checklist

- Obtain approval before changing hosted settings or testing with synthetic accounts.
  Use an isolated Supabase project and a stable HTTPS staging hostname.
- In the Google OAuth web client, authorize the staging Portal origin and the
  Supabase Auth callback `https://<project-ref>.supabase.co/auth/v1/callback`.
- Configure Supabase's Site URL as the staging Portal origin and allow
  `https://<staging-host>/auth/callback` in its redirect URLs. Configure the
  Google provider with its client ID and client secret in Supabase, not in Portal.
- Set Portal's `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, and
  `NEXT_PUBLIC_SUPABASE_ANON_KEY`. The existing server-only
  `SUPABASE_SERVICE_ROLE_KEY` and `DATABASE_URL` are required for other Portal
  operations; do not expose or commit them.
- Verify Google and email sign-in, cancellation, refresh, sign-out, and the
  existing admission gates with synthetic accounts. Review Supabase identity
  linking settings and verify that each intended login resolves to the same
  Supabase user ID. Portal does not merge accounts by email; a separate user ID
  does not inherit an existing membership. Resolve collisions through a
  separately approved, authenticated process rather than trusting email claims.

These settings and live Google sign-in are not verified by local mocks.

**Membership:** only genuinely identity-verified humans may be members. Bots,
AI agents, robots, synthetic personalities, and synthetic representatives of a
real human are not members and cannot take part as one. Anonymous browsing
remains available. Read the [membership policy](docs/member-admission-policy.md),
which also identifies admission and agent-session controls still awaiting
implementation.

**`locuto/docs/portal.md` is normative over this repository.** Where this code and
that document disagree, that document governs and this code is wrong. Read it
before changing anything here.

**`CLAUDE.md` is the immutable engineering rule: lean, zero code bloat.** It
governs how much code is allowed to do the above. Read it before writing any.

## The three zones

| Zone | Auth | Holds |
| --- | --- | --- |
| **Public** | none, indexable | Curriculum catalogue, resource links, co-op listings, the exchange |
| **Portal** | after the consent transaction | The account, seats, billing, and the consent record |
| **Household** | not here at all | Children, the child-to-curriculum join, tutoring configuration, Bede |

The third zone is the one to understand. Children and everything about what they
study live on hardware the household owns. `storage.md` §10.2 resolves the
plaintext boundary as client-side only and reads client-side to include
household-hosted, so a Bede built inside a home is *inside* the trust boundary and
may read all of it. What is excluded is any path carrying it out of the household,
including a third-party model API however strong its contractual guarantees.

**This schema therefore has no `students` table, no child-to-curriculum join, and
no co-op roster.** That is not an omission to be filled in later.
`parental-consent.md` §4 requires the separation to be structural rather than
procedural, so `tests/schema-invariants.test.mjs` fails the build if any of them
reappears.

## The transaction is three things at once

`parental-consent.md` §3 makes the parent's payment-card transaction the verifiable
parental consent: the issuer's notification to the cardholder is what supplies
verification. `docs/portal.md` §3 puts the public-to-portal boundary at the same
event. So one charge is simultaneously the paywall, the consent instrument and the
data boundary, and three things follow.

**It must be a genuine captured charge.** An authorization hold released without
notice, or a zero-amount trial, notifies nobody and silently voids the consent
method. `src/lib/billing/checkout.ts` uses `mode: "payment"` with automatic
capture for this reason.

**Nothing keyed to a family may exist before it.** The account row is created in
the webhook, after the charge succeeds, not at the start of setup. An abandoned
setup leaves nothing behind because there was nothing to leave.

**There is no free tier that reaches a child-keyed object.**
`counsel-packet-40.md` records that a free tier, an institutional seat or a gift
subscription each break the payment-card route.

**The license is per seat, one seat per child**, which follows the grain of the
consent method: each child's consent arrives with its own charge and its own
cardholder notification, so the flat-license awkward case in
`parental-consent.md` §6 never arises. The hazard it introduces is closed —
**no bulk purchase, no adjustable quantity, no gift path**, since a seat bought
by anyone but the child's own parent carries no consent while still looking
provisioned. A test asserts `quantity: 1` and the absence of any bulk path.

The one exception to "no family object before the charge" is the consent record
itself, which must precede it: §2 puts the notice acknowledgement before the
consent step, and §4 retains the time of both to evidence the ordering.

## The exchange, and why it does not endanger the safety claim

`user-safety.md` §2 certifies that a stranger cannot find a child and cannot
initiate contact. A brokering service is strangers finding each other, so the
exchange is built to leave that claim untouched:

- **Adults only, with no exceptions.** Four participant classes exist — parent,
  teacher, guide, co-op — and there is no class for a child. A route to a child
  would have to be a pair in `permitted_axes`, a pair is made of classes, and no
  class denotes a child. That absence is the enforcement.
- **The permitted axes are closed**: parent↔parent, parent↔teacher, guide↔co-op.
  Checked by a database trigger, not just in the application, because an app
  check is a claim about the deployed code and a trigger is a claim about the
  database.
- **A teacher or guide is reachable only through a co-op that vouches for them.**
  Not a platform credential check, which would build the identity apparatus
  `identity.md` refuses. A vouch is not the roster §10 prohibits: it names an
  adult acting publicly for a named institution, not a member family.
- Posting and replying require an account, which exists only behind the §3 card
  transaction, plus an accepted communication waiver.
- A listing is not a contact endpoint. Replies land in the portal, never in
  Locuto, and consume no delivery identifier.
- Becoming Locuto contacts remains the ordinary out-of-band code ceremony.
- Listings expire in thirty days, carry a region rather than an address, and are
  validated against contact details and street addresses (`src/lib/exchange/schema.ts`).
- There are no profiles, no posting history and no reputation score. A reputation
  system is a person-directory with a number attached.

**Tutoring, childcare and lift-sharing are not carried at all, permanently.**
Making them safe needs identity verification and reputation records that
`identity.md` forbids this system to build, so declining is the honest answer
rather than a gap to fill. A class at a co-op is a different object — several
families, parents present, an institution accountable — which is why
`class_offering` is carried and private tutoring is not.

What the tutor ruling of 2026-10-09 (option C, staged) adds is one vetted,
read-only surface beside this rule, not an exception to it: a verified adult
principal can let their household-owned agent system discover vouched tutors and
trust signals (`docs/agent-interface.md`). No tutoring sessions, chat, or model
inference run in the portal, and no identity or reputation records are built for
it — the vouch remains the only trust fact shown.

## The communication waiver

Separate from the parental consent, and never presented as one thing with it.
The parental consent is a parent consenting under COPPA to collection from their
child, evidenced by a card charge. The waiver is an adult opting in to talk to
other adults here.

**Its first disclosure is that exchange messages are not end-to-end encrypted.**
Locuto's whole claim is that the operator cannot read messages; the exchange is
not that channel, and under fraud regulation the operator must be able to read
it. Letting a parent discover that afterwards would be trading on a guarantee we
were not providing. `src/lib/consent/waiver.ts` states it in those words.

Withdrawal stops listings being shown and blocks posting and replying. It touches
neither the household license nor the parental consent.

## The session risk, and the idle timeout

The adults-only property is structural — no participant class for a child, so
no route reaches one. **Credentials defeat structure.** A child at a machine
where a parent left the portal signed in is inside an adults-only space, and no
arrangement of tables prevents that.

The waiver allocates it to the parent explicitly, with its own conspicuous
acknowledgement rather than being swept into one "I agree" covering every
heading. And the portal signs an idle session out after 30 minutes
(`src/middleware.ts` → `/auth/idle`), because a responsibility the product does
nothing to support is a disclaimer wearing a control's clothes. The timeout
narrows the window; it does not close it, and the waiver says so.

The liability term is written "to the fullest extent the law allows" and needs
counsel: disclaiming liability for one's own negligence is void or narrowed in
many consumer jurisdictions. It reaches the parent's own account only — it does
not and cannot disclaim COPPA obligations, which are owed to the child and are
not the parent's to waive.

## Fraud

`docs/portal.md` §12. An operator carrying commerce that can establish nothing
about it cannot answer a card network, an investigation, or a defrauded family.
So `listings.posted_by_account` is retained — never exposed to any reader, and
disclosed in the waiver rather than being a quiet asymmetry. This resolved an
open question in favour of retention.

**A chargeback on the consent transaction is not an ordinary billing event.**
That charge *is* the parental consent, so a dispute puts the evidence itself in
question: the webhook suspends the seat and marks the consent record `disputed`.
Suspended rather than deleted, because the record is what an investigation needs.

Also here: per-account daily listing limits, per-listing reporting, and expiry.
That is the whole moderation toolkit, and the vouch is the strongest part of it.

## Work under consideration

**Portal-to-Locuto messaging:** Public discovery and the existing adults-only
Exchange remain separate from private messages. The proposed path is an
adult-only interest request, recipient acceptance, explicit contact verification
and a native Locuto handoff. It cannot be described as shipped until the
governing Locuto specification is amended, the Portal and clients interoperate,
and release tests pass. The current waiver remains valid while replies stay
readable by the operator.

**Human-first copy:** The current branch rewrites screens without changing
account permissions or encryption. The voice guide and checklist identify the
remaining decisions and follow-up changes.

## Getting started

```bash
npm install
cp .env.example .env.local
psql "$DATABASE_URL" -f supabase/migrations/0001_zones.sql
psql "$DATABASE_URL" -f supabase/migrations/0002_participants.sql
psql "$DATABASE_URL" -f supabase/seed.sql
npm run dev
```

```bash
npm run lint
npm run typecheck
npm test          # schema invariants, axes, and listing-content rules
npm run build
npm run secret-scan
```

CI uses the Node.js version pinned in `package.json` (26.x) and runs PostgreSQL-backed tests with `TEST_DATABASE_URL`.
TypeScript 6 is used because the current Next.js ESLint integration does not
support TypeScript 7.
The production dependency audit blocks high and critical findings; the
all-dependency audit validates `.github/audit-allowlist.json` and warns about
recorded, unlisted, or stale advisories. Audit command and report errors fail
the job. Record exceptions only for irreconcilable constraints, not available
fixes.

Stripe webhooks locally: `stripe listen --forward-to localhost:3000/api/webhooks/stripe`.
The webhook is excluded from the middleware matcher because it is authenticated
by its signature and its raw body must not be touched.

## Layout

```
src/
  app/
    (public)/          catalogue, co-op listings, the exchange
    setup/             age gate, notice, consent, completion
    portal/            seats and license keys
    api/webhooks/      the processor callback that grants consent
    api/agents/        the tutor phase-B discovery API (docs/agent-interface.md)
  lib/
    consent/           the notice text, its hash, and every consent-record write
    billing/           Stripe, and the funding check §3 requires
    exchange/          axes, listing rules, waiver, actions
    db.ts              direct Postgres, for the consent schema only
supabase/
  migrations/0001_zones.sql
  migrations/0002_participants.sql
tests/                 the invariants that keep the prohibitions structural
```

## Things a reader will want to know

**Why direct Postgres alongside Supabase.** The consent record lives in a
`consent` schema that Supabase does not expose through PostgREST, so no client
holding any token can reach it. Exposing it to make the SDK usable there would
undo the separation the schema exists to create.

**Why the license token is minted from the portal, not the webhook.** A token
minted in a webhook is a secret coming into existence with nobody present to
receive it, and the only places left to put it are the database in plaintext or
the processor's metadata. The parent mints it from their own session; only the
hash is kept, and re-issuing rotates it.

**Why the funding type is not stored.** §3 needs it to decide whether the
instrument establishes a parent, and §4's retained list is exhaustive. It is used
and discarded.

**Row types must stay `type` aliases, not `interface`.** An interface has no
implicit index signature, so it fails supabase-js's `GenericSchema` constraint and
silently degrades every query in the codebase to `never`.

## Known gaps and decisions

- **Decision 61 is partly settled:** one paid license per child is the
  chosen consent and licensing model. The remaining decision is whether
  household deployments are licensed self-hosting or a hosted service.
- **The co-op director experience** is a role, a policy and a vouch table, with
  no screens yet. Vouches must currently be inserted directly.
- **Retention periods** for the fraud record are unset. `docs/portal.md` §13
  wants `observability.md` §6's treatment applied and that has not been done.
- **The §6c liability term needs counsel review** before it is relied on.
- **Consent withdrawal** (`parental-consent.md` §5) is not built. The function
  that existed had no caller and was deleted rather than left as inventory.
- **Moderator screens** for the report queue. `reportListing` is kept because
  §12 needs the path and the queue is next; nothing else unwired survives.
