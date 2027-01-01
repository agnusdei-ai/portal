-- F09: catalog records are staged, then published by a human moderator only.
-- Metadata and links, never publisher text (blueprint §6).

-- A role scoped to no co-op stores a null, which a primary key forbids, so no
-- moderator could ever be granted.
alter table public.user_roles drop constraint user_roles_pkey;
alter table public.user_roles alter column coop_listing_id drop not null;
alter table public.user_roles
  add constraint user_roles_once unique nulls not distinct (user_id, role, coop_listing_id);

-- Launch states no Bede support (DECISIONS.md).
alter table public.curricula
  alter column bede_support drop not null,
  alter column bede_support drop default,
  add column url text check (url ~ '^https://'),
  add column faith_content boolean not null default false;
update public.curricula set bede_support = null, faith_content = (subject = 'Religion');

alter table public.resource_links
  add column faith_content boolean not null default false;

create table public.catalog_candidates (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('curriculum', 'resource')),
  title text not null check (char_length(title) between 3 and 200),
  publisher text,
  subject text not null,
  grade_min text,
  grade_max text,
  philosophy text,
  url text not null check (url ~ '^https://'),
  faith_content boolean not null, -- no default: someone has to say
  source_url text not null check (source_url ~ '^https://'),
  run_id text not null,
  retrieved_at timestamptz not null default now(),
  status text not null default 'staged'
    check (status in ('staged', 'published', 'rejected')),
  reviewed_by uuid references auth.users (id),
  reviewed_at timestamptz,
  unique (kind, url),
  constraint curriculum_has_publisher check (kind <> 'curriculum' or publisher is not null),
  constraint review_is_attributed check (
    (status = 'staged') = (reviewed_by is null) and (reviewed_by is null) = (reviewed_at is null)
  )
);

alter table public.catalog_candidates enable row level security;
create policy "moderators read candidates" on public.catalog_candidates
  for select using (public.has_role('moderator'));

-- The one way into the public catalog: no role may write those tables itself.
revoke insert, update on public.curricula, public.resource_links, public.catalog_candidates
  from anon, authenticated;
revoke insert, update on public.curricula, public.resource_links from service_role;
revoke update on public.catalog_candidates from service_role;

create function public.review_candidate(candidate uuid, approve boolean)
returns void language plpgsql security definer set search_path = public as $$
declare c catalog_candidates;
begin
  if not coalesce(has_role('moderator'), false) then
    raise exception 'only a moderator may review catalog candidates';
  end if;

  update catalog_candidates
     set status = case when approve then 'published' else 'rejected' end,
         reviewed_by = auth.uid(),
         reviewed_at = now()
   where id = candidate and status = 'staged'
  returning * into c;
  if not found then
    raise exception 'no staged candidate %', candidate;
  end if;

  if not approve then
    return;
  elsif c.kind = 'curriculum' then
    insert into curricula (slug, title, publisher, subject, grade_min, grade_max, philosophy, url, faith_content)
    values (
      trim(both '-' from lower(regexp_replace(c.publisher || ' ' || c.title, '[^a-zA-Z0-9]+', '-', 'g'))),
      c.title, c.publisher, c.subject, c.grade_min, c.grade_max, c.philosophy, c.url, c.faith_content
    );
  else
    insert into resource_links (title, url, subject, faith_content)
    values (c.title, c.url, c.subject, c.faith_content);
  end if;
end;
$$;
