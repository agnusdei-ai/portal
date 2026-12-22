-- R91: a per-recipient cap on inbound replies, and reports on closed listings.
--
-- DECISIONS THAT ARE NOT MADE HERE (production-readiness R91/R92):
--   * The thresholds below are PROPOSALS, stored as data so they change with an
--     UPDATE, not a migration. They are not approved policy.
--   * No reporting window is imposed: a closed listing stays reportable for as
--     long as it exists. How long it exists is retention (R92), unchanged here.

-- ---------------------------------------------------------------------------
-- 1. Server-held limits. No client grant; only the definer functions read it.
-- ---------------------------------------------------------------------------
create table public.app_limits (
  name text primary key,
  value integer not null check (value > 0),
  note text not null
);
alter table public.app_limits enable row level security;
revoke all on public.app_limits from anon, authenticated;

insert into public.app_limits (name, value, note) values
  ('reply_sender_per_hour', 60,
   'Replies one account may send per rolling hour. Existing limit, moved to data.'),
  ('reply_recipient_per_hour', 100,
   'PROPOSED, not approved: replies one account may receive per rolling hour, all senders together.');

create function public.app_limit(limit_name text)
returns integer language sql security definer stable set search_path = public as $$
  select value from public.app_limits where name = limit_name;
$$;
revoke execute on function public.app_limit(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. The gate. Sender and recipient account rows are locked together, in id
-- order, so concurrent inserts are counted one at a time and two accounts
-- replying to each other cannot deadlock. FOR NO KEY UPDATE lets foreign-key
-- checks through, and a client cannot lock a row it may not update.
-- ---------------------------------------------------------------------------
drop function public.reply_gate(uuid);
create function public.reply_gate(sender uuid, target_listing uuid, target_thread uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  author uuid;
  recipient uuid;
  sender_cap integer := coalesce(public.app_limit('reply_sender_per_hour'), 60);
  recipient_cap integer := coalesce(public.app_limit('reply_recipient_per_hour'), 100);
begin
  if sender is distinct from public.current_account_id() then
    raise exception 'Replies are sent as yourself.';
  end if;

  select posted_by_account into author from public.listings where id = target_listing;
  if author is null or author is not distinct from sender then
    -- Replying to one's own listing: the thread's addressee, or nobody.
    recipient := (select thread_account from public.listing_replies
                  where thread_id = target_thread and listing_id = target_listing limit 1);
  else
    recipient := author;
  end if;

  perform 1 from public.accounts
  where id in (sender, coalesce(recipient, sender))
  order by id for no key update;

  if (select count(*) from public.listing_replies
      where from_account = sender and created_at > now() - interval '1 hour') >= sender_cap then
    raise exception 'You are sending messages too quickly. Try again later.';
  end if;

  if recipient is not null and recipient <> sender and (
    select count(*) from public.listing_replies r
    join public.listings l on l.id = r.listing_id
    where r.from_account <> recipient
      and (r.thread_account = recipient or l.posted_by_account = recipient)
      and r.created_at > now() - interval '1 hour'
  ) >= recipient_cap then
    raise exception 'This person is receiving many messages right now. Try again later.';
  end if;
end;
$$;
revoke execute on function public.reply_gate(uuid, uuid, uuid) from public, anon;
grant execute on function public.reply_gate(uuid, uuid, uuid) to authenticated;

create or replace function public.limit_reply_inserts()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.created_at := now();
    new.id := gen_random_uuid();
    perform public.reply_gate(new.from_account, new.listing_id, new.thread_id);
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Reports on closed listings. A listing people can see is reportable as
-- before. A closed one (withdrawn, expired, removed) is reportable by an
-- account that replied on it, and says the same thing as a missing one to
-- everyone else. No time limit is applied.
-- ---------------------------------------------------------------------------
create function public.can_report_listing(target uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from public.listings l
    where l.id = target
      and (
        (l.state = 'active' and l.expires_at > now())
        or exists (
          select 1 from public.listing_replies r
          where r.listing_id = l.id and r.thread_account = public.current_account_id()
        )
      )
  );
$$;
revoke execute on function public.can_report_listing(uuid) from public, anon;
grant execute on function public.can_report_listing(uuid) to authenticated;

create or replace function public.check_report_target()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if not public.can_report_listing(new.listing_id) then
    raise exception 'That listing is not available.';
  end if;
  return new;
end;
$$;
