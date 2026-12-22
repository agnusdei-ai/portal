-- R90: the waiver a member accepts must be one the service published.
-- The database holds the versions in force. A client's acceptance is checked
-- against them, so a forged version or hash is refused, not stored.
--
-- Publishing a new waiver text is a migration that adds its row here; the
-- test in tests/waiver-versions.test.mjs fails if the code's text and this
-- table disagree.

create table public.waiver_versions (
  version text primary key check (char_length(version) between 1 and 40),
  sha256 bytea not null check (octet_length(sha256) = 32),
  published_at timestamptz not null default now()
);
alter table public.waiver_versions enable row level security;
-- No policy and no client grant: only the definer check below reads it.
revoke all on public.waiver_versions from anon, authenticated;

insert into public.waiver_versions (version, sha256)
values ('2026-10-09.1', decode('d78753e725bf3e6e482dece488b3235088b68cb6ed9473c5eda74d041cc4254b', 'hex'));

create function public.waiver_version_published(v text, h bytea)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.waiver_versions where version = v and sha256 = h);
$$;
revoke execute on function public.waiver_version_published(text, bytea) from public, anon;
grant execute on function public.waiver_version_published(text, bytea) to authenticated;

create or replace function public.limit_waiver_insert()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.accepted_at := now();
    new.withdrawn_at := null;
    if not public.waiver_version_published(new.version, new.sha256) then
      raise exception 'That is not a waiver acceptance.';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.limit_waiver_changes()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if new.account_id is distinct from old.account_id then
    raise exception 'A waiver cannot change hands.';
  end if;
  if new.withdrawn_at is null and old.withdrawn_at is not null then
    if not public.waiver_version_published(new.version, new.sha256) then
      raise exception 'That is not a waiver acceptance.';
    end if;
    new.accepted_at := now();
  elsif new.withdrawn_at is not null then
    new.withdrawn_at := coalesce(old.withdrawn_at, now());
    new.accepted_at := old.accepted_at;
    new.version := old.version;
    new.sha256 := old.sha256;
  else
    new.accepted_at := old.accepted_at;
    new.version := old.version;
    new.sha256 := old.sha256;
  end if;
  return new;
end;
$$;
