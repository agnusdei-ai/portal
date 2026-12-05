-- Account-wide roles (moderator, account_owner) could never be granted.
--
-- 0001 documents coop_listing_id as "Null for account-wide roles", but made it
-- part of the primary key, which forces NOT NULL. Inserting a moderator failed
-- with a not-null violation, so has_role('moderator') was false for everyone and
-- every moderator policy was unreachable. A unique index that treats nulls as
-- equal keeps one row per (user, role, scope) without the not-null.

alter table public.user_roles drop constraint user_roles_pkey;
alter table public.user_roles alter column coop_listing_id drop not null;
create unique index user_roles_scope_key
  on public.user_roles (user_id, role, coop_listing_id) nulls not distinct;
