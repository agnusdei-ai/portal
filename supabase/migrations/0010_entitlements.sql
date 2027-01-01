-- H01: one contract-driven entitlement per paying account (Amendment 2 §5).
-- Price, minimum, term and cap come from the signed contract, so no column
-- has a default that states one. Written by the operator, read by the owner.

create table public.entitlements (
  account_id uuid primary key references public.accounts (id) on delete cascade,
  contract_id text not null,
  plan_kind text not null
    check (plan_kind in ('family', 'coop', 'school_eval', 'per_learner', 'campus')),
  billing_unit text not null
    check (billing_unit in ('household', 'family', 'learner', 'campus')),
  seat_cap integer check (seat_cap > 0), -- null: unlimited enrolled seats
  minimum_monthly numeric(12, 2) check (minimum_monthly >= 0),
  term_start date,
  term_end date check (term_end >= term_start),
  price_ref text not null,
  status text not null default 'active'
    check (status in ('active', 'suspended', 'ended')),
  allow_faith_content boolean not null default false
);

alter table public.entitlements enable row level security;

create policy "read own entitlement" on public.entitlements
  for select using (account_id = public.current_account_id());
