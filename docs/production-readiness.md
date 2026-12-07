# Production readiness checklist

**Status:** demo only. Nothing below is claimed as working in production until its evidence is attached. Companion to [implementation-checklist.md](implementation-checklist.md) (W01–W09, P01–P17), which holds the policy decisions; this file is the engineering path from the hosted demo to production.

How to read it: items are ordered by dependency. **Done** needs the stated evidence, not a green build alone.

## 0. What the demo fakes

| Area | In the demo | Production needs |
| --- | --- | --- |
| Sign-in | Server-minted link for three seeded accounts (`DEMO_MODE=1`) | Email link, authenticator code, phone PIN, no demo bypass |
| Phone PIN | Supabase test number only (+1 202 555 0100); no SMS, no real numbers | Decide: SMS provider with Twilio Verify, or no phone sign-in |
| Identity check | Hand-inserted "verified" rows | Socure flow and webhook |
| Seats | Hand-inserted | Stripe purchase, webhook, seat issue |
| Co-op director role | Hand-granted | Co-op confirmation flow (P13) |
| Parental consent | None seeded | Consent flow, unchanged notice text |
| Waiver, affiliations, listings, co-ops | Seeded, synthetic | Real member actions and real co-op data |

## 1. Ship blockers

- [ ] **R01 Remove the demo path.** `DEMO_MODE`, `AUTH_PROVIDERS=none`, `supabase/demo-seed.sql` and the seeded `@example.invalid` users are absent from the production project. Evidence: env list, `auth.users` query showing no demo rows, a test that production config refuses `DEMO_MODE=1`.
- [ ] **R02 Rotate secrets.** The service-role key was used during the demo: rotate it. Replace every placeholder (`STRIPE_*`, `SOCURE_*`). Evidence: new key ids, old key revoked.
- [ ] **R03 Separate production Supabase project.** Own project, region, backups, point-in-time recovery, no shared keys with the demo. Evidence: restore drill result (RTO/RPO stated).
- [ ] **R04 Migrations are the only schema path.** 0001–0009 applied in order on a fresh project; `0009_hosted_grants.sql` reviewed because hosted Supabase gives new tables no grants. Evidence: fresh-project apply log, RLS isolation tests green.
- [ ] **R05 Database TLS.** Direct connection uses the bundled Supabase CA (valid to 2031-04-26). Evidence: live `/portal` loads; calendar reminder before CA expiry.
- [ ] **R06 Hosting and headers.** Custom domain, HTTPS only, HSTS, CSP, session cookie flags, idle sign-out (`/auth/idle`) verified. Evidence: header scan of the exact deployed commit (P11).

## 2. Identity and admission (W02, P05)

- [ ] **R10 Socure connected.** Real keys and base URL, webhook signature checked, failure and retry states handled. Evidence: sandbox end-to-end run, then one production run.
- [ ] **R11 Verified is evidence-backed.** Define liveness, synthetic-ID detection, uniqueness, expiry, recheck and revocation; store the vendor evaluation id. Evidence: tests for expired and revoked states; no permanent trust by default.
- [ ] **R12 Human-only gate.** One person per account; machines cannot hold a member cookie or act in the Exchange (P06, P07). Evidence: route and database tests for script and proxy calls.
- [ ] **R13 Agent API separated (W03).** `/api/agents/tutors` no longer acts on a member session; narrowly scoped, revocable, non-member access only. Evidence: tests showing a member cookie cannot be used by an agent.

## 3. Sign-in and recovery

- [ ] **R20 Email link works end to end** with the real sender domain (SPF, DKIM, DMARC), link expiry, single use.
- [ ] **R21 Authenticator code (TOTP).** Enrolment, challenge at sign-in, protected actions require AAL2. Decide whether it is mandatory for posting and replying. Evidence: tests exist; a real-device run is still needed.
- [ ] **R22 Phone PIN decision.** Either (a) disable it (`PHONE_PIN` unset) and remove the form, or (b) configure an SMS provider, complete US sender registration, and accept that members' numbers are stored by Supabase. Evidence: written decision; if (b), one real PIN delivered and the number-storage notice in the privacy copy.
- [ ] **R23 Account recovery.** Lost phone, lost authenticator, lost email: a defined, abuse-tested path that does not weaken identity. Not built.
- [ ] **R24 Sign-out and session limits** tested on shared devices.

## 4. Paid seats and consent (P09, P13)

- [ ] **R30 Stripe connected.** Real keys, webhook signature, idempotent seat issue, refund and failure paths. Evidence: test-mode run, then one live charge.
- [ ] **R31 Parental consent flow** presents the notice in full (parental-consent.md §2), records consent without a ZIP column or child detail beyond the design. Evidence: consent record for a test parent.
- [ ] **R32 Seat names and issuance** work for a real consenting parent (demo accounts show blanks because they have no consent record).
- [ ] **R33 Co-op roles.** Co-op confirms a person's role (vouching); director and teacher/guide eligibility enforced by the `enforce_listing_class` trigger. Not built as a self-service flow.

## 5. Exchange, messaging and safety (W05–W08)

- [ ] **R40 Replies disclosure stays accurate.** Messages use HTTPS but are readable by Agnus Dei and not end-to-end encrypted; waiver, Exchange pages, Messages page and notice agree. Do not claim otherwise until W07 is done.
- [ ] **R41 Moderation.** Reports are saved today; build the moderator queue, actions, audit trail and appeal path. Evidence: moderator role tests.
- [ ] **R42 Abuse limits.** Per-member posting and reply limits, block and report between members, first-contact rules (P03, P04).
- [ ] **R43 Interest requests (W05).** Request, accept, decline, expiry, fixed-format content, RLS-gated.
- [ ] **R44 Private messaging hand-off (W06, W06a, W07).** Locuto or Signal chosen by the adults; no channel-verified badge until a real challenge exists; plan for retiring readable replies.
- [ ] **R45 Listing lifecycle.** Expired listings are hidden by query today; add a deletion job and a retention period. Evidence: job run log and retention stated in the privacy copy.
- [ ] **R46 "Know who you are working with."** Decide what verified members may see of each other (badge, display name) without creating a public directory. Product and privacy decision first.

## 6. Data rights and retention

- [ ] **R50 Account deletion and data export** for members. Not built.
- [ ] **R51 Retention schedule** for listings, replies, reports, consent records, attestations and logs. Legal review (P10).
- [ ] **R52 Privacy notice** matches what is stored: email, optional phone, verification outcome, consent records; never children's names in listings.

## 7. Co-ops, curriculum and data

- [ ] **R60 Co-op self-service** (P13): co-ops manage their own listing; no member roster published.
- [ ] **R61 Real co-op and curriculum data** replace synthetic rows; sources and update owner named.
- [ ] **R62 ZIP and city data.** GeoNames (CC BY 4.0) credit stays in the footer; coverage is free-data only and not USPS-complete. Remove the extra allowed hosts from the build environment.

## 8. Operations (P11)

- [ ] **R70 Monitoring and alerts.** Error tracking, Vercel runtime logs, Supabase auth and Postgres logs, alert owner and on-call.
- [ ] **R71 Service levels and recovery.** State SLO, RTO, RPO per the six-pillar review; cost and token budgets where Claude is used.
- [ ] **R72 CI gates on the exact commit.** Type check, tests, build, RLS isolation, accessibility, bot and impersonation exclusion tests. Rollback is a redeploy of the previous commit; prove it.
- [ ] **R73 Independent security review** before launch (W09).

## 9. Copy and docs (W01)

- [ ] **R80 Copy review.** Every screen has loading, error, success and empty states; no claim of encryption, audit, compliance or launch date without evidence.
- [ ] **R81 Docs aligned.** README, CHANGELOG (stale 2026-09-30 launch target), SECURITY.md and help guides match the release.

## 10. Findings from the synthetic scenario runs (open)

Five rounds of synthetic personas on local databases (migrations 0013-0018 fixed what they found). Still open:

- [~] **R90 Waiver registry (built and independently verified locally; not applied to hosted).** Acceptance and re-acceptance are checked against `waiver_versions` (migration 0019); a forged version or hash is refused, and a test fails if the waiver text in code and the registry disagree. Verified by a second reviewer against forged, null, padded, look-alike and updated values as `authenticated` and `anon`. **Decision open:** the database does not require the *current* version to post or reply; only the app does (`waiverIsCurrent`). Enforcing it in the database would block every account on an older version until it re-accepts. The three hosted demo accounts hold `DEMO-SYNTHETIC` waivers, so they are not current either way.
- [~] **R91 Recipient cap and closed-listing reports (built and independently verified locally; not applied to hosted).** Migration 0020: a per-recipient cap read from `app_limits`, and reports on closed listings by an account that replied on them. The listing page now has a Report form for signed-in accounts. **Decisions open:** see `docs/decisions-r90-r92.md` (cap threshold, reporting window, reporter eligibility). **Not verified:** a signed-in browser run of the report button (see R95).
- [ ] **R92 Retention of removed and reported listings.** Purge keeps them forever, and any report, even a dismissed one, pins a listing. Needs a legal decision (see R51). Deletion behaviour is unchanged.
- [ ] **R93 Moderation and server-side reads and writes on the hosted project. FAILED on hosted; fix prepared, not applied.** Checked against the hosted grants on 2026-12-06: `service_role` bypasses RLS but holds only SELECT on `listings`, `listing_replies` and `listing_reports`. Moderation Dismiss and Remove (UPDATE), the abuse record (`abuse_events` INSERT) and the abusive-caller lookup (`accounts` SELECT) are therefore denied there, and the moderation actions ignore the error, so a decision appears to do nothing. The local harness grants `service_role` everything, which hid it. Migration 0021 grants exactly those columns and tables; `tests/service-role-grants.test.mjs` reproduces the hosted posture and fails without it. 0021 is applied and its grants and refusals were checked on hosted in a rolled-back dry run. The hosted project has **no moderator account** (0 rows in `user_roles` with role moderator), so a real Dismiss/Remove has not been exercised there; stays open until a moderator exists and one is run end to end.
- [x] **R94 Role settings (verified on hosted 2026-12-06).** `anon` and `authenticated` are not superuser, createrole or bypassrls; their only role settings are statement timeouts; `ALTER ROLE ... SET search_path`, `CREATEROLE`, `CREATE FUNCTION` in `public` and `CREATE SCHEMA` are all refused for both; all 16 `SECURITY DEFINER` functions in `public` pin `search_path`. Re-check after any migration that adds a definer function.
- [x] **Node 26 in CI (verified).** CI on `9c04d04` (PR #59 branch, 2026-12-06): both jobs logged `node: v26.13.1` and passed; CodeQL passed. This closes the Node CI item only, not the readiness items below.
- [ ] **R95 Browser pass.** Inbox threads, reply form, report button, moderation page and sign-in have been tested through the database and unit tests, not clicked through signed in. Not possible from this environment (no browser reaching the deployment, and sign-in needs the Supabase test number registered). Checked 2026-12-07: the sandbox browser cannot reach the deployment (tunnel refused), and the deployment now serving production is `main` at `7c443b7`, whose route list has no `/portal/moderation`, so moderation, the report button and R91/R92 UI are **blocked, not passed**. Needs a person or a browser-capable runner against a deployment that has the code under test and a database with 0019-0021.

## Suggested order

1. R01–R06 (clean, separate, secure base).
2. R10–R13 (who is a member).
3. R20–R24 (how they get in and back in).
4. R30–R33 (paid seats, consent, roles).
5. R40–R46 (Exchange, safety, messaging).
6. R50–R52, R60–R62, then R70–R73 and R80–R81 before launch.
