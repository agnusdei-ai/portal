-- Forward from 0008 to the release schema. No reset; nothing is deleted or rewritten.
CREATE TYPE public.billing_unit AS ENUM (
    'household',
    'family',
    'learner',
    'campus'
);
CREATE TYPE public.candidate_state AS ENUM (
    'staged',
    'approved',
    'rejected'
);
CREATE TYPE public.catalog_kind AS ENUM (
    'curriculum',
    'resource'
);
CREATE TYPE public.entitlement_status AS ENUM (
    'active',
    'suspended',
    'ended'
);
CREATE TYPE public.plan_kind AS ENUM (
    'family',
    'coop',
    'school_eval',
    'per_learner',
    'campus'
);

-- Legacy consent rows keep their stored name untouched; every new row takes a seat label.
alter table consent.consent_records
  add column seat_label text,
  alter column child_account_name drop not null,
  add constraint seat_label_format check (seat_label ~ '^[a-z]{2,24}\.[2-9a-hjkmnp-z]{4,6}$'),
  add constraint one_seat_name check (num_nonnulls(child_account_name, seat_label) = 1);
create function consent.refuse_new_child_name() returns trigger language plpgsql as $$
begin
  if new.child_account_name is not null and (tg_op = 'INSERT' or new.child_account_name is distinct from old.child_account_name) then
    raise exception 'new consent records take a seat label';
  end if;
  return new;
end
$$;
create trigger no_new_child_name before insert or update on consent.consent_records
  for each row execute function consent.refuse_new_child_name();

CREATE TABLE public.catalog_candidates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind public.catalog_kind NOT NULL,
    title text NOT NULL,
    publisher text,
    subject text NOT NULL,
    grade_min text,
    grade_max text,
    philosophy text,
    url text NOT NULL,
    source_url text NOT NULL,
    retrieved_on date NOT NULL,
    faith_content boolean DEFAULT false NOT NULL,
    agent_run_id text NOT NULL,
    state public.candidate_state DEFAULT 'staged'::public.candidate_state NOT NULL,
    reviewed_by uuid,
    reviewed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT catalog_candidates_check CHECK (((kind <> 'curriculum'::public.catalog_kind) OR (publisher IS NOT NULL))),
    CONSTRAINT catalog_candidates_check1 CHECK (((state = 'staged'::public.candidate_state) = (reviewed_by IS NULL))),
    CONSTRAINT catalog_candidates_source_url_check CHECK ((source_url ~ '^https://'::text)),
    CONSTRAINT catalog_candidates_title_check CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200))),
    CONSTRAINT catalog_candidates_url_check CHECK ((url ~ '^https://'::text))
);
CREATE TABLE public.entitlements (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    account_id uuid NOT NULL,
    contract_id text NOT NULL,
    plan_kind public.plan_kind NOT NULL,
    billing_unit public.billing_unit NOT NULL,
    seat_cap integer,
    minimum_monthly text,
    term_start date NOT NULL,
    term_end date,
    price_ref text NOT NULL,
    status public.entitlement_status DEFAULT 'active'::public.entitlement_status NOT NULL,
    allow_faith_content boolean NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT entitlements_check CHECK ((term_end > term_start)),
    CONSTRAINT entitlements_seat_cap_check CHECK ((seat_cap > 0))
);
CREATE TABLE public.operator_reads (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    operator_user_id uuid NOT NULL,
    listing_id uuid NOT NULL,
    reason text NOT NULL,
    ticket_ref text,
    read_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT operator_reads_check CHECK (((reason = 'support'::text) = (ticket_ref IS NOT NULL))),
    CONSTRAINT operator_reads_reason_check CHECK ((reason = ANY (ARRAY['report'::text, 'support'::text]))),
    CONSTRAINT operator_reads_ticket_ref_check CHECK ((ticket_ref ~ '^[A-Za-z0-9-]{3,40}$'::text))
);
CREATE TABLE public.support_cases (
    ref text NOT NULL,
    listing_id uuid NOT NULL,
    opened_at timestamp with time zone DEFAULT now() NOT NULL,
    closed_at timestamp with time zone,
    CONSTRAINT support_cases_ref_check CHECK ((ref ~ '^[A-Za-z0-9-]{3,40}$'::text))
);

-- Existing catalog rows are kept. They stay hidden until a reviewer publishes a sourced record.
alter table public.curricula
  alter column bede_support drop not null, alter column bede_support drop default,
  add column url text, add column faith_content boolean not null default false,
  add column source_url text, add column retrieved_on date, add column reviewed_by uuid, add column reviewed_at timestamptz;
alter table public.resource_links
  add column faith_content boolean not null default false,
  add column source_url text, add column retrieved_on date, add column reviewed_by uuid, add column reviewed_at timestamptz;
alter table public.user_roles drop constraint user_roles_pkey, alter column coop_listing_id drop not null;
drop policy "catalogue is public" on public.curricula;
drop policy "resources are public" on public.resource_links;

CREATE FUNCTION consent.seat_code() RETURNS text
    LANGUAGE sql
    AS $$
  select string_agg(substr('23456789abcdefghjkmnpqrstuvwxyz', 1 + floor(random() * 31)::int, 1), '')
    from generate_series(1, 5)
$$;
ALTER FUNCTION consent.seat_code() OWNER TO postgres;
CREATE FUNCTION public.agreement_names_no_coop() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  if exists (select 1 from public.coop_listings where id::text = new.contract_id or slug = new.contract_id) then
    raise exception 'an agreement ID must not name a co-op listing';
  end if;
  return new;
end
$$;
ALTER FUNCTION public.agreement_names_no_coop() OWNER TO postgres;
CREATE FUNCTION public.enforce_seat_cap() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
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
ALTER FUNCTION public.enforce_seat_cap() OWNER TO postgres;
CREATE FUNCTION public.entitlement_defaults() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.allow_faith_content := coalesce(new.allow_faith_content, new.plan_kind in ('family', 'coop'));
  return new;
end
$$;
ALTER FUNCTION public.entitlement_defaults() OWNER TO postgres;
CREATE FUNCTION public.entitlement_terms_fixed() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  if (new.account_id, new.contract_id, new.plan_kind, new.billing_unit, new.seat_cap,
      new.minimum_monthly, new.term_start, new.price_ref, new.allow_faith_content)
     is distinct from
     (old.account_id, old.contract_id, old.plan_kind, old.billing_unit, old.seat_cap,
      old.minimum_monthly, old.term_start, old.price_ref, old.allow_faith_content) then
    raise exception 'entitlement terms are fixed; record an amendment as a new entitlement';
  end if;
  return new;
end
$$;
ALTER FUNCTION public.entitlement_terms_fixed() OWNER TO postgres;
CREATE FUNCTION public.expire_replies() RETURNS integer
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  with gone as (
    delete from public.listing_replies where created_at < now() - interval '12 months' returning 1
  )
  select count(*)::integer from gone
$$;
ALTER FUNCTION public.expire_replies() OWNER TO postgres;
CREATE FUNCTION public.faith_content_allowed() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select coalesce(
    (select allow_faith_content from public.entitlements
      where account_id = current_account_id() and status = 'active'
        and (term_end is null or term_end >= current_date)),
    (select false from public.entitlements
      where account_id = current_account_id()
        and plan_kind in ('school_eval', 'per_learner', 'campus') limit 1),
    true)
$$;
ALTER FUNCTION public.faith_content_allowed() OWNER TO postgres;
CREATE FUNCTION public.operator_read_replies(listing uuid, ticket text DEFAULT NULL::text) RETURNS TABLE(id uuid, body text, created_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  why text;
begin
  if auth.uid() is null or not has_role('moderator') or coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    raise exception 'operator reads need a moderator in a multi-factor session';
  end if;

  -- A ticket is authority only as an open case that support opened (service
  -- role) for this listing; a moderator cannot issue one by typing a string.
  if ticket is not null and exists (
    select 1 from public.support_cases c
     where c.ref = ticket and c.listing_id = listing and c.closed_at is null
  ) then
    why := 'support';
  elsif exists (select 1 from public.listing_reports r where r.listing_id = listing and r.reported_by is not null and r.resolved_at is null) then
    why := 'report';
  else
    raise exception 'operator reads need a report on this listing or a support ticket';
  end if;

  insert into public.operator_reads (operator_user_id, listing_id, reason, ticket_ref)
  values (auth.uid(), listing, why, case when why = 'support' then ticket end);

  -- A report opens only what its reporter could read: their own replies, or
  -- every reply when they own the listing. A ticket is its own authority.
  return query
    select r.id, r.body, r.created_at from public.listing_replies r
     where r.listing_id = listing
       and (why = 'support' or exists (
         select 1 from public.listing_reports p join public.listings l on l.id = p.listing_id
          where p.listing_id = listing and p.reported_by is not null and p.resolved_at is null
            and (r.from_account = p.reported_by or l.posted_by_account = p.reported_by)))
     order by r.created_at;
end
$$;
ALTER FUNCTION public.operator_read_replies(listing uuid, ticket text) OWNER TO postgres;
CREATE FUNCTION public.review_candidate(candidate uuid, approve boolean) RETURNS void
    LANGUAGE plpgsql STRICT SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  c public.catalog_candidates;
begin
  if auth.uid() is null or not has_role('catalog_reviewer') then
    raise exception 'only a signed-in catalog reviewer can review';
  end if;

  update public.catalog_candidates
     set state = case when approve then 'approved'::candidate_state else 'rejected' end,
         reviewed_by = auth.uid(), reviewed_at = now()
   where id = candidate and state = 'staged'
  returning * into c;
  if not found then
    raise exception 'no staged candidate %', candidate;
  end if;

  if not approve then
    return;
  end if;

  if c.kind = 'curriculum' then
    insert into public.curricula
      (slug, title, publisher, subject, grade_min, grade_max, philosophy, url,
       faith_content, source_url, retrieved_on, reviewed_by, reviewed_at)
    values
      (trim(both '-' from regexp_replace(lower(c.publisher || '-' || c.title), '[^a-z0-9]+', '-', 'g')),
       c.title, c.publisher, c.subject, c.grade_min, c.grade_max, c.philosophy, c.url,
       c.faith_content, c.source_url, c.retrieved_on, c.reviewed_by, c.reviewed_at);
  else
    insert into public.resource_links
      (title, url, subject, faith_content, source_url, retrieved_on, reviewed_by, reviewed_at)
    values
      (c.title, c.url, c.subject, c.faith_content, c.source_url, c.retrieved_on, c.reviewed_by, c.reviewed_at);
  end if;
end
$$;
ALTER FUNCTION public.review_candidate(candidate uuid, approve boolean) OWNER TO postgres;
CREATE FUNCTION public.seat_cap_hit(acct uuid, except_seat uuid DEFAULT NULL::uuid) RETURNS integer
    LANGUAGE sql STABLE
    AS $$
  select e.seat_cap from public.entitlements e
   where e.account_id = acct and e.status = 'active' and e.seat_cap is not null
     and (select count(*) from public.seats
           where account_id = acct and state = 'active' and id is distinct from except_seat) >= e.seat_cap
$$;
ALTER FUNCTION public.seat_cap_hit(acct uuid, except_seat uuid) OWNER TO postgres;

ALTER TABLE ONLY public.catalog_candidates
    ADD CONSTRAINT catalog_candidates_pkey PRIMARY KEY (id);
ALTER TABLE public.curricula
    ADD CONSTRAINT curricula_reviewed CHECK (((url IS NOT NULL) AND (source_url IS NOT NULL) AND (reviewed_by IS NOT NULL) AND (reviewed_at IS NOT NULL))) NOT VALID;
ALTER TABLE ONLY public.entitlements
    ADD CONSTRAINT entitlements_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.operator_reads
    ADD CONSTRAINT operator_reads_pkey PRIMARY KEY (id);
ALTER TABLE public.resource_links
    ADD CONSTRAINT resource_links_reviewed CHECK (((source_url IS NOT NULL) AND (reviewed_by IS NOT NULL) AND (reviewed_at IS NOT NULL))) NOT VALID;
ALTER TABLE ONLY public.support_cases
    ADD CONSTRAINT support_cases_pkey PRIMARY KEY (ref);
CREATE UNIQUE INDEX consent_records_seat_code_idx ON consent.consent_records USING btree (owner_user_id, split_part(seat_label, '.'::text, 2));
CREATE UNIQUE INDEX catalog_candidates_url_idx ON public.catalog_candidates USING btree (url) WHERE (state <> 'rejected'::public.candidate_state);
CREATE UNIQUE INDEX entitlements_one_active_idx ON public.entitlements USING btree (account_id) WHERE (status = 'active'::public.entitlement_status);
CREATE UNIQUE INDEX user_roles_unique_idx ON public.user_roles USING btree (user_id, role, coop_listing_id) NULLS NOT DISTINCT;
CREATE TRIGGER agreement_names_no_coop BEFORE INSERT ON public.entitlements FOR EACH ROW EXECUTE FUNCTION public.agreement_names_no_coop();
CREATE TRIGGER enforce_seat_cap BEFORE INSERT OR UPDATE OF state ON public.seats FOR EACH ROW EXECUTE FUNCTION public.enforce_seat_cap();
CREATE TRIGGER entitlement_defaults BEFORE INSERT ON public.entitlements FOR EACH ROW EXECUTE FUNCTION public.entitlement_defaults();
CREATE TRIGGER entitlement_terms_fixed BEFORE UPDATE ON public.entitlements FOR EACH ROW EXECUTE FUNCTION public.entitlement_terms_fixed();
ALTER TABLE ONLY public.catalog_candidates
    ADD CONSTRAINT catalog_candidates_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES auth.users(id);
ALTER TABLE ONLY public.curricula
    ADD CONSTRAINT curricula_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES auth.users(id);
ALTER TABLE ONLY public.entitlements
    ADD CONSTRAINT entitlements_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.operator_reads
    ADD CONSTRAINT operator_reads_listing_id_fkey FOREIGN KEY (listing_id) REFERENCES public.listings(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.operator_reads
    ADD CONSTRAINT operator_reads_operator_user_id_fkey FOREIGN KEY (operator_user_id) REFERENCES auth.users(id);
ALTER TABLE ONLY public.resource_links
    ADD CONSTRAINT resource_links_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES auth.users(id);
ALTER TABLE ONLY public.support_cases
    ADD CONSTRAINT support_cases_listing_id_fkey FOREIGN KEY (listing_id) REFERENCES public.listings(id) ON DELETE CASCADE;
ALTER TABLE consent.consent_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE consent.notice_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalog_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entitlements ENABLE ROW LEVEL SECURITY;
CREATE POLICY "moderators read the audit log" ON public.operator_reads FOR SELECT USING (public.has_role('moderator'::public.portal_role));
ALTER TABLE public.operator_reads ENABLE ROW LEVEL SECURITY;
CREATE POLICY "owner reads own entitlements" ON public.entitlements FOR SELECT USING ((account_id = public.current_account_id()));
CREATE POLICY "reviewed catalog is public" ON public.curricula FOR SELECT USING (((reviewed_at IS NOT NULL) AND ((NOT faith_content) OR public.faith_content_allowed())));
CREATE POLICY "reviewed resources are public" ON public.resource_links FOR SELECT USING (((reviewed_at IS NOT NULL) AND ((NOT faith_content) OR public.faith_content_allowed())));
CREATE POLICY "reviewers read candidates" ON public.catalog_candidates FOR SELECT USING (public.has_role('catalog_reviewer'::public.portal_role));
ALTER TABLE public.support_cases ENABLE ROW LEVEL SECURITY;

revoke all on schema consent from public, anon, authenticated, service_role;
revoke all on table consent.consent_records from anon, authenticated, service_role;
revoke all on table consent.notice_versions from anon, authenticated, service_role;
revoke all on function consent.seat_code() from public, anon, authenticated, service_role;
grant execute on function consent.seat_code() to public;
revoke all on schema public from anon, authenticated, service_role;
grant usage on schema public to anon;
grant usage on schema public to authenticated;
grant usage on schema public to service_role;
revoke all on table public.abuse_events from anon, authenticated, service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.abuse_events to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.abuse_events to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.abuse_events to service_role;
revoke all on table public.account_participants from anon, authenticated, service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.account_participants to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.account_participants to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.account_participants to service_role;
revoke all on table public.accounts from anon, authenticated, service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.accounts to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.accounts to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.accounts to service_role;
revoke all on function public.agreement_names_no_coop() from public, anon, authenticated, service_role;
grant execute on function public.agreement_names_no_coop() to anon;
grant execute on function public.agreement_names_no_coop() to authenticated;
grant execute on function public.agreement_names_no_coop() to public;
grant execute on function public.agreement_names_no_coop() to service_role;
revoke all on table public.bookmarks from anon, authenticated, service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.bookmarks to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.bookmarks to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.bookmarks to service_role;
revoke all on table public.catalog_candidates from anon, authenticated, service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.catalog_candidates to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.catalog_candidates to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.catalog_candidates to service_role;
revoke all on table public.communication_waivers from anon, authenticated, service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.communication_waivers to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.communication_waivers to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.communication_waivers to service_role;
revoke all on table public.coop_affiliations from anon, authenticated, service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.coop_affiliations to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.coop_affiliations to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.coop_affiliations to service_role;
revoke all on table public.coop_listings from anon, authenticated, service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.coop_listings to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.coop_listings to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.coop_listings to service_role;
revoke all on function public.current_account_id() from public, anon, authenticated, service_role;
grant execute on function public.current_account_id() to anon;
grant execute on function public.current_account_id() to authenticated;
grant execute on function public.current_account_id() to public;
grant execute on function public.current_account_id() to service_role;
revoke all on table public.curricula from anon, authenticated, service_role;
grant SELECT (bede_support) on table public.curricula to anon;
grant SELECT (bede_support) on table public.curricula to authenticated;
grant SELECT (bede_support) on table public.curricula to service_role;
grant SELECT (created_at) on table public.curricula to anon;
grant SELECT (created_at) on table public.curricula to authenticated;
grant SELECT (created_at) on table public.curricula to service_role;
grant SELECT (faith_content) on table public.curricula to anon;
grant SELECT (faith_content) on table public.curricula to authenticated;
grant SELECT (faith_content) on table public.curricula to service_role;
grant SELECT (grade_max) on table public.curricula to anon;
grant SELECT (grade_max) on table public.curricula to authenticated;
grant SELECT (grade_max) on table public.curricula to service_role;
grant SELECT (grade_min) on table public.curricula to anon;
grant SELECT (grade_min) on table public.curricula to authenticated;
grant SELECT (grade_min) on table public.curricula to service_role;
grant SELECT (id) on table public.curricula to anon;
grant SELECT (id) on table public.curricula to authenticated;
grant SELECT (id) on table public.curricula to service_role;
grant SELECT (philosophy) on table public.curricula to anon;
grant SELECT (philosophy) on table public.curricula to authenticated;
grant SELECT (philosophy) on table public.curricula to service_role;
grant SELECT (publisher) on table public.curricula to anon;
grant SELECT (publisher) on table public.curricula to authenticated;
grant SELECT (publisher) on table public.curricula to service_role;
grant SELECT (retrieved_on) on table public.curricula to anon;
grant SELECT (retrieved_on) on table public.curricula to authenticated;
grant SELECT (retrieved_on) on table public.curricula to service_role;
grant SELECT (reviewed_at) on table public.curricula to anon;
grant SELECT (reviewed_at) on table public.curricula to authenticated;
grant SELECT (reviewed_at) on table public.curricula to service_role;
grant SELECT (slug) on table public.curricula to anon;
grant SELECT (slug) on table public.curricula to authenticated;
grant SELECT (slug) on table public.curricula to service_role;
grant SELECT (source_url) on table public.curricula to anon;
grant SELECT (source_url) on table public.curricula to authenticated;
grant SELECT (source_url) on table public.curricula to service_role;
grant SELECT (subject) on table public.curricula to anon;
grant SELECT (subject) on table public.curricula to authenticated;
grant SELECT (subject) on table public.curricula to service_role;
grant SELECT (title) on table public.curricula to anon;
grant SELECT (title) on table public.curricula to authenticated;
grant SELECT (title) on table public.curricula to service_role;
grant SELECT (url) on table public.curricula to anon;
grant SELECT (url) on table public.curricula to authenticated;
grant SELECT (url) on table public.curricula to service_role;
revoke all on function public.directs_coop(target_coop uuid) from public, anon, authenticated, service_role;
grant execute on function public.directs_coop(target_coop uuid) to anon;
grant execute on function public.directs_coop(target_coop uuid) to authenticated;
grant execute on function public.directs_coop(target_coop uuid) to public;
grant execute on function public.directs_coop(target_coop uuid) to service_role;
revoke all on function public.enforce_listing_class() from public, anon, authenticated, service_role;
grant execute on function public.enforce_listing_class() to anon;
grant execute on function public.enforce_listing_class() to authenticated;
grant execute on function public.enforce_listing_class() to public;
grant execute on function public.enforce_listing_class() to service_role;
revoke all on function public.enforce_reply_axis() from public, anon, authenticated, service_role;
grant execute on function public.enforce_reply_axis() to anon;
grant execute on function public.enforce_reply_axis() to authenticated;
grant execute on function public.enforce_reply_axis() to public;
grant execute on function public.enforce_reply_axis() to service_role;
revoke all on function public.enforce_seat_cap() from public, anon, authenticated, service_role;
grant execute on function public.enforce_seat_cap() to anon;
grant execute on function public.enforce_seat_cap() to authenticated;
grant execute on function public.enforce_seat_cap() to public;
grant execute on function public.enforce_seat_cap() to service_role;
revoke all on function public.entitlement_defaults() from public, anon, authenticated, service_role;
grant execute on function public.entitlement_defaults() to anon;
grant execute on function public.entitlement_defaults() to authenticated;
grant execute on function public.entitlement_defaults() to public;
grant execute on function public.entitlement_defaults() to service_role;
revoke all on function public.entitlement_terms_fixed() from public, anon, authenticated, service_role;
grant execute on function public.entitlement_terms_fixed() to anon;
grant execute on function public.entitlement_terms_fixed() to authenticated;
grant execute on function public.entitlement_terms_fixed() to public;
grant execute on function public.entitlement_terms_fixed() to service_role;
revoke all on table public.entitlements from anon, authenticated, service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.entitlements to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.entitlements to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.entitlements to service_role;
revoke all on function public.expire_replies() from public, anon, authenticated, service_role;
grant execute on function public.expire_replies() to service_role;
revoke all on function public.faith_content_allowed() from public, anon, authenticated, service_role;
grant execute on function public.faith_content_allowed() to anon;
grant execute on function public.faith_content_allowed() to authenticated;
grant execute on function public.faith_content_allowed() to public;
grant execute on function public.faith_content_allowed() to service_role;
revoke all on function public.has_role(target portal_role) from public, anon, authenticated, service_role;
grant execute on function public.has_role(target portal_role) to anon;
grant execute on function public.has_role(target portal_role) to authenticated;
grant execute on function public.has_role(target portal_role) to public;
grant execute on function public.has_role(target portal_role) to service_role;
revoke all on function public.holds_class(target_account uuid, target_class participant_class) from public, anon, authenticated, service_role;
grant execute on function public.holds_class(target_account uuid, target_class participant_class) to anon;
grant execute on function public.holds_class(target_account uuid, target_class participant_class) to authenticated;
grant execute on function public.holds_class(target_account uuid, target_class participant_class) to public;
grant execute on function public.holds_class(target_account uuid, target_class participant_class) to service_role;
revoke all on function public.is_my_listing(target uuid) from public, anon, authenticated, service_role;
grant execute on function public.is_my_listing(target uuid) to anon;
grant execute on function public.is_my_listing(target uuid) to authenticated;
grant execute on function public.is_my_listing(target uuid) to public;
grant execute on function public.is_my_listing(target uuid) to service_role;
revoke all on function public.is_my_reply(target uuid) from public, anon, authenticated, service_role;
grant execute on function public.is_my_reply(target uuid) to anon;
grant execute on function public.is_my_reply(target uuid) to authenticated;
grant execute on function public.is_my_reply(target uuid) to public;
grant execute on function public.is_my_reply(target uuid) to service_role;
revoke all on table public.listing_replies from anon, authenticated, service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.listing_replies to service_role;
grant DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE on table public.listing_replies to anon;
grant DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE on table public.listing_replies to authenticated;
grant SELECT (body) on table public.listing_replies to anon;
grant SELECT (body) on table public.listing_replies to authenticated;
grant SELECT (created_at) on table public.listing_replies to anon;
grant SELECT (created_at) on table public.listing_replies to authenticated;
grant SELECT (id) on table public.listing_replies to anon;
grant SELECT (id) on table public.listing_replies to authenticated;
grant SELECT (listing_id) on table public.listing_replies to anon;
grant SELECT (listing_id) on table public.listing_replies to authenticated;
revoke all on table public.listing_replies_v from anon, authenticated, service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.listing_replies_v to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.listing_replies_v to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.listing_replies_v to service_role;
revoke all on table public.listing_reports from anon, authenticated, service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.listing_reports to service_role;
grant DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE on table public.listing_reports to anon;
grant DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE on table public.listing_reports to authenticated;
revoke all on table public.listings from anon, authenticated, service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.listings to service_role;
grant DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE on table public.listings to anon;
grant DELETE, INSERT, REFERENCES, TRIGGER, TRUNCATE, UPDATE on table public.listings to authenticated;
grant SELECT (body) on table public.listings to anon;
grant SELECT (body) on table public.listings to authenticated;
grant SELECT (category) on table public.listings to anon;
grant SELECT (category) on table public.listings to authenticated;
grant SELECT (created_at) on table public.listings to anon;
grant SELECT (created_at) on table public.listings to authenticated;
grant SELECT (expires_at) on table public.listings to anon;
grant SELECT (expires_at) on table public.listings to authenticated;
grant SELECT (id) on table public.listings to anon;
grant SELECT (id) on table public.listings to authenticated;
grant SELECT (posted_as) on table public.listings to anon;
grant SELECT (posted_as) on table public.listings to authenticated;
grant SELECT (region) on table public.listings to anon;
grant SELECT (region) on table public.listings to authenticated;
grant SELECT (state) on table public.listings to anon;
grant SELECT (state) on table public.listings to authenticated;
grant SELECT (state_code) on table public.listings to anon;
grant SELECT (state_code) on table public.listings to authenticated;
grant SELECT (title) on table public.listings to anon;
grant SELECT (title) on table public.listings to authenticated;
revoke all on table public.listings_v from anon, authenticated, service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.listings_v to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.listings_v to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.listings_v to service_role;
revoke all on table public.onboarding_checklists from anon, authenticated, service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.onboarding_checklists to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.onboarding_checklists to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.onboarding_checklists to service_role;
revoke all on function public.operator_read_replies(listing uuid, ticket text) from public, anon, authenticated, service_role;
grant execute on function public.operator_read_replies(listing uuid, ticket text) to authenticated;
grant execute on function public.operator_read_replies(listing uuid, ticket text) to service_role;
revoke all on table public.operator_reads from anon, authenticated, service_role;
grant REFERENCES, SELECT, TRIGGER on table public.operator_reads to anon;
grant REFERENCES, SELECT, TRIGGER on table public.operator_reads to authenticated;
grant REFERENCES, SELECT, TRIGGER on table public.operator_reads to service_role;
revoke all on table public.support_cases from anon, authenticated, service_role;
grant INSERT, SELECT, UPDATE on table public.support_cases to service_role;
revoke all on table public.payment_disputes from anon, authenticated, service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.payment_disputes to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.payment_disputes to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.payment_disputes to service_role;
revoke all on table public.permitted_axes from anon, authenticated, service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.permitted_axes to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.permitted_axes to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.permitted_axes to service_role;
revoke all on table public.resource_links from anon, authenticated, service_role;
grant SELECT (created_at) on table public.resource_links to anon;
grant SELECT (created_at) on table public.resource_links to authenticated;
grant SELECT (created_at) on table public.resource_links to service_role;
grant SELECT (faith_content) on table public.resource_links to anon;
grant SELECT (faith_content) on table public.resource_links to authenticated;
grant SELECT (faith_content) on table public.resource_links to service_role;
grant SELECT (id) on table public.resource_links to anon;
grant SELECT (id) on table public.resource_links to authenticated;
grant SELECT (id) on table public.resource_links to service_role;
grant SELECT (retrieved_on) on table public.resource_links to anon;
grant SELECT (retrieved_on) on table public.resource_links to authenticated;
grant SELECT (retrieved_on) on table public.resource_links to service_role;
grant SELECT (reviewed_at) on table public.resource_links to anon;
grant SELECT (reviewed_at) on table public.resource_links to authenticated;
grant SELECT (reviewed_at) on table public.resource_links to service_role;
grant SELECT (source_url) on table public.resource_links to anon;
grant SELECT (source_url) on table public.resource_links to authenticated;
grant SELECT (source_url) on table public.resource_links to service_role;
grant SELECT (subject) on table public.resource_links to anon;
grant SELECT (subject) on table public.resource_links to authenticated;
grant SELECT (subject) on table public.resource_links to service_role;
grant SELECT (title) on table public.resource_links to anon;
grant SELECT (title) on table public.resource_links to authenticated;
grant SELECT (title) on table public.resource_links to service_role;
grant SELECT (url) on table public.resource_links to anon;
grant SELECT (url) on table public.resource_links to authenticated;
grant SELECT (url) on table public.resource_links to service_role;
revoke all on function public.review_candidate(candidate uuid, approve boolean) from public, anon, authenticated, service_role;
grant execute on function public.review_candidate(candidate uuid, approve boolean) to authenticated;
grant execute on function public.review_candidate(candidate uuid, approve boolean) to service_role;
revoke all on function public.seat_cap_hit(acct uuid, except_seat uuid) from public, anon, authenticated, service_role;
grant execute on function public.seat_cap_hit(acct uuid, except_seat uuid) to anon;
grant execute on function public.seat_cap_hit(acct uuid, except_seat uuid) to authenticated;
grant execute on function public.seat_cap_hit(acct uuid, except_seat uuid) to public;
grant execute on function public.seat_cap_hit(acct uuid, except_seat uuid) to service_role;
revoke all on table public.seats from anon, authenticated, service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.seats to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.seats to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.seats to service_role;
revoke all on table public.user_roles from anon, authenticated, service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.user_roles to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.user_roles to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.user_roles to service_role;
revoke all on table public.verification_attestations from anon, authenticated, service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.verification_attestations to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.verification_attestations to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.verification_attestations to service_role;
