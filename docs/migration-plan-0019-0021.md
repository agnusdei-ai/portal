# Migration and deployment plan: 0019, 0020, 0021 (prepared, not executed)

**0021 applied to hosted 2026-12-07** as migration `20261207003710_service_role_grants` and **0019 applied 2026-12-07** as `waiver_versions`; **0020 is not applied** (paused: its cap value and window are undecided).

Hosted state before that (checked 2026-12-06): migrations through 0018; production deploy `dpl_G5K8ADSFcYdothW1rVn4cmcC5AHX` (`main` at `7c443b7`); 3 accounts, 8 listings, 0 replies, 0 reports; 3 demo waivers (`DEMO-SYNTHETIC`).

## What each does
| Migration | Effect | Needs from you |
|---|---|---|
| 0019 | waiver registry; forged versions/hashes refused | nothing |
| 0020 | recipient cap (`app_limits`), reports on closed listings | decisions 1–3 in `docs/decisions-r90-r92.md` |
| 0021 | grants the server's moderation/abuse paths what hosted lacks; fixes a live defect (R93) | nothing; independent of the others |

Checked on a copy of the hosted data shape (scratch Postgres, not hosted): all three apply cleanly on populated data in every order tried (0019/0020/0021 are independent), no table rewrite and no `NOT VALID` constraint, existing replies, reports and listings survive, and the demo waivers keep working.

## Order
1. **Before:** approvals recorded; confirm a restore point exists on the hosted project (unverified from here: backup/PITR availability depends on the plan). Snapshot the three migration-touched areas by reading `waiver_versions`/`app_limits` after apply.
2. **0021** first: grants only, lowest risk, and it fixes moderation on the live site.
3. **0019**, then **0020**. Apply each with `apply_migration` (so it is recorded in the migration history), one at a time, checking after each.
4. **Deploy code** (merge #60) only after the three are in. The code is compatible with the old database (the report button uses the existing insert path), so the database going first is safe; the reverse is not needed.
5. **Verify live** (below).

## Checks after each step
- 0021: `has_table_privilege` for `service_role` shows UPDATE on the three columns and `listings.state`, INSERT on `abuse_events`, SELECT on `accounts(id, owner_user_id)` and nothing wider; rollback-only dry run of a moderator close and remove.
- 0019: `waiver_versions` has one row (`2026-10-09.1`, sha256 `d78753e7…254b`); the 3 demo waivers are unchanged; `anon` cannot call `waiver_version_published`.
- 0020: `reply_gate(uuid,uuid,uuid)` exists and `reply_gate(uuid)` is gone; `app_limits` holds `reply_sender_per_hour` 60 and `reply_recipient_per_hour` (the value you approve); a non-replier is still refused on a closed listing.
- Role check (R94) repeated, since three functions were added.
- Live: `/exchange` and one listing page load; a signed-in report and a moderator close are exercised by a person (R95 is open until then).

## Compatibility notes
- A demo account whose waiver is withdrawn must re-accept with `2026-10-09.1`; the old `DEMO-SYNTHETIC` values are refused after 0019. Rows already accepted are untouched. Re-running `demo-seed.sql` still works.
- 0019 and 0020 are not re-runnable (`create table` / `create function`); 0021 is.
- Withdrawing a waiver withdraws that account's active listings, and re-accepting does not restore them (existing behaviour, unchanged).

## Recovery
**Code:** Vercel rollback to the previous production deployment `dpl_G5K8ADSFcYdothW1rVn4cmcC5AHX` (promote it again) if the new deploy misbehaves; the database changes are compatible with that code.

**Database:** run the down scripts in the order **0021, 0020, 0019**. Tested on scratch databases: after up then down the schema matched a fresh 0001–0018 database (including grants) with no difference.

What a down script cannot bring back: rows in `app_limits` and `waiver_versions` (including edited thresholds); reports already filed on closed listings stay in `listing_reports` (readable and resolvable by a moderator, and they keep that listing from being purged); waivers re-accepted under `2026-10-09.1` stay (0018 accepts them).

Trigger for rollback: any failed post-step check above, a moderator close that does nothing, or reply/listing creation failing for a signed-in account.

### Down 0021
```sql
begin;
drop trigger if exists listing_reports_0_limit_service_close on public.listing_reports;
drop trigger if exists listings_0_limit_service_state on public.listings;
drop function if exists public.limit_service_report_close();
drop function if exists public.limit_service_listing_state();
drop function if exists public.moderator_resolved_by(uuid);
revoke update (resolved_at, resolved_by, resolution) on public.listing_reports from service_role;
revoke update (state) on public.listings from service_role;
revoke insert on public.abuse_events from service_role;
revoke select (id, owner_user_id) on public.accounts from service_role;
commit;
```

### Down 0020
```sql
-- DOWN 0020: restore the 0018 reply gate and closed-listing report rule.
-- Order matters: restore the callers first, then drop what they no longer use.
begin;

-- 1. 0018 check_report_target (active, unexpired listings only).
create or replace function public.check_report_target()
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
drop function public.can_report_listing(uuid);

-- 2. 0018 reply_gate(uuid) returning the hourly count, and its caller.
create function public.reply_gate(sender uuid)
returns integer language plpgsql security definer set search_path = public as $$
begin
  if sender is distinct from public.current_account_id() then
    raise exception 'Replies are sent as yourself.';
  end if;
  perform 1 from public.accounts where id = sender for no key update;
  return (select count(*)::integer from public.listing_replies
          where from_account = sender and created_at > now() - interval '1 hour');
end;
$$;
revoke execute on function public.reply_gate(uuid) from public, anon;
grant execute on function public.reply_gate(uuid) to authenticated;

create or replace function public.limit_reply_inserts()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.created_at := now();
    new.id := gen_random_uuid();
    if public.reply_gate(new.from_account) >= 60 then
      raise exception 'You are sending messages too quickly. Try again later.';
    end if;
  end if;
  return new;
end;
$$;

-- 3. Drop 0020's objects (the 3-argument gate, the limits table and reader).
drop function public.reply_gate(uuid, uuid, uuid);
drop function public.app_limit(text);
drop table public.app_limits;   -- DATA LOSS: any edited thresholds are gone.
commit;
```

### Down 0019
```sql
begin;
create or replace function public.limit_waiver_insert()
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

drop function public.waiver_version_published(text, bytea);
drop table public.waiver_versions;   -- DATA LOSS: published-version rows are gone.
commit;
```

## Known residuals in 0021 (accepted, low)
- The server can stamp `resolved_by` and `resolution` on an open report without closing it (`resolved_at` stays null); a later real close overwrites it. Code that treats `resolution is not null` as closed would be misled, and none does today.
- The trigger checks that `resolved_by` is *a* moderator, not the acting one: the server path is trusted to name the right one.
