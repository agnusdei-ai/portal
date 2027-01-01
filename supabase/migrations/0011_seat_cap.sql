-- H03: the contract's seat cap. A null cap is no cap on enrolled seats.
-- The function is the one rule: the trigger enforces it, and setup asks it
-- first so a parent is told before a card is charged.

create function public.seat_refusal(target uuid)
returns text language sql security definer stable set search_path = public as $$
  select case
    when e.seat_cap <= (select count(*) from seats where account_id = target and state = 'active')
      then 'Every seat in your agreement is in use.'
  end
  from entitlements e
  where e.account_id = target;
$$;

revoke execute on function public.seat_refusal(uuid) from public, anon, authenticated;

create function public.enforce_seat_rules()
returns trigger language plpgsql security definer set search_path = public as $$
declare refusal text;
begin
  -- Serializes concurrent seats for one account, so the count cannot be raced.
  perform 1 from entitlements where account_id = new.account_id for update;
  refusal := seat_refusal(new.account_id);
  if refusal is not null then
    raise exception '%', refusal;
  end if;
  return new;
end;
$$;

create trigger seats_contract before insert on public.seats
  for each row execute function public.enforce_seat_rules();
