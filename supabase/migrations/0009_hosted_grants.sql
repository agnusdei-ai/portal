-- Table privileges for projects that do not grant them by default (hosted
-- Supabase creates new tables with none for anon or authenticated). RLS stays
-- the row filter; these grants only let the signed-in and public roles reach
-- the tables, and mirror the commands the existing policies already allow.
-- Idempotent. The listing tables keep their column-level SELECT from 0008.

grant select on public.curricula, public.resource_links, public.coop_listings,
  public.coop_affiliations, public.permitted_axes to anon, authenticated;

grant select on public.accounts, public.account_participants, public.seats,
  public.user_roles, public.verification_attestations to authenticated;

grant select, insert, update, delete on public.bookmarks,
  public.onboarding_checklists, public.coop_affiliations to authenticated;

grant select, insert, update on public.communication_waivers to authenticated;

grant insert, update on public.listings to authenticated;
grant insert on public.listing_replies, public.listing_reports to authenticated;
grant update on public.coop_listings to authenticated;
