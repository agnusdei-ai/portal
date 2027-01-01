-- Exchange replies expire after 12 months unless both parties keep them
-- (DECISIONS.md). A thread has two parties: the replier who started it and the
-- listing's author. Each marks keep on their own side, and only a thread kept by
-- both survives the purge.

create table public.reply_thread_keeps (
  thread_id uuid not null references public.listing_replies (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete cascade,
  primary key (thread_id, account_id)
);

-- Written only through keep_my_thread, so no account can mark keep for another.
-- An account reads only its own keeps, enough to show its own button state.
-- A keep cascades away with the thread's first reply, so a one-sided keep never
-- outlives the thread it was about.
alter table public.reply_thread_keeps enable row level security;
revoke all on public.reply_thread_keeps from anon, authenticated;
grant select on public.reply_thread_keeps to authenticated;
create policy reply_thread_keeps_own on public.reply_thread_keeps
  for select to authenticated using (account_id = current_account_id());

create function public.keep_my_thread(target uuid, keep boolean default true)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := current_account_id();
begin
  if not exists (
    select 1
    from public.listing_replies root
    join public.listings l on l.id = root.listing_id
    where root.id = target
      and root.thread_id = root.id
      and me in (root.from_account, l.posted_by_account)
  ) then
    raise exception 'no such thread';
  end if;

  if keep then
    insert into public.reply_thread_keeps (thread_id, account_id)
    values (target, me)
    on conflict do nothing;
  else
    delete from public.reply_thread_keeps
    where thread_id = target and account_id = me;
  end if;
end;
$$;

revoke all on function public.keep_my_thread(uuid, boolean) from public, anon;
grant execute on function public.keep_my_thread(uuid, boolean) to authenticated;

-- A thread expires by its newest reply, so a live conversation is never cut in
-- half: the root stays while anyone is still writing. Returns how many replies
-- it deleted. Run by the scheduled job only.
create function public.purge_expired_replies()
returns integer
language sql
security definer
set search_path = public
as $$
  with purged as (
    delete from public.listing_replies
    where thread_id in (
      select r.thread_id
      from public.listing_replies r
      group by r.thread_id
      having max(r.created_at) < now() - interval '12 months'
        and (select count(*) from public.reply_thread_keeps k where k.thread_id = r.thread_id) < 2
    )
    returning 1
  )
  select count(*)::integer from purged;
$$;

-- Listings past expires_at become 'expired'. Returns how many changed.
create function public.expire_listings()
returns integer
language sql
security definer
set search_path = public
as $$
  with expired as (
    update public.listings
    set state = 'expired'
    where state = 'active' and expires_at <= now()
    returning 1
  )
  select count(*)::integer from expired;
$$;

revoke all on function public.purge_expired_replies(), public.expire_listings()
  from public, anon, authenticated;
grant execute on function public.purge_expired_replies(), public.expire_listings()
  to service_role;
