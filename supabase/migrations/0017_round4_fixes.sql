-- Fixes from round 4 of the synthetic scenario run.

-- The rate limit: counted under a per-sender lock so concurrent inserts cannot
-- all read the same count, and answered only for the caller's own account.
drop function public.reply_count_last_hour(uuid);
create function public.reply_gate(sender uuid)
returns integer language plpgsql security definer set search_path = public as $$
begin
  if sender is distinct from public.current_account_id() then
    raise exception 'Replies are sent as yourself.';
  end if;
  perform pg_advisory_xact_lock(hashtext('reply-rate:' || sender::text));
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

-- "Blank" is any text with nothing visible in it: ordinary and Unicode spaces,
-- no-break and zero-width characters, the byte-order mark, the braille blank.
alter table public.listings drop constraint listings_title_not_blank;
alter table public.listings add constraint listings_title_not_blank
  check (title ~ '[^[:space:] \u0085 ᠎ -‏ -  -⁯⠀　﻿]') not valid;
alter table public.listings add constraint listings_body_not_blank
  check (body ~ '[^[:space:] \u0085 ᠎ -‏ -  -⁯⠀　﻿]') not valid;
alter table public.listing_replies add constraint listing_replies_body_not_blank
  check (body ~ '[^[:space:] \u0085 ᠎ -‏ -  -⁯⠀　﻿]') not valid;

-- Only the class trigger (a definer function) needs this; clients do not.
revoke execute on function public.holds_class(uuid, participant_class) from public, anon, authenticated;
