-- Fixes from the 58-scenario synthetic run (round 1).

-- 1. Co-op directors may edit their listing, not its identity.
create function public.limit_coop_changes()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon')
     and (new.slug is distinct from old.slug
       or new.enquiry_ref is distinct from old.enquiry_ref
       or new.created_at is distinct from old.created_at) then
    raise exception 'That part of a co-op listing cannot be changed.';
  end if;
  return new;
end;
$$;
create trigger coop_listings_director_limits
  before update on public.coop_listings
  for each row execute function public.limit_coop_changes();

-- A director must still see the co-op they have unlisted, or the update fails.
drop policy "listed co-ops are public" on public.coop_listings;
create policy "listed co-ops are public" on public.coop_listings
  for select using (is_listed or directs_coop(id));

-- 2. A waiver row: a client may withdraw it or re-accept it, nothing else.
create function public.limit_waiver_changes()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if new.account_id is distinct from old.account_id then
    raise exception 'A waiver cannot change hands.';
  end if;
  if new.withdrawn_at is null and old.withdrawn_at is not null then
    new.accepted_at := now();             -- re-accepting is a fresh acceptance
  elsif new.withdrawn_at is not null then
    if old.withdrawn_at is not null then
      new.withdrawn_at := old.withdrawn_at; -- already withdrawn; keep the date
    else
      new.withdrawn_at := now();
    end if;
    new.accepted_at := old.accepted_at;
    new.version := old.version;
    new.sha256 := old.sha256;
  else
    new.accepted_at := old.accepted_at;   -- accepted and still accepted: no edits
    new.version := old.version;
    new.sha256 := old.sha256;
  end if;
  return new;
end;
$$;
create trigger communication_waivers_limits
  before update on public.communication_waivers
  for each row execute function public.limit_waiver_changes();

-- 3. Listing edits: moderators change state only; nobody edits a closed listing.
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

  if public.has_role('moderator') then
    return new;   -- state only; every other column was held above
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

-- 4. A report names its reporter; a null reporter slipped past one-per-reporter.
drop policy "report a listing" on public.listing_reports;
create policy "report a listing" on public.listing_reports
  for insert with check (reported_by = current_account_id());

-- 5. A resolved report is a record: it is not resolved a second time.
create function public.keep_report_resolution()
returns trigger language plpgsql set search_path = public as $$
begin
  if old.resolved_at is not null
     and (new.resolved_at is distinct from old.resolved_at
       or new.resolved_by is distinct from old.resolved_by
       or new.resolution is distinct from old.resolution) then
    raise exception 'This report is already resolved.';
  end if;
  return new;
end;
$$;
create trigger listing_reports_keep_resolution
  before update on public.listing_reports
  for each row execute function public.keep_report_resolution();

-- 6. Reply to a missing listing reads the same as a closed one: run the
-- refusal before the axis check (triggers fire in name order).
drop trigger listing_replies_refuse_blocked on public.listing_replies;
create trigger listing_replies_0_refuse_blocked
  before insert on public.listing_replies
  for each row execute function public.refuse_blocked_reply();

-- 7. Default privileges: RLS filters rows, but TRUNCATE ignores it. Take back
-- what no policy or code path needs, so a platform that grants everything by
-- default cannot let the public roles wipe a table.
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
revoke insert, update, delete on all tables in schema public from anon;
