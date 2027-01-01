-- H05: a school plan takes no learner data until qualification is recorded
-- (Amendment 2 §4). A seat label is the only learner datum the portal accepts,
-- so the gate is the seat rule itself.

alter table public.entitlements
  add column learner_data_qualified boolean not null default false;

create function public.is_school_plan(kind text)
returns boolean language sql immutable as $$
  select kind in ('school_eval', 'per_learner', 'campus');
$$;

create or replace function public.seat_refusal(target uuid)
returns text language sql security definer stable set search_path = public as $$
  select case
    when is_school_plan(e.plan_kind) and not e.learner_data_qualified
      then 'This school agreement is not yet qualified for learner records.'
    when e.seat_cap <= (select count(*) from seats where account_id = target and state = 'active')
      then 'Every seat in your agreement is in use.'
  end
  from entitlements e
  where e.account_id = target;
$$;
