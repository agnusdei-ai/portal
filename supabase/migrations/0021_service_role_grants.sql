-- 0021: give the server-side (service_role) code paths the privileges they use.
--
-- Found by checking the hosted project: a new table there carries no default
-- grants, and service_role bypasses RLS but not table privileges. Of the
-- tables the server code writes through the admin client, only SELECT on
-- listings, listing_replies and listing_reports had been granted (0008). So on
-- hosted:
--   * moderation Dismiss / Remove updated nothing (0 rows, error ignored),
--   * the abuse record (abuse_events) could not be inserted,
--   * the abusive-caller lookup (accounts) could not be read.
-- The local test harness grants service_role everything, which hid all three.
--
-- Column lists keep it narrow: a moderator action may close a report and set a
-- listing's state, and nothing else.

grant update (resolved_at, resolved_by, resolution) on public.listing_reports to service_role;
grant update (state) on public.listings to service_role;
grant insert on public.abuse_events to service_role;
grant select (id, owner_user_id) on public.accounts to service_role;

-- The grants above are column-narrow, but a column grant cannot say *which*
-- value. Two triggers hold the server path to what moderation does: remove a
-- listing, and close a report in a moderator's name. Other roles are handled
-- by their own triggers and policies, so these only act for service_role.
create or replace function public.limit_service_listing_state()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user = 'service_role' and new.state is distinct from old.state
     and new.state <> 'removed' then
    raise exception 'The server may only remove a listing.';
  end if;
  return new;
end;
$$;
drop trigger if exists listings_0_limit_service_state on public.listings;
create trigger listings_0_limit_service_state
  before update on public.listings
  for each row execute function public.limit_service_listing_state();

create or replace function public.moderator_resolved_by(uid uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = uid and role = 'moderator');
$$;
revoke execute on function public.moderator_resolved_by(uuid) from public, anon, authenticated;
grant execute on function public.moderator_resolved_by(uuid) to service_role;

create or replace function public.limit_service_report_close()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user = 'service_role' and new.resolved_at is not null
     and old.resolved_at is null
     and (new.resolved_by is null or not public.moderator_resolved_by(new.resolved_by)) then
    raise exception 'A report is closed in a moderator''s name.';
  end if;
  return new;
end;
$$;
drop trigger if exists listing_reports_0_limit_service_close on public.listing_reports;
create trigger listing_reports_0_limit_service_close
  before update on public.listing_reports
  for each row execute function public.limit_service_report_close();
