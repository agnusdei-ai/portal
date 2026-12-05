-- Fixes from round 3 of the synthetic scenario run (reply threads).

create or replace function public.assign_reply_thread()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  author uuid;
  addressee uuid;
  existing uuid;
begin
  select posted_by_account into author from public.listings where id = new.listing_id;

  if new.from_account is distinct from author then
    -- One thread per replier per listing, also under concurrent first replies.
    perform pg_advisory_xact_lock(hashtext(new.listing_id::text || new.from_account::text));
    new.thread_account := new.from_account;
    select thread_id into existing from public.listing_replies
    where listing_id = new.listing_id and thread_account = new.from_account
    limit 1;
    new.thread_id := coalesce(existing, gen_random_uuid());
  elsif new.thread_id is null then
    new.thread_account := author;
    new.thread_id := gen_random_uuid();
  else
    select thread_account into addressee from public.listing_replies
    where thread_id = new.thread_id and listing_id = new.listing_id
    limit 1;
    if addressee is null then
      raise exception 'No such conversation.';
    end if;
    -- The author's message goes only to someone still able to receive it:
    -- not blocked, waiver in force, and a class that still pairs with the listing.
    if addressee <> author and (
      exists (
        select 1 from public.member_blocks
        where blocker_account = author and blocked_account = addressee
      )
      or not exists (
        select 1 from public.communication_waivers
        where account_id = addressee and withdrawn_at is null
      )
      or not exists (
        select 1
        from public.listings l
        join public.permitted_axes ax on ax.a = l.posted_as
        join public.account_participants ap on ap.class = ax.b and ap.account_id = addressee
        where l.id = new.listing_id
      )
    ) then
      raise exception 'This listing is not taking replies.';
    end if;
    new.thread_account := addressee;
  end if;
  return new;
end;
$$;

-- Clock, key and volume are set by an invoker trigger: a definer function sees
-- its owner as current_user and could not tell a client from the service.
create function public.reply_count_last_hour(sender uuid)
returns integer language sql security definer stable set search_path = public as $$
  select count(*)::integer from public.listing_replies
  where from_account = sender and created_at > now() - interval '1 hour';
$$;
revoke execute on function public.reply_count_last_hour(uuid) from public, anon, authenticated;
grant execute on function public.reply_count_last_hour(uuid) to authenticated;

create function public.limit_reply_inserts()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.created_at := now();
    new.id := gen_random_uuid();
    if public.reply_count_last_hour(new.from_account) >= 60 then
      raise exception 'You are sending messages too quickly. Try again later.';
    end if;
  end if;
  return new;
end;
$$;
create trigger listing_replies_0_client_limits
  before insert on public.listing_replies
  for each row execute function public.limit_reply_inserts();

-- Block from any row of a thread, the author's own included: the person is the
-- thread's replier.
create or replace function public.block_reply_sender(target_reply uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  sender uuid;
begin
  select r.thread_account into sender
  from public.listing_replies r
  join public.listings l on l.id = r.listing_id
  where r.id = target_reply and l.posted_by_account = current_account_id();

  if sender is null then
    raise exception 'No such reply.';
  end if;
  if sender = current_account_id() then
    return;
  end if;

  insert into public.member_blocks (blocker_account, blocked_account)
  values (current_account_id(), sender)
  on conflict do nothing;
end;
$$;

-- Whitespace of every kind, not just spaces.
alter table public.listings drop constraint listings_title_not_blank;
alter table public.listings add constraint listings_title_not_blank
  check (title !~ '^[[:space:]]*$') not valid;

-- Replies are written once. No policy allows more, so say it in the grants too.
revoke update, delete on public.listing_replies from anon, authenticated;
