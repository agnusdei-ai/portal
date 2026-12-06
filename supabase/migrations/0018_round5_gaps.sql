-- Closes the three round-5 gaps.

-- 1. What counts as visible. Text is measured after removing spaces and
-- invisible code points, so padding with zero-width characters buys nothing.
create function public.visible_length(t text)
returns integer language sql immutable parallel safe as $$
  select char_length(regexp_replace(
    t,
    '[[:space:] ­͏؜\u0085ᅟᅠ ឴឵᠋-᠏ -‏ -  -⁯⠀　ㅤ︀-️﻿ﾠ￼\U0001D173-\U0001D17A\U000E0000-\U000E007F]',
    '', 'g'));
$$;

alter table public.listings drop constraint listings_title_not_blank;
alter table public.listings drop constraint listings_body_not_blank;
alter table public.listing_replies drop constraint listing_replies_body_not_blank;

alter table public.listings add constraint listings_title_visible check (public.visible_length(title) >= 3) not valid;
alter table public.listings add constraint listings_body_visible check (public.visible_length(body) >= 10) not valid;
alter table public.listing_replies add constraint listing_replies_body_visible check (public.visible_length(body) >= 1) not valid;

-- 2. Serialise on the sender's account row, not on an advisory lock anyone can
-- take. FOR NO KEY UPDATE still lets foreign-key checks through, and a client
-- cannot lock a row it may not update.
create or replace function public.reply_gate(sender uuid)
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
    perform 1 from public.accounts where id = new.from_account for no key update;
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
