-- Moderation audit, member blocks, and listing purge.
--
-- 1. A resolved report records who resolved it and how. Moderation itself is
--    server-side under the service role (0008: "Nothing in the client reads
--    reports"); this migration only adds the audit columns it writes.
--
-- 2. A listing's author can block a replier without ever learning who they are:
--    the block is made from a reply id inside a definer function, so no account
--    id crosses to the client. A blocked account's later replies to that
--    author's listings are refused.
--
-- 3. purge_expired_listings deletes listings a retention period after they
--    expire, except where a report is still open. It is not scheduled here: the
--    retention period is a legal decision (production-readiness R51).

alter table public.listing_reports
  add column resolved_by uuid references auth.users (id) on delete set null,
  add column resolution text check (resolution in ('dismissed', 'listing_removed'));

create table public.member_blocks (
  blocker_account uuid not null references public.accounts (id) on delete cascade,
  blocked_account uuid not null references public.accounts (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_account, blocked_account),
  check (blocker_account <> blocked_account)
);

alter table public.member_blocks enable row level security;

-- A blocker sees and lifts their own blocks. There is no insert policy: blocks
-- are made through block_reply_sender, which never reveals the other account.
create policy "read own blocks" on public.member_blocks
  for select using (blocker_account = current_account_id());
create policy "lift own blocks" on public.member_blocks
  for delete using (blocker_account = current_account_id());

grant select, delete on public.member_blocks to authenticated;

create function public.block_reply_sender(target_reply uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  sender uuid;
begin
  select r.from_account into sender
  from public.listing_replies r
  join public.listings l on l.id = r.listing_id
  where r.id = target_reply and l.posted_by_account = current_account_id();

  if sender is null then
    raise exception 'No such reply.';
  end if;
  -- Replying to your own listing is not a person to block.
  if sender = current_account_id() then
    return;
  end if;

  insert into public.member_blocks (blocker_account, blocked_account)
  values (current_account_id(), sender)
  on conflict do nothing;
end;
$$;

revoke execute on function public.block_reply_sender(uuid) from public, anon;
grant execute on function public.block_reply_sender(uuid) to authenticated;

create function public.refuse_blocked_reply()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (
    select 1
    from public.listings l
    join public.member_blocks b on b.blocker_account = l.posted_by_account
    where l.id = new.listing_id and b.blocked_account = new.from_account
  ) then
    raise exception 'This listing is not taking replies from you.';
  end if;
  return new;
end;
$$;

create trigger listing_replies_refuse_blocked
  before insert on public.listing_replies
  for each row execute function public.refuse_blocked_reply();

create function public.purge_expired_listings(retention interval default interval '30 days')
returns integer language plpgsql security definer set search_path = public as $$
declare
  removed integer;
begin
  delete from public.listings l
  where l.expires_at < now() - retention
    and not exists (
      select 1 from public.listing_reports r
      where r.listing_id = l.id and r.resolved_at is null
    );
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke execute on function public.purge_expired_listings(interval) from public, anon, authenticated;
grant execute on function public.purge_expired_listings(interval) to service_role;
