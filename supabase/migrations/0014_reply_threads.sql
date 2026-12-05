-- Reply threads: one conversation per replier per listing.
--
-- Before this, a reply was visible to its sender and to the listing's author,
-- so the author's answer to a replier was invisible to that replier. A thread
-- is the pair (listing, replier). thread_account (the replier) is hidden like
-- from_account; thread_id is an opaque key the views expose for grouping.

alter table public.listing_replies
  add column thread_id uuid,
  add column thread_account uuid references public.accounts (id) on delete cascade;

-- Existing replies: each sender's replies on a listing form one thread. An
-- author's earlier replies had no addressee and stay in the author's own thread.
update public.listing_replies set thread_account = from_account;
update public.listing_replies r
set thread_id = t.tid
from (
  select listing_id, thread_account, gen_random_uuid() as tid
  from (select distinct listing_id, thread_account from public.listing_replies) d
) t
where r.listing_id = t.listing_id and r.thread_account = t.thread_account;

alter table public.listing_replies
  alter column thread_id set not null,
  alter column thread_account set not null;

create index listing_replies_thread_idx on public.listing_replies (thread_id, created_at);
create index listing_replies_thread_account_idx on public.listing_replies (thread_account);

-- The author's replies are not checked against the axis table again: the
-- replier already passed it, and the author holds the listing's own class.
create or replace function public.enforce_reply_axis()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  listing_class participant_class;
  author uuid;
  ok boolean;
begin
  select posted_as, posted_by_account into listing_class, author
  from public.listings where id = new.listing_id;

  if listing_class is null then
    raise exception 'listing % does not exist', new.listing_id;
  end if;

  if new.from_account is distinct from author then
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

-- Assign the thread. A replier's reply joins their thread on the listing (or
-- starts it); the author's reply must name an existing thread, which is how
-- the answer reaches that replier and no one else. Whatever thread columns a
-- client sends are overwritten here.
create function public.assign_reply_thread()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  author uuid;
  addressee uuid;
  existing uuid;
begin
  select posted_by_account into author from public.listings where id = new.listing_id;

  if new.from_account is distinct from author then
    new.thread_account := new.from_account;
    select thread_id into existing from public.listing_replies
    where listing_id = new.listing_id and thread_account = new.from_account
    limit 1;
    new.thread_id := coalesce(existing, gen_random_uuid());
  elsif new.thread_id is null then
    new.thread_account := author;           -- a note on one's own listing
    new.thread_id := gen_random_uuid();
  else
    select thread_account into addressee from public.listing_replies
    where thread_id = new.thread_id and listing_id = new.listing_id
    limit 1;
    if addressee is null then
      raise exception 'No such conversation.';
    end if;
    if exists (
      select 1 from public.member_blocks
      where blocker_account = author and blocked_account = addressee
    ) then
      raise exception 'This listing is not taking replies.';
    end if;
    new.thread_account := addressee;
  end if;
  return new;
end;
$$;

create trigger listing_replies_thread
  before insert on public.listing_replies
  for each row execute function public.assign_reply_thread();

drop policy "reply visible to the two parties" on public.listing_replies;
create policy "reply visible to the two parties" on public.listing_replies
  for select using (
    from_account = current_account_id()
    or thread_account = current_account_id()
    or public.is_my_listing(listing_id)
  );

create or replace view public.listing_replies_v with (security_invoker = true) as
  select id, listing_id, body, created_at,
         public.is_my_reply(id) as mine,
         thread_id
  from public.listing_replies;

grant select (thread_id) on public.listing_replies to anon, authenticated;
