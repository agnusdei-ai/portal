-- Fixes from round 2 of the synthetic scenario run.

-- D1. A waiver row is written by the service's acceptance flow: acceptance time
-- is the database's clock, and the hash must be a SHA-256 digest. (The version
-- and hash are still asserted by the signed-in client; pinning them needs the
-- accepted text held server-side. Recorded in docs/production-readiness.md.)
create function public.limit_waiver_insert()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.accepted_at := now();
    new.withdrawn_at := null;
    if octet_length(new.sha256) <> 32 or char_length(new.version) not between 1 and 40 then
      raise exception 'That is not a waiver acceptance.';
    end if;
  end if;
  return new;
end;
$$;
create trigger communication_waivers_insert_limits
  before insert on public.communication_waivers
  for each row execute function public.limit_waiver_insert();

-- Re-acceptance goes through the same shape check.
create or replace function public.limit_waiver_changes()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if new.account_id is distinct from old.account_id then
    raise exception 'A waiver cannot change hands.';
  end if;
  if new.withdrawn_at is null and old.withdrawn_at is not null then
    if octet_length(new.sha256) <> 32 or char_length(new.version) not between 1 and 40 then
      raise exception 'That is not a waiver acceptance.';
    end if;
    new.accepted_at := now();
  elsif new.withdrawn_at is not null then
    new.withdrawn_at := coalesce(old.withdrawn_at, now());
    new.accepted_at := old.accepted_at;
    new.version := old.version;
    new.sha256 := old.sha256;
  else
    new.accepted_at := old.accepted_at;
    new.version := old.version;
    new.sha256 := old.sha256;
  end if;
  return new;
end;
$$;

-- D2. Deleting or re-pointing a vouch withdraws listings exactly as revoking it
-- does. The check runs on the OLD row, since a delete has no new one.
create function public.withdraw_listings_with_lost_vouch()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from public.coop_affiliations
    where account_id = old.account_id and class = old.class and revoked_at is null
  ) then
    update public.listings
    set state = 'withdrawn'
    where posted_by_account = old.account_id and posted_as = old.class and state = 'active';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger vouch_removed_withdraws_listings
  after delete or update of account_id, class on public.coop_affiliations
  for each row execute function public.withdraw_listings_with_lost_vouch();

-- D3. A moderator changes the state of other members' listings and nothing
-- else. On a listing they posted themselves they have an author's rights only,
-- so a moderator cannot reopen their own removed listing.
create or replace function public.limit_listing_changes()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.created_at := now();
    new.expires_at := now() + interval '30 days';
    new.state := 'active';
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

  if public.has_role('moderator') and old.posted_by_account is distinct from public.current_account_id() then
    if new.title is distinct from old.title or new.body is distinct from old.body then
      raise exception 'Moderators change a listing''s state, not its words.';
    end if;
    return new;
  end if;

  if (new.title is distinct from old.title or new.body is distinct from old.body)
     and old.state <> 'active' then
    raise exception 'A closed listing cannot be edited.';
  end if;

  if new.state is distinct from old.state
     and not (old.state = 'active' and new.state = 'withdrawn') then
    raise exception 'A listing can be withdrawn, and nothing else.';
  end if;

  return new;
end;
$$;

-- D4. Bounds. NOT VALID keeps any existing rows; every new write is checked.
alter table public.bookmarks add constraint bookmarks_note_length check (char_length(note) <= 500) not valid;
alter table public.onboarding_checklists add constraint checklist_steps_bounded
  check (cardinality(marked_steps) <= 50) not valid;
alter table public.coop_listings add constraint coop_description_length
  check (char_length(description) <= 2000) not valid;
alter table public.listings add constraint listings_state_code_shape check (state_code ~ '^[A-Z]{2}$') not valid;
alter table public.listings add constraint listings_region_no_digits check (region !~ '[0-9]') not valid;
alter table public.listings add constraint listings_title_not_blank check (btrim(title) <> '') not valid;
