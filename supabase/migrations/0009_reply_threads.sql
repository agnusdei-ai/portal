-- Two-way conversations, and closing a listing.
--
-- 1. A reply was visible to its sender and to the listing's author only, so an
--    author's answer could never reach the person who asked. Each replying
--    account now has one private thread per listing. The author sees every
--    thread on their own listing; a replier sees only their own. Repliers
--    never see each other, and no account identifier is disclosed: the thread
--    key is the id of the thread's first reply, and `is_my_reply` (0008)
--    already answers "is this mine" without exposing who.
--
-- 2. Nothing stopped a reply on a listing that was withdrawn or had expired.
--    The write is refused here, at the one layer that cannot be bypassed.
--
-- 3. An author could close a listing only through the waiver's exit path,
--    which updated listings with no author filter and relied on a policy that
--    also lets moderators update every row. `close_my_listings` filters on the
--    caller's own account, so neither path can close anyone else's.

alter table public.listing_replies add column thread_id uuid;

update public.listing_replies r set thread_id = (
  select f.id from public.listing_replies f
  where f.listing_id = r.listing_id and f.from_account = r.from_account
  order by f.created_at, f.id
  limit 1
);

alter table public.listing_replies alter column thread_id set not null;
create index listing_replies_thread_idx on public.listing_replies (thread_id, created_at);

create function public.assign_reply_thread()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  author uuid;
  root uuid;
begin
  select posted_by_account into author
  from public.listings
  where id = new.listing_id and state = 'active' and expires_at > now();

  if author is null then
    raise exception 'this listing is closed or has expired, so it takes no more replies';
  end if;

  if new.from_account <> author then
    -- Anyone else writes into their own thread, whatever thread_id they sent.
    select thread_id into root
    from public.listing_replies
    where listing_id = new.listing_id and from_account = new.from_account
    order by created_at, id
    limit 1;
    new.thread_id := coalesce(root, new.id);
  elsif new.thread_id is null or not exists (
    select 1 from public.listing_replies
    where id = new.thread_id
      and thread_id = id
      and listing_id = new.listing_id
      and from_account <> author
  ) then
    raise exception 'the author answers inside a thread that someone else started';
  end if;

  return new;
end;
$$;

create trigger listing_replies_thread
  before insert on public.listing_replies
  for each row execute function public.assign_reply_thread();

-- The axis was checked against the replying account's class. An author's
-- answer goes to someone whose own reply already passed that check, and the
-- author holds the listing's class by construction, so re-checking would refuse
-- an institution answering the parent who asked it.
create or replace function public.enforce_reply_axis()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  listing_class participant_class;
  listing_author uuid;
  ok boolean;
begin
  select posted_as, posted_by_account into listing_class, listing_author
  from public.listings where id = new.listing_id;

  if listing_class is null then
    raise exception 'listing % does not exist', new.listing_id;
  end if;

  if new.from_account <> listing_author then
    select exists (
      select 1
      from public.account_participants ap
      join public.permitted_axes ax
        on ax.a = listing_class and ax.b = ap.class
      where ap.account_id = new.from_account
    ) into ok;

    if not ok then
      raise exception
        'no permitted communication axis between this listing and the replying account';
    end if;
  end if;

  if not exists (
    select 1 from public.communication_waivers
    where account_id = new.from_account and withdrawn_at is null
  ) then
    raise exception 'the communication waiver has not been accepted';
  end if;

  return new;
end;
$$;

drop policy "reply visible to the two parties" on public.listing_replies;
create policy "reply visible to its thread and the listing's author" on public.listing_replies
  for select using (
    from_account = current_account_id()
    or public.is_my_listing(listing_id)
    or public.is_my_reply(thread_id)
  );

grant select (thread_id) on public.listing_replies to anon, authenticated;

create or replace view public.listing_replies_v with (security_invoker = true) as
  select id, listing_id, body, created_at,
         public.is_my_reply(id) as mine,
         thread_id
  from public.listing_replies;

-- Close one of the caller's own listings, or all of them when no id is given.
create function public.close_my_listings(target uuid default null)
returns integer
language sql
security definer
set search_path = public
as $$
  with closed as (
    update public.listings
    set state = 'withdrawn'
    where posted_by_account = current_account_id()
      and state = 'active'
      and (target is null or id = target)
    returning 1
  )
  select count(*)::integer from closed;
$$;

revoke all on function public.close_my_listings(uuid) from public;
grant execute on function public.close_my_listings(uuid) to authenticated;
