-- Operator reads of reply bodies leave an audit row (amendment 1, 4.5). The
-- row is written by the only function that returns a reply body to an
-- operator, in the same transaction as the read, so no body is returned
-- without one. That is why service_role, which bypasses RLS, has no direct
-- select on listing_replies below. There is no foreign key on the operator:
-- the record must outlive the account it names.

-- A registered support case. Reads of unreported replies need one of these;
-- reads of reported listings do not. Registered server-side only.
create table public.operator_tickets (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique check (ref ~ '^[A-Z]{2,8}-[0-9]{1,8}$'),
  opened_by uuid not null,
  -- A ticket covers one reply. One ref cannot authorize reads of unrelated replies.
  reply_id uuid not null,
  created_at timestamptz not null default now()
);

alter table public.operator_tickets enable row level security;
create policy "service role manages tickets" on public.operator_tickets
  for all to service_role using (true) with check (true);
revoke all on public.operator_tickets from public, anon, authenticated, service_role;
grant select, insert on public.operator_tickets to service_role;

create table public.operator_reads (
  id uuid primary key default gen_random_uuid(),
  operator_account_id uuid not null,
  ticket text not null check (ticket ~ '^[A-Z]{2,8}-[0-9]{1,8}$'),
  target_type text not null check (target_type = 'reply'),
  target_id uuid not null,
  read_at timestamptz not null default now()
);

alter table public.operator_reads enable row level security;

-- Only service_role may read the log. No role holds a change grant, and
-- triggers block update, delete and truncate even for the table owner. An
-- owner or superuser can still disable the triggers, so this is not tamper
-- evidence; ship the log to storage they do not control if that is required.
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

  select r.body into reply_body
  from public.listing_replies r
  join public.listings l on l.id = r.listing_id
  where r.id = reply_id
    and r.from_account is distinct from operator
    and l.posted_by_account is distinct from operator;
  if not found then
    raise exception 'no such reply';
  end if;

  -- Amendment 1, 4.5: reported items and defined support cases only. A report
  -- counts when it is about this reply, is still open, and was not filed by the
  -- operator. A ticket counts when it names this reply.
  if not exists (
       select 1 from public.listing_reports p
       where p.reply_id = operator_read_reply.reply_id
         and p.resolved_at is null
         and p.reported_by is not null
         and p.reported_by <> operator
     )
     and not exists (
       select 1 from public.operator_tickets t
       where t.ref = ticket and t.reply_id = operator_read_reply.reply_id
     ) then
    raise exception 'no open report or registered ticket covers this reply';
  end if;

  -- The ticket's format is the table's check; a bad one fails the insert and
  -- so returns no body.
  insert into public.operator_reads (operator_account_id, ticket, target_type, target_id)
  values (operator, ticket, 'reply', reply_id);

  return reply_body;
end;
$$;

-- Moderation reads go through operator_read_reply; nothing else may read
-- reply bodies with the service key and leave no audit row.
revoke select on public.listing_replies from service_role;

revoke all on function public.operator_read_reply(uuid, text) from public, anon;
grant execute on function public.operator_read_reply(uuid, text) to authenticated;
