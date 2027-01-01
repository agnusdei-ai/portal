-- A contract's seat cap holds where seats are written (amendment 2 §4.5).
-- Null is unlimited enrolled seats; it says nothing about simultaneous use.
-- An account with no active entitlement keeps today's per-purchase seats.
-- Returns the cap when the account has no room for another active seat, else
-- null. Checkout asks it too, so a capped account is refused before any charge.
create function public.seat_cap_hit(acct uuid, except_seat uuid default null) returns integer
language sql stable as $$
  select e.seat_cap from public.entitlements e
   where e.account_id = acct and e.status = 'active' and e.seat_cap is not null
     and (select count(*) from public.seats
           where account_id = acct and state = 'active' and id is distinct from except_seat) >= e.seat_cap
$$;

create function public.enforce_seat_cap() returns trigger
language plpgsql as $$
declare
  cap integer;
begin
  if new.state <> 'active' then
    return new;
  end if;

  -- Locked so two concurrent issues cannot both see room for one.
  perform 1 from public.entitlements
   where account_id = new.account_id and status = 'active' for update;

  cap := public.seat_cap_hit(new.account_id, new.id);
  if cap is not null then
    raise exception 'seat cap of % reached for this contract', cap;
  end if;
  return new;
end
$$;

create trigger enforce_seat_cap before insert or update of state on public.seats
  for each row execute function public.enforce_seat_cap();
