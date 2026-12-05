-- Listing lifecycle, found by running the journeys as synthetic personas.
--
-- Before this migration the author's update policy had no column or state limit,
-- so an author could (reproduced against a local database):
--   * set a removed listing back to 'active', undoing a moderator's decision;
--   * push expires_at ten years out, defeating the 30-day expiry that
--     docs/portal.md treats as a safety mechanism;
--   * turn a parent listing into a teacher or guide listing without a vouch, or
--     change its category, because the class trigger fired on insert only.
-- Separately: a listing could be posted with a backdated created_at or a far
-- expiry; replies were accepted on withdrawn, expired and removed listings;
-- withdrawing the waiver or revoking a vouch left listings visible unless the
-- app happened to withdraw them; and the app's withdrawal update would, now that
-- moderators can exist (0011), have withdrawn every active listing.
--
-- Operator and service-role writes are untouched: only the `authenticated` and
-- `anon` roles are limited, and a moderator may still change state.

create function public.limit_listing_changes()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    -- Lifetime and ordering are the service's, not the poster's.
    new.created_at := now();
    new.expires_at := now() + interval '30 days';
    new.state := 'active';
    return new;
  end if;

  if public.has_role('moderator') then
    return new;
  end if;

  if new.category is distinct from old.category
     or new.posted_as is distinct from old.posted_as
     or new.posted_by_account is distinct from old.posted_by_account
     or new.state_code is distinct from old.state_code
     or new.region is distinct from old.region
     or new.expires_at is distinct from old.expires_at
     or new.created_at is distinct from old.created_at then
    raise exception 'That part of a listing cannot be changed after posting.';
  end if;

  if new.state is distinct from old.state
     and not (old.state = 'active' and new.state = 'withdrawn') then
    raise exception 'A listing can be withdrawn, and nothing else.';
  end if;

  return new;
end;
$$;

create trigger listings_author_limits
  before insert or update on public.listings
  for each row execute function public.limit_listing_changes();

alter table public.listings
  add constraint listings_region_length check (char_length(region) between 2 and 80);

-- One refusal for every reason, so a replier cannot tell a block from a closed
-- listing. Replaces refuse_blocked_reply (0010).
create or replace function public.refuse_blocked_reply()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from public.listings l
    where l.id = new.listing_id and l.state = 'active' and l.expires_at > now()
  ) or exists (
    select 1
    from public.listings l
    join public.member_blocks b on b.blocker_account = l.posted_by_account
    where l.id = new.listing_id and b.blocked_account = new.from_account
  ) then
    raise exception 'This listing is not taking replies.';
  end if;
  return new;
end;
$$;

-- Withdrawing the waiver withdraws the account's listings, in the database, so
-- it holds whichever path withdraws it.
create function public.withdraw_listings_with_waiver()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.listings
  set state = 'withdrawn'
  where posted_by_account = new.account_id and state = 'active';
  return new;
end;
$$;

create trigger waiver_withdrawn_withdraws_listings
  after update of withdrawn_at on public.communication_waivers
  for each row
  when (new.withdrawn_at is not null and old.withdrawn_at is null)
  execute function public.withdraw_listings_with_waiver();

-- Revoking the last vouch for a class withdraws that class's listings.
create function public.withdraw_listings_with_vouch()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from public.coop_affiliations
    where account_id = new.account_id and class = new.class and revoked_at is null
  ) then
    update public.listings
    set state = 'withdrawn'
    where posted_by_account = new.account_id and posted_as = new.class and state = 'active';
  end if;
  return new;
end;
$$;

create trigger vouch_revoked_withdraws_listings
  after update of revoked_at on public.coop_affiliations
  for each row
  when (new.revoked_at is not null and old.revoked_at is null)
  execute function public.withdraw_listings_with_vouch();

-- Reports only concern listings people can currently see, and say the same thing
-- whether the listing is hidden or does not exist (no existence oracle). One open
-- report per reporter per listing.
-- Runs as the caller, so the listing is looked up under the caller's own row
-- visibility and a hidden listing and a missing one look the same. (A definer
-- function would see its owner as current_user and skip the client check.)
create function public.check_report_target()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if not exists (
    select 1 from public.listings l
    where l.id = new.listing_id and l.state = 'active' and l.expires_at > now()
  ) then
    raise exception 'That listing is not available.';
  end if;
  return new;
end;
$$;

create trigger listing_reports_check_target
  before insert on public.listing_reports
  for each row execute function public.check_report_target();

create unique index listing_reports_one_per_reporter
  on public.listing_reports (listing_id, reported_by)
  where reported_by is not null and resolved_at is null;

-- The purge must not be able to delete live listings or evidence. A retention
-- under a day, or none, is refused. Listings that were ever reported or removed
-- are kept: the record of what happened is what an investigation needs. How long
-- to keep those is a legal decision (production-readiness R51).
create or replace function public.purge_expired_listings(retention interval default interval '30 days')
returns integer language plpgsql security definer set search_path = public as $$
declare
  removed integer;
begin
  if retention is null or retention < interval '1 day' then
    raise exception 'Retention must be at least one day.';
  end if;

  delete from public.listings l
  where l.expires_at < now() - retention
    and l.state <> 'removed'
    and not exists (select 1 from public.listing_reports r where r.listing_id = l.id);
  get diagnostics removed = row_count;
  return removed;
end;
$$;
