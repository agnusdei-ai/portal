-- A thread is one listing and one replying account (peer). The owner's answers carry the
-- same peer, so exactly those two can read them. Existing rows keep their current readers.
alter table public.listing_replies add column peer uuid references public.accounts(id) on delete cascade;
update public.listing_replies set peer = from_account;
alter table public.listing_replies alter column peer set not null;
create index listing_replies_thread_idx on public.listing_replies (listing_id, peer);

drop policy "reply visible to the two parties" on public.listing_replies;
create policy "reply visible to the two parties" on public.listing_replies for select
  using (from_account = public.current_account_id() or peer = public.current_account_id() or public.is_my_listing(listing_id));

create or replace function public.enforce_reply_axis() returns trigger
    language plpgsql security definer set search_path to 'public' as $$
declare
  listing public.listings;
begin
  select * into listing from public.listings where id = new.listing_id;
  if listing.id is null then
    raise exception 'listing % does not exist', new.listing_id;
  end if;
  new.peer := coalesce(new.peer, new.from_account);

  if new.peer <> new.from_account then
    -- An answer: only the listing owner, only to someone who wrote first. That write passed the axis check.
    if new.from_account <> listing.posted_by_account or not exists (
      select 1 from public.listing_replies where listing_id = new.listing_id and from_account = new.peer
    ) then
      raise exception 'only the listing owner can answer a reply';
    end if;
  elsif not exists (
    select 1 from public.account_participants ap
      join public.permitted_axes ax on ax.a = listing.posted_as and ax.b = ap.class
     where ap.account_id = new.from_account
  ) then
    raise exception 'no permitted communication axis between this listing and the replying account';
  end if;

  if not exists (
    select 1 from public.communication_waivers
     where account_id = new.from_account and withdrawn_at is null
  ) then
    raise exception 'the communication waiver has not been accepted';
  end if;
  return new;
end
$$;

-- The owner never learns the replier's account id, so answering goes through the reply's id.
create function public.answer_reply(target uuid, answer text) returns void
    language plpgsql security definer set search_path to 'public' as $$
declare
  r public.listing_replies;
begin
  select * into r from public.listing_replies where id = target;
  if r.id is null or not is_my_listing(r.listing_id) or r.peer = current_account_id() then
    raise exception 'no reply to answer';
  end if;
  insert into public.listing_replies (listing_id, from_account, peer, body)
  values (r.listing_id, current_account_id(), r.peer, answer);
end
$$;

-- "Unless both parties keep them" (amendment 1 section 4.4).
create table public.thread_keeps (
  listing_id uuid not null references public.listings(id) on delete cascade,
  peer uuid not null references public.accounts(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete cascade,
  primary key (listing_id, peer, account_id)
);
alter table public.thread_keeps enable row level security;
revoke all on table public.thread_keeps from anon, authenticated;

create function public.keep_thread(target uuid, keep boolean) returns void
    language plpgsql security definer set search_path to 'public' as $$
declare
  r public.listing_replies;
begin
  select * into r from public.listing_replies where id = target;
  if r.id is null or not coalesce(r.peer = current_account_id() or is_my_listing(r.listing_id), false) then
    raise exception 'no such conversation';
  end if;
  if keep then
    insert into public.thread_keeps values (r.listing_id, r.peer, current_account_id()) on conflict do nothing;
  else
    delete from public.thread_keeps where listing_id = r.listing_id and peer = r.peer and account_id = current_account_id();
  end if;
end
$$;

-- What the inbox view may say about a thread without exposing an account id.
create function public.reply_thread(target uuid, out thread uuid, out i_keep boolean, out kept boolean)
    language sql stable security definer set search_path to 'public' as $$
  select
    (select f.id from public.listing_replies f
      where f.listing_id = r.listing_id and f.peer = r.peer order by f.created_at, f.id limit 1),
    exists (select 1 from public.thread_keeps k
      where k.listing_id = r.listing_id and k.peer = r.peer and k.account_id = current_account_id()),
    (select count(*) = 2 from public.thread_keeps k where k.listing_id = r.listing_id and k.peer = r.peer)
  from public.listing_replies r where r.id = target
$$;

create or replace view public.listing_replies_v with (security_invoker = 'true') as
  select r.id, r.listing_id, r.body, r.created_at, public.is_my_reply(r.id) as mine, t.thread, t.i_keep, t.kept
    from public.listing_replies r, lateral public.reply_thread(r.id) t;

create or replace function public.expire_replies() returns integer
    language sql security definer set search_path to 'public' as $$
  with gone as (
    delete from public.listing_replies r
     where r.created_at < now() - interval '12 months'
       and (select count(*) from public.thread_keeps k where k.listing_id = r.listing_id and k.peer = r.peer) < 2
    returning 1
  )
  select count(*)::integer from gone
$$;

revoke all on function public.answer_reply(uuid, text) from public, anon;
revoke all on function public.keep_thread(uuid, boolean) from public, anon;
grant execute on function public.answer_reply(uuid, text) to authenticated;
grant execute on function public.keep_thread(uuid, boolean) to authenticated;

-- A reporter who replied can also read the answers sent to them.
CREATE OR REPLACE FUNCTION public.operator_read_replies(listing uuid, ticket text DEFAULT NULL::text) RETURNS TABLE(id uuid, body text, created_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  why text;
begin
  if auth.uid() is null or not has_role('moderator') or coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    raise exception 'operator reads need a moderator in a multi-factor session';
  end if;

  -- A ticket is authority only as an open case that support opened (service
  -- role) for this listing; a moderator cannot issue one by typing a string.
  if ticket is not null and exists (
    select 1 from public.support_cases c
     where c.ref = ticket and c.listing_id = listing and c.closed_at is null
  ) then
    why := 'support';
  elsif exists (select 1 from public.listing_reports r where r.listing_id = listing and r.reported_by is not null and r.resolved_at is null) then
    why := 'report';
  else
    raise exception 'operator reads need a report on this listing or a support ticket';
  end if;

  insert into public.operator_reads (operator_user_id, listing_id, reason, ticket_ref)
  values (auth.uid(), listing, why, case when why = 'support' then ticket end);

  -- A report opens only what its reporter could read: their own replies, or
  -- every reply when they own the listing. A ticket is its own authority.
  return query
    select r.id, r.body, r.created_at from public.listing_replies r
     where r.listing_id = listing
       and (why = 'support' or exists (
         select 1 from public.listing_reports p join public.listings l on l.id = p.listing_id
          where p.listing_id = listing and p.reported_by is not null and p.resolved_at is null
            and (r.peer = p.reported_by or l.posted_by_account = p.reported_by)))
     order by r.created_at;
end
$$;
