-- G04: an operator reads reply bodies only through this function: moderator
-- role, second factor, a report or a ticket, and one audit row per reply.

create table public.operator_reads (
  id uuid primary key default gen_random_uuid(),
  operator_id uuid not null references auth.users (id),
  listing_id uuid not null, -- no foreign keys below: the audit outlives the reply
  reply_id uuid not null,
  ticket_ref text check (ticket_ref ~ '^[A-Za-z0-9-]{3,40}$'),
  read_at timestamptz not null default now()
);

alter table public.operator_reads enable row level security;
revoke insert, update, delete on public.operator_reads from anon, authenticated, service_role;

-- The service role could otherwise read every body without leaving a trace.
revoke select on public.listing_replies from service_role;
grant select (id, listing_id, from_account, created_at)
  on public.listing_replies to service_role;

create function public.operator_read_replies(listing uuid, ticket text default null)
returns table (reply_id uuid, body text, created_at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(has_role('moderator'), false) then
    raise exception 'only a moderator may read replies';
  end if;
  if coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'aal', '') <> 'aal2' then
    raise exception 'a second factor is required';
  end if;
  if ticket is null and not exists (
    select 1 from listing_reports p where p.listing_id = listing and p.resolved_at is null
  ) then
    raise exception 'an open report or a support ticket is required';
  end if;

  insert into operator_reads (operator_id, listing_id, reply_id, ticket_ref)
  select auth.uid(), listing, r.id, ticket from listing_replies r where r.listing_id = listing;

  return query
    select r.id, r.body, r.created_at from listing_replies r
    where r.listing_id = listing order by r.created_at;
end;
$$;
