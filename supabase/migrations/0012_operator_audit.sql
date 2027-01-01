-- Operator reads of reply or listing bodies leave an audit row (amendment 1,
-- 4.5). The row is written by the only function that returns a reply body to
-- an operator, in the same transaction as the read, so no body is returned
-- without one. There is no foreign key on the operator: the record must
-- outlive the account it names.

create table public.operator_reads (
  id uuid primary key default gen_random_uuid(),
  operator_account_id uuid not null,
  ticket text not null check (ticket ~ '^[A-Z]{2,8}-[0-9]{1,8}$'),
  target_type text not null check (target_type in ('reply', 'listing')),
  target_id uuid not null,
  read_at timestamptz not null default now()
);

alter table public.operator_reads enable row level security;

-- Only service_role may read the log, and nobody may change it, the table
-- owner included.
create policy "service role reads the operator log" on public.operator_reads
  for select to service_role using (true);
revoke all on public.operator_reads from public, anon, authenticated, service_role;
grant select on public.operator_reads to service_role;

create function public.operator_reads_append_only()
returns trigger
language plpgsql
as $$
begin
  raise exception 'the operator read log is append-only';
end;
$$;

create trigger operator_reads_no_change
  before update or delete on public.operator_reads
  for each row execute function public.operator_reads_append_only();
create trigger operator_reads_no_truncate
  before truncate on public.operator_reads
  for each statement execute function public.operator_reads_append_only();

create function public.operator_read_reply(reply_id uuid, ticket text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  operator uuid := current_account_id();
  reply_body text;
begin
  if not has_role('moderator') or operator is null then
    raise exception 'operator role required';
  end if;
  if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    raise exception 'a second-factor session is required';
  end if;

  select body into reply_body from public.listing_replies where id = reply_id;
  if not found then
    raise exception 'no such reply';
  end if;

  -- The ticket's format is the table's check; a bad one fails the insert and
  -- so returns no body.
  insert into public.operator_reads (operator_account_id, ticket, target_type, target_id)
  values (operator, ticket, 'reply', reply_id);

  return reply_body;
end;
$$;

revoke all on function public.operator_read_reply(uuid, text) from public, anon;
grant execute on function public.operator_read_reply(uuid, text) to authenticated;
