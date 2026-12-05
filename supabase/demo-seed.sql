-- DEMO SEED — synthetic data for local demonstrations only. Do not apply to a real project.
--
-- Run after supabase/migrations/*.sql and supabase/seed.sql:
--   psql "$DATABASE_URL" -f supabase/demo-seed.sql
-- Idempotent: safe to re-run; it resets only the rows it owns (fixed UUIDs below).
--
-- Contents
--   * 3 synthetic poster accounts (example.invalid addresses) — NO consent records,
--     because those represent a genuine captured charge and are never fabricated.
--   * 6 co-ops with COARSE meeting areas, for the directory's "near me" sort.
--   * 8 exchange listings.
--
-- Location privacy (docs/portal.md §7, migration 0005):
--   A co-op's published area is a metro-precision centroid plus a radius. Centroids
--   below are public ZIP-area centres rounded to 0.1 degree (about 7 miles), so no
--   street, no household, and no precise point exists in the data. The ZIP an area
--   was derived from appears in comments ONLY: the schema has no ZIP/postcode column
--   and tests/schema-invariants.test.mjs fails the build if one appears.
--   The searcher's location is never stored or sent: the browser reads it on an
--   explicit click and sorts in memory (src/lib/coop/geo.mjs).
--
-- Admission controls are left ON. The listing trigger requires a held participant
-- class, a co-op vouch for teachers/guides, and an accepted waiver, so those rows
-- are created too. The waiver rows are labelled DEMO-SYNTHETIC with a placeholder
-- hash; they are not the real waiver text.

begin;

-- Reset the rows this file owns, so a re-run does not duplicate listings.
delete from public.listings
 where posted_by_account in (
   '00000000-0000-4000-8000-0000000000b1',
   '00000000-0000-4000-8000-0000000000b2',
   '00000000-0000-4000-8000-0000000000b3');

-- ---------------------------------------------------------------------------
-- Co-ops with coarse meeting areas (slug is the stable key).
--   area derived from   -> published centroid (rounded)  / radius
-- ---------------------------------------------------------------------------
insert into public.coop_listings
  (slug, name, state_code, region, description, meeting_day, enquiry_ref,
   meeting_area_lat, meeting_area_lng, meeting_area_radius_mi)
values
  -- ZIP area 75252 (North Dallas)
  ('st-jerome-classical', 'St. Jerome Classical Co-op', 'TX', 'North Dallas',
   'A classical Catholic co-op meeting weekly for Latin, logic and rhetoric.', 'Tuesday', 'SJC-4820',
   33.0, -96.8, 15),
  -- ZIP area 78701 (Austin)
  ('hill-country-scholars', 'Hill Country Scholars', 'TX', 'Austin',
   'Mixed-age co-op focused on science labs and writing workshops.', 'Thursday', 'HCS-1177',
   30.3, -97.7, 15),
  -- ZIP area 78209 (San Antonio)
  ('alamo-classical-circle', 'Alamo Classical Circle', 'TX', 'San Antonio',
   'Synthetic demo co-op: great-books seminars and Latin for ages 10 and up.', 'Wednesday', 'ACC-2031',
   29.5, -98.5, 20),
  -- ZIP area 77494 (Katy / west Houston)
  ('katy-prairie-learners', 'Katy Prairie Learners', 'TX', 'Katy',
   'Synthetic demo co-op: nature study, field journals and hands-on science.', 'Monday', 'KPL-5528',
   29.8, -95.8, 15),
  -- ZIP area 76107 (Fort Worth)
  ('trinity-river-homeschool', 'Trinity River Homeschool Co-op', 'TX', 'Fort Worth',
   'Synthetic demo co-op: Friday enrichment classes in art, music and history.', 'Friday', 'TRH-3304',
   32.8, -97.4, 15),
  -- ZIP area 78626 (Georgetown)
  ('williamson-nature-co-op', 'Williamson County Nature Co-op', 'TX', 'Georgetown',
   'Synthetic demo co-op: outdoor learning and picture study for younger students.', 'Wednesday', 'WCN-7716',
   30.6, -97.7, 12)
on conflict (slug) do update set
  name = excluded.name, state_code = excluded.state_code, region = excluded.region,
  description = excluded.description, meeting_day = excluded.meeting_day,
  meeting_area_lat = excluded.meeting_area_lat,
  meeting_area_lng = excluded.meeting_area_lng,
  meeting_area_radius_mi = excluded.meeting_area_radius_mi;

-- ---------------------------------------------------------------------------
-- Synthetic accounts, classes, vouches, waivers
-- ---------------------------------------------------------------------------
-- GoTrue looks users up by instance_id and aud and scans the token columns as
-- strings, so a bare (id, email) row is invisible to admin.generateLink.
insert into auth.users (
  id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  raw_app_meta_data, raw_user_meta_data
) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'demo-parent@example.invalid', now(), now(), now(), '', '', '', '', '{"provider":"email","providers":["email"]}', '{}'),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'demo-teacher@example.invalid', now(), now(), now(), '', '', '', '', '{"provider":"email","providers":["email"]}', '{}'),
  ('00000000-0000-4000-8000-0000000000a3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'demo-coop@example.invalid', now(), now(), now(), '', '', '', '', '{"provider":"email","providers":["email"]}', '{}')
on conflict (id) do update set
  instance_id = excluded.instance_id, aud = excluded.aud, role = excluded.role,
  email_confirmed_at = coalesce(auth.users.email_confirmed_at, excluded.email_confirmed_at),
  confirmation_token = excluded.confirmation_token, recovery_token = excluded.recovery_token,
  email_change_token_new = excluded.email_change_token_new, email_change = excluded.email_change,
  raw_app_meta_data = excluded.raw_app_meta_data, raw_user_meta_data = excluded.raw_user_meta_data;

insert into public.accounts (id, owner_user_id, state_code) values
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000a1', 'TX'),
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-0000000000a2', 'TX'),
  ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-0000000000a3', 'TX')
on conflict (id) do nothing;

insert into public.account_participants (account_id, class) values
  ('00000000-0000-4000-8000-0000000000b1', 'parent'),
  ('00000000-0000-4000-8000-0000000000b2', 'teacher'),
  ('00000000-0000-4000-8000-0000000000b2', 'guide'),
  ('00000000-0000-4000-8000-0000000000b3', 'coop')
on conflict do nothing;

-- The teacher/guide account is vouched for by a seeded co-op.
insert into public.coop_affiliations (coop_listing_id, account_id, class)
  select id, '00000000-0000-4000-8000-0000000000b2', c
  from public.coop_listings, unnest(array['teacher', 'guide']::participant_class[]) c
  where slug = 'hill-country-scholars'
on conflict do nothing;

insert into public.communication_waivers (account_id, version, sha256)
  select id, 'DEMO-SYNTHETIC', decode(md5('demo-synthetic'), 'hex')
  from public.accounts
  where id in ('00000000-0000-4000-8000-0000000000b1',
               '00000000-0000-4000-8000-0000000000b2',
               '00000000-0000-4000-8000-0000000000b3')
on conflict (account_id) do nothing;

-- ---------------------------------------------------------------------------
-- Exchange listings. Generic; no children's details, in line with the exchange's
-- own meet-up note.
-- ---------------------------------------------------------------------------
insert into public.listings
  (category, title, body, state_code, region, posted_by_account, posted_as, created_at)
values
  ('materials', 'Latina Christiana I set, lightly used',
   'Student text, teacher key and the pronunciation CD. Pencil notes in the first three chapters only. Happy to meet at a public library.',
   'TX', 'Austin', '00000000-0000-4000-8000-0000000000b1', 'parent', now() - interval '1 day'),
  ('materials', 'Saxon Math 6/5 — free to a good home',
   'Complete set including the tests booklet. Pick-up only, public place please.',
   'TX', 'Round Rock', '00000000-0000-4000-8000-0000000000b1', 'parent', now() - interval '3 days'),
  ('materials', 'Picture study prints, Charlotte Mason style',
   'Twenty-four laminated art prints used for one year of picture study. Looking to swap for nature-study books.',
   'TX', 'Georgetown', '00000000-0000-4000-8000-0000000000b2', 'teacher', now() - interval '5 days'),
  ('coop_opening', 'Two open places, Tuesday classical co-op',
   'Weekly Latin, logic and rhetoric for ages 9–12. We meet 9–1 at a church hall. Parents teach on rotation.',
   'TX', 'North Dallas', '00000000-0000-4000-8000-0000000000b3', 'coop', now() - interval '2 days'),
  ('coop_opening', 'Science lab co-op seeking one family',
   'Mixed-age labs on Thursdays. One family can join this term; a short trial visit is welcome first.',
   'TX', 'Austin', '00000000-0000-4000-8000-0000000000b3', 'coop', now() - interval '4 days'),
  ('class_offering', 'Beginner watercolor, six Saturday mornings',
   'Small group class for ages 8–12. Supplies list provided. Parents stay on site.',
   'TX', 'Cedar Park', '00000000-0000-4000-8000-0000000000b2', 'teacher', now() - interval '6 days'),
  ('class_offering', 'Latin conversation circle for parents',
   'Monthly evening circle for parents working through ecclesiastical Latin alongside their students.',
   'TX', 'San Antonio', '00000000-0000-4000-8000-0000000000b2', 'guide', now() - interval '8 days'),
  ('announcement', 'Used curriculum swap, first Saturday in March',
   'Open swap at a community hall. Bring books to trade; nothing is sold on site. No children''s details are collected.',
   'TX', 'Austin', '00000000-0000-4000-8000-0000000000b3', 'coop', now() - interval '1 day');

commit;

-- ---------------------------------------------------------------------------
-- Demo standing for the three synthetic accounts: a verified attestation, an
-- active seat, and a director role for the co-op account. The attestation is
-- marked synthetic ("demo-synthetic-*"): no vendor check took place. There is
-- deliberately NO consent record, because none was given.
-- ---------------------------------------------------------------------------
insert into public.verification_attestations
  (account_id, method, document_type, vendor_evaluation_id, state, verified_at)
select b, 'socure_id_plus_docv', 'demo', 'demo-synthetic-' || right(b::text, 2), 'verified', now()
from unnest(array[
  '00000000-0000-4000-8000-0000000000b1',
  '00000000-0000-4000-8000-0000000000b2',
  '00000000-0000-4000-8000-0000000000b3'
]::uuid[]) as b
on conflict (account_id) do update set state = 'verified', verified_at = coalesce(public.verification_attestations.verified_at, now());

insert into public.seats (account_id)
select b
from unnest(array[
  '00000000-0000-4000-8000-0000000000b1',
  '00000000-0000-4000-8000-0000000000b2',
  '00000000-0000-4000-8000-0000000000b3'
]::uuid[]) as b
where not exists (select 1 from public.seats s where s.account_id = b);

insert into public.user_roles (user_id, role, coop_listing_id)
select '00000000-0000-4000-8000-0000000000a3', 'coop_director', id
from public.coop_listings where slug = 'hill-country-scholars'
on conflict do nothing;
