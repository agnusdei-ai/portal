-- Baseline schema for the portal: the three zones (public, portal, household),
-- the consent schema, and the row-level security that enforces them. One file
-- replaces the earlier 0001-0018 chain, which never reached a live database.
-- Rationale lives in docs/portal-launch-blueprint.md and its amendments.

--
--

--
-- Name: consent; Type: SCHEMA; Schema: -; Owner: -
--

-- Functions reference tables created later in this file.
set check_function_bodies = false;

create extension if not exists "pgcrypto";

CREATE SCHEMA consent;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: -
--

--
-- Name: bede_support; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.bede_support AS ENUM (
    'native',
    'assisted',
    'unsupported'
);

--
-- Name: billing_unit; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.billing_unit AS ENUM (
    'household',
    'family',
    'learner',
    'campus'
);

--
-- Name: candidate_state; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.candidate_state AS ENUM (
    'staged',
    'approved',
    'rejected'
);

--
-- Name: catalog_kind; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.catalog_kind AS ENUM (
    'curriculum',
    'resource'
);

--
-- Name: consent_method; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.consent_method AS ENUM (
    'payment_card',
    'fallback_pending'
);

--
-- Name: consent_state; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.consent_state AS ENUM (
    'notice_acknowledged',
    'granted',
    'refused',
    'withdrawn',
    'disputed'
);

--
-- Name: entitlement_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.entitlement_status AS ENUM (
    'active',
    'suspended',
    'ended'
);

--
-- Name: listing_category; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.listing_category AS ENUM (
    'materials',
    'coop_opening',
    'class_offering',
    'announcement'
);

--
-- Name: listing_state; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.listing_state AS ENUM (
    'active',
    'expired',
    'withdrawn',
    'removed'
);

--
-- Name: participant_class; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.participant_class AS ENUM (
    'parent',
    'teacher',
    'guide',
    'coop'
);

--
-- Name: plan_kind; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.plan_kind AS ENUM (
    'family',
    'coop',
    'school_eval',
    'per_learner',
    'campus'
);

--
-- Name: portal_role; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.portal_role AS ENUM (
    'account_owner',
    'coop_director',
    'moderator',
    'catalog_reviewer'
);

--
-- Name: seat_state; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.seat_state AS ENUM (
    'active',
    'revoked'
);

--
-- Name: seat_code(); Type: FUNCTION; Schema: consent; Owner: -
--

CREATE FUNCTION consent.seat_code() RETURNS text
    LANGUAGE sql
    AS $$
  select string_agg(substr('23456789abcdefghjkmnpqrstuvwxyz', 1 + floor(random() * 31)::int, 1), '')
    from generate_series(1, 5)
$$;

--
-- Name: agreement_names_no_coop(); Type: FUNCTION; Schema: public; Owner: -
--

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

--
-- Name: current_account_id(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.current_account_id() RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select id from public.accounts where owner_user_id = auth.uid();
$$;

--
-- Name: directs_coop(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.directs_coop(target_coop uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid()
      and role = 'coop_director'
      and coop_listing_id = target_coop
  );
$$;

--
-- Name: keep_removed(); Type: FUNCTION; Schema: public; Owner: -
--

-- An author can update their own listing, so without this they could undo a removal or
-- fake one with no log row. Client roles never move a listing into or out of 'removed'; only
-- moderate_listing (a definer function, so not running as a client role) does.
CREATE FUNCTION public.keep_removed() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  if (old.state = 'removed') <> (new.state = 'removed')
     and current_user in ('anon', 'authenticated', 'service_role') then
    raise exception 'only moderate_listing changes a listing to or from removed';
  end if;
  return new;
end
$$;

--
-- Name: enforce_listing_class(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.enforce_listing_class() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if not public.holds_class(new.posted_by_account, new.posted_as) then
    raise exception 'this account does not hold the participant class %', new.posted_as;
  end if;

  if new.posted_as in ('teacher', 'guide') and not exists (
    select 1 from public.coop_affiliations
    where account_id = new.posted_by_account
      and class = new.posted_as
      and revoked_at is null
  ) then
    raise exception
      'a teacher or guide is reachable only through a co-operative that vouches for them';
  end if;

  if not exists (
    select 1 from public.communication_waivers
    where account_id = new.posted_by_account and withdrawn_at is null
  ) then
    raise exception 'the communication waiver has not been accepted';
  end if;

  return new;
end;
$$;

--
-- Name: enforce_reply_axis(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.enforce_reply_axis() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  listing_class participant_class;
  ok boolean;
begin
  select posted_as into listing_class from public.listings where id = new.listing_id;

  if listing_class is null then
    raise exception 'listing % does not exist', new.listing_id;
  end if;

  -- The replier must hold some class that pairs with the listing's class.
  select exists (
    select 1
    from public.account_participants ap
    join public.permitted_axes ax
      on ax.a = listing_class and ax.b = ap.class
    where ap.account_id = new.from_account
  ) into ok;

  if not ok then
    raise exception
      'no permitted communication axis between this listing and the replying account';
  end if;

  -- An unwithdrawn waiver is required to communicate at all.
  if not exists (
    select 1 from public.communication_waivers
    where account_id = new.from_account and withdrawn_at is null
  ) then
    raise exception 'the communication waiver has not been accepted';
  end if;

  return new;
end;
$$;

--
-- Name: enforce_seat_cap(); Type: FUNCTION; Schema: public; Owner: -
--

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

--
-- Name: entitlement_defaults(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.entitlement_defaults() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.allow_faith_content := coalesce(new.allow_faith_content, new.plan_kind in ('family', 'coop'));
  return new;
end
$$;

--
-- Name: entitlement_terms_fixed(); Type: FUNCTION; Schema: public; Owner: -
--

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

--
-- Name: expire_replies(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.expire_replies() RETURNS integer
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  with gone as (
    delete from public.listing_replies where created_at < now() - interval '12 months' returning 1
  )
  select count(*)::integer from gone
$$;

--
-- Name: faith_content_allowed(); Type: FUNCTION; Schema: public; Owner: -
--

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

--
-- Name: has_role(public.portal_role); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.has_role(target public.portal_role) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid() and role = target
  );
$$;

--
-- Name: moderator_aal2(); Type: FUNCTION; Schema: public; Owner: -
--

-- The one definition of who may moderate: a current, unscoped moderator role (read live,
-- so a revoked moderator loses access at once) in a session that passed the second factor.
CREATE FUNCTION public.moderator_aal2() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
     and exists (
       select 1 from public.user_roles
        where user_id = auth.uid() and role = 'moderator' and coop_listing_id is null);
$$;

--
-- Name: holds_class(uuid, public.participant_class); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.holds_class(target_account uuid, target_class public.participant_class) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from public.account_participants
    where account_id = target_account and class = target_class
  );
$$;

--
-- Name: is_my_listing(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_my_listing(target uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from public.listings
    where id = target and posted_by_account = current_account_id()
  );
$$;

--
-- Name: is_my_reply(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_my_reply(target uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from public.listing_replies
    where id = target and from_account = current_account_id()
  );
$$;

--
-- Name: moderate_listing(uuid, public.listing_state); Type: FUNCTION; Schema: public; Owner: -
--

-- The only way a moderator changes a listing. The actor is the authenticated identity,
-- never a parameter, and the change is logged in the same transaction.
CREATE FUNCTION public.moderate_listing(listing uuid, new_state public.listing_state) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if not moderator_aal2() then
    raise exception 'moderation needs a moderator in a multi-factor session';
  end if;
  if new_state not in ('removed', 'active') then
    raise exception 'a moderator removes or restores a listing';
  end if;
  update public.listings set state = new_state
   where id = listing
     and ((new_state = 'removed' and state <> 'removed') or (new_state = 'active' and state = 'removed'));
  if not found then
    raise exception 'nothing to change on that listing';
  end if;
  insert into public.moderation_actions (moderator_user_id, listing_id, action)
  values (auth.uid(), listing, case new_state when 'removed' then 'remove' else 'restore' end);
end
$$;

--
-- Name: resolve_report(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.resolve_report(report uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  target uuid;
begin
  if not moderator_aal2() then
    raise exception 'moderation needs a moderator in a multi-factor session';
  end if;
  update public.listing_reports set resolved_at = now()
   where id = report and resolved_at is null
  returning listing_id into target;
  if target is null then
    raise exception 'no open report with that id';
  end if;
  insert into public.moderation_actions (moderator_user_id, listing_id, report_id, action)
  values (auth.uid(), target, report, 'resolve_report');
end
$$;

--
-- Name: operator_read_replies(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.operator_read_replies(listing uuid, ticket text DEFAULT NULL::text) RETURNS TABLE(id uuid, body text, created_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  why text;
begin
  if not moderator_aal2() then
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

--
-- Name: review_candidate(uuid, boolean); Type: FUNCTION; Schema: public; Owner: -
--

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

--
-- Name: seat_cap_hit(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.seat_cap_hit(acct uuid, except_seat uuid DEFAULT NULL::uuid) RETURNS integer
    LANGUAGE sql STABLE
    AS $$
  select e.seat_cap from public.entitlements e
   where e.account_id = acct and e.status = 'active' and e.seat_cap is not null
     and (select count(*) from public.seats
           where account_id = acct and state = 'active' and id is distinct from except_seat) >= e.seat_cap
$$;

--
-- Name: consent_records; Type: TABLE; Schema: consent; Owner: -
--

CREATE TABLE consent.consent_records (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    owner_user_id uuid NOT NULL,
    account_id uuid,
    notice_version text NOT NULL,
    notice_acknowledged_at timestamp with time zone NOT NULL,
    consent_completed_at timestamp with time zone,
    processor_reference text,
    method public.consent_method DEFAULT 'payment_card'::public.consent_method NOT NULL,
    state public.consent_state DEFAULT 'notice_acknowledged'::public.consent_state NOT NULL,
    refusal_reason text,
    seat_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    seat_label text NOT NULL,
    CONSTRAINT consent_follows_notice CHECK (((consent_completed_at IS NULL) OR (consent_completed_at >= notice_acknowledged_at))),
    CONSTRAINT granted_is_evidenced CHECK (((state <> 'granted'::public.consent_state) OR ((processor_reference IS NOT NULL) AND (consent_completed_at IS NOT NULL) AND (account_id IS NOT NULL) AND (seat_id IS NOT NULL)))),
    CONSTRAINT seat_label_format CHECK ((seat_label ~ '^[a-z]{2,24}\.[2-9a-hjkmnp-z]{4,6}$'::text))
);

--
-- Name: notice_versions; Type: TABLE; Schema: consent; Owner: -
--

CREATE TABLE consent.notice_versions (
    version text NOT NULL,
    sha256 bytea NOT NULL,
    published_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: abuse_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.abuse_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    account_id uuid,
    kind text NOT NULL,
    action text NOT NULL,
    detail jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT abuse_events_action_check CHECK ((action = ANY (ARRAY['blocked'::text, 'session_terminated'::text]))),
    CONSTRAINT abuse_events_kind_check CHECK ((kind = ANY (ARRAY['crypto_solicitation'::text, 'rate_limit'::text, 'automated_traffic'::text])))
);

--
-- Name: account_participants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.account_participants (
    account_id uuid NOT NULL,
    class public.participant_class NOT NULL,
    granted_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.accounts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    owner_user_id uuid NOT NULL,
    state_code text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT accounts_state_code_check CHECK ((char_length(state_code) = 2))
);

--
-- Name: bookmarks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bookmarks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    account_id uuid NOT NULL,
    url text NOT NULL,
    title text NOT NULL,
    source_label text,
    subject text DEFAULT 'general'::text NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT bookmarks_url_check CHECK ((url ~ '^https://'::text))
);

--
-- Name: catalog_candidates; Type: TABLE; Schema: public; Owner: -
--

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

--
-- Name: communication_waivers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.communication_waivers (
    account_id uuid NOT NULL,
    version text NOT NULL,
    sha256 bytea NOT NULL,
    accepted_at timestamp with time zone DEFAULT now() NOT NULL,
    withdrawn_at timestamp with time zone
);

--
-- Name: coop_affiliations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.coop_affiliations (
    coop_listing_id uuid NOT NULL,
    account_id uuid NOT NULL,
    class public.participant_class NOT NULL,
    vouched_at timestamp with time zone DEFAULT now() NOT NULL,
    revoked_at timestamp with time zone,
    CONSTRAINT coop_affiliations_class_check CHECK ((class = ANY (ARRAY['teacher'::public.participant_class, 'guide'::public.participant_class])))
);

--
-- Name: coop_listings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.coop_listings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    slug text NOT NULL,
    name text NOT NULL,
    state_code text,
    region text,
    description text,
    meeting_day text,
    enquiry_ref text NOT NULL,
    is_listed boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    meeting_area_lat double precision,
    meeting_area_lng double precision,
    meeting_area_radius_mi integer,
    CONSTRAINT coop_listings_meeting_area_radius_mi_check CHECK (((meeting_area_radius_mi >= 1) AND (meeting_area_radius_mi <= 50))),
    CONSTRAINT coop_listings_state_code_check CHECK ((char_length(state_code) = 2)),
    CONSTRAINT coop_meeting_area_paired CHECK (((meeting_area_lat IS NULL) = (meeting_area_lng IS NULL)))
);

--
-- Name: curricula; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.curricula (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    slug text NOT NULL,
    title text NOT NULL,
    publisher text NOT NULL,
    subject text NOT NULL,
    grade_min text,
    grade_max text,
    philosophy text,
    bede_support public.bede_support,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    url text,
    faith_content boolean DEFAULT false NOT NULL,
    source_url text,
    retrieved_on date,
    reviewed_by uuid,
    reviewed_at timestamp with time zone
);

--
-- Name: entitlements; Type: TABLE; Schema: public; Owner: -
--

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

--
-- Name: listing_replies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.listing_replies (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    listing_id uuid NOT NULL,
    from_account uuid NOT NULL,
    body text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT listing_replies_body_check CHECK (((char_length(body) >= 1) AND (char_length(body) <= 2000)))
);

--
-- Name: listing_replies_v; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.listing_replies_v WITH (security_invoker='true') AS
 SELECT id,
    listing_id,
    body,
    created_at,
    public.is_my_reply(id) AS mine
   FROM public.listing_replies;

--
-- Name: moderation_actions; Type: TABLE; Schema: public; Owner: -
--

-- listing_id and report_id are plain ids on purpose: the trail must survive deleting either.
CREATE TABLE public.moderation_actions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    moderator_user_id uuid NOT NULL,
    listing_id uuid NOT NULL,
    report_id uuid,
    action text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT moderation_actions_action_check CHECK ((action = ANY (ARRAY['remove'::text, 'restore'::text, 'resolve_report'::text]))),
    CONSTRAINT moderation_actions_check CHECK (((action = 'resolve_report') = (report_id IS NOT NULL)))
);

--
-- Name: listing_reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.listing_reports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    listing_id uuid NOT NULL,
    reported_by uuid,
    reason text NOT NULL,
    resolved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT listing_reports_reason_check CHECK (((char_length(reason) >= 3) AND (char_length(reason) <= 500)))
);

--
-- Name: listings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.listings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    category public.listing_category NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    state_code text NOT NULL,
    region text NOT NULL,
    posted_by_account uuid NOT NULL,
    state public.listing_state DEFAULT 'active'::public.listing_state NOT NULL,
    expires_at timestamp with time zone DEFAULT (now() + '30 days'::interval) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    posted_as public.participant_class NOT NULL,
    CONSTRAINT listings_body_check CHECK (((char_length(body) >= 10) AND (char_length(body) <= 4000))),
    CONSTRAINT listings_state_code_check CHECK ((char_length(state_code) = 2)),
    CONSTRAINT listings_title_check CHECK (((char_length(title) >= 3) AND (char_length(title) <= 120)))
);

--
-- Name: listings_v; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.listings_v WITH (security_invoker='true') AS
 SELECT id,
    category,
    title,
    body,
    state_code,
    region,
    posted_as,
    state,
    expires_at,
    created_at,
    public.is_my_listing(id) AS mine
   FROM public.listings;

--
-- Name: onboarding_checklists; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.onboarding_checklists (
    account_id uuid NOT NULL,
    persona text DEFAULT 'parent'::text NOT NULL,
    marked_steps text[] DEFAULT '{}'::text[] NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT onboarding_checklists_persona_check CHECK ((persona = ANY (ARRAY['parent'::text, 'educator'::text, 'guide'::text])))
);

--
-- Name: operator_reads; Type: TABLE; Schema: public; Owner: -
--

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

--
-- Name: support_cases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.support_cases (
    ref text NOT NULL,
    listing_id uuid NOT NULL,
    opened_at timestamp with time zone DEFAULT now() NOT NULL,
    closed_at timestamp with time zone,
    CONSTRAINT support_cases_ref_check CHECK ((ref ~ '^[A-Za-z0-9-]{3,40}$'::text))
);

--
-- Name: payment_disputes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payment_disputes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    seat_id uuid,
    processor_reference text NOT NULL,
    kind text NOT NULL,
    opened_at timestamp with time zone DEFAULT now() NOT NULL,
    resolved_at timestamp with time zone,
    outcome text,
    CONSTRAINT payment_disputes_kind_check CHECK ((kind = ANY (ARRAY['dispute'::text, 'refund'::text])))
);

--
-- Name: permitted_axes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.permitted_axes (
    a public.participant_class NOT NULL,
    b public.participant_class NOT NULL,
    note text NOT NULL
);

--
-- Name: resource_links; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.resource_links (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    url text NOT NULL,
    subject text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    faith_content boolean DEFAULT false NOT NULL,
    source_url text,
    retrieved_on date,
    reviewed_by uuid,
    reviewed_at timestamp with time zone
);

--
-- Name: seats; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.seats (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    account_id uuid NOT NULL,
    state public.seat_state DEFAULT 'active'::public.seat_state NOT NULL,
    licence_token_sha256 bytea,
    licence_issued_at timestamp with time zone,
    issued_at timestamp with time zone DEFAULT now() NOT NULL,
    revoked_at timestamp with time zone,
    suspended_at timestamp with time zone,
    suspension_reason text
);

--
-- Name: user_roles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_roles (
    user_id uuid NOT NULL,
    role public.portal_role NOT NULL,
    coop_listing_id uuid,
    granted_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: verification_attestations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.verification_attestations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    account_id uuid NOT NULL,
    method text NOT NULL,
    document_type text,
    vendor_evaluation_id text NOT NULL,
    docv_reference_id text,
    state text DEFAULT 'pending'::text NOT NULL,
    reason_codes jsonb DEFAULT '[]'::jsonb NOT NULL,
    verified_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT verification_attestations_method_check CHECK ((method = 'socure_id_plus_docv'::text)),
    CONSTRAINT verification_attestations_state_check CHECK ((state = ANY (ARRAY['pending'::text, 'verified'::text, 'retry_required'::text, 'manual_review'::text, 'declined'::text])))
);

--
-- Name: consent_records consent_records_pkey; Type: CONSTRAINT; Schema: consent; Owner: -
--

ALTER TABLE ONLY consent.consent_records
    ADD CONSTRAINT consent_records_pkey PRIMARY KEY (id);

--
-- Name: notice_versions notice_versions_pkey; Type: CONSTRAINT; Schema: consent; Owner: -
--

ALTER TABLE ONLY consent.notice_versions
    ADD CONSTRAINT notice_versions_pkey PRIMARY KEY (version);

--
-- Name: abuse_events abuse_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.abuse_events
    ADD CONSTRAINT abuse_events_pkey PRIMARY KEY (id);

--
-- Name: account_participants account_participants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_participants
    ADD CONSTRAINT account_participants_pkey PRIMARY KEY (account_id, class);

--
-- Name: accounts accounts_owner_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounts
    ADD CONSTRAINT accounts_owner_user_id_key UNIQUE (owner_user_id);

--
-- Name: accounts accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounts
    ADD CONSTRAINT accounts_pkey PRIMARY KEY (id);

--
-- Name: bookmarks bookmarks_account_id_url_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookmarks
    ADD CONSTRAINT bookmarks_account_id_url_key UNIQUE (account_id, url);

--
-- Name: bookmarks bookmarks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookmarks
    ADD CONSTRAINT bookmarks_pkey PRIMARY KEY (id);

--
-- Name: catalog_candidates catalog_candidates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.catalog_candidates
    ADD CONSTRAINT catalog_candidates_pkey PRIMARY KEY (id);

--
-- Name: communication_waivers communication_waivers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.communication_waivers
    ADD CONSTRAINT communication_waivers_pkey PRIMARY KEY (account_id);

--
-- Name: coop_affiliations coop_affiliations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coop_affiliations
    ADD CONSTRAINT coop_affiliations_pkey PRIMARY KEY (coop_listing_id, account_id, class);

--
-- Name: coop_listings coop_listings_enquiry_ref_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coop_listings
    ADD CONSTRAINT coop_listings_enquiry_ref_key UNIQUE (enquiry_ref);

--
-- Name: coop_listings coop_listings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coop_listings
    ADD CONSTRAINT coop_listings_pkey PRIMARY KEY (id);

--
-- Name: coop_listings coop_listings_slug_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coop_listings
    ADD CONSTRAINT coop_listings_slug_key UNIQUE (slug);

--
-- Name: curricula curricula_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.curricula
    ADD CONSTRAINT curricula_pkey PRIMARY KEY (id);

--
-- Name: curricula curricula_reviewed; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.curricula
    ADD CONSTRAINT curricula_reviewed CHECK (((url IS NOT NULL) AND (source_url IS NOT NULL) AND (reviewed_by IS NOT NULL) AND (reviewed_at IS NOT NULL))) NOT VALID;

--
-- Name: curricula curricula_slug_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.curricula
    ADD CONSTRAINT curricula_slug_key UNIQUE (slug);

--
-- Name: entitlements entitlements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.entitlements
    ADD CONSTRAINT entitlements_pkey PRIMARY KEY (id);

--
-- Name: listing_replies listing_replies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.listing_replies
    ADD CONSTRAINT listing_replies_pkey PRIMARY KEY (id);

--
-- Name: listing_reports listing_reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.listing_reports
    ADD CONSTRAINT listing_reports_pkey PRIMARY KEY (id);

--
-- Name: listings listings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.listings
    ADD CONSTRAINT listings_pkey PRIMARY KEY (id);

--
-- Name: onboarding_checklists onboarding_checklists_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.onboarding_checklists
    ADD CONSTRAINT onboarding_checklists_pkey PRIMARY KEY (account_id);

--
-- Name: moderation_actions moderation_actions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.moderation_actions
    ADD CONSTRAINT moderation_actions_pkey PRIMARY KEY (id);

--
-- Name: operator_reads operator_reads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.operator_reads
    ADD CONSTRAINT operator_reads_pkey PRIMARY KEY (id);

--
-- Name: support_cases support_cases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.support_cases
    ADD CONSTRAINT support_cases_pkey PRIMARY KEY (ref);

--
-- Name: support_cases support_cases_listing_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.support_cases
    ADD CONSTRAINT support_cases_listing_id_fkey FOREIGN KEY (listing_id) REFERENCES public.listings(id) ON DELETE CASCADE;

--
-- Name: payment_disputes payment_disputes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_disputes
    ADD CONSTRAINT payment_disputes_pkey PRIMARY KEY (id);

--
-- Name: payment_disputes payment_disputes_processor_reference_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_disputes
    ADD CONSTRAINT payment_disputes_processor_reference_key UNIQUE (processor_reference);

--
-- Name: permitted_axes permitted_axes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.permitted_axes
    ADD CONSTRAINT permitted_axes_pkey PRIMARY KEY (a, b);

--
-- Name: resource_links resource_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.resource_links
    ADD CONSTRAINT resource_links_pkey PRIMARY KEY (id);

--
-- Name: resource_links resource_links_reviewed; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.resource_links
    ADD CONSTRAINT resource_links_reviewed CHECK (((source_url IS NOT NULL) AND (reviewed_by IS NOT NULL) AND (reviewed_at IS NOT NULL))) NOT VALID;

--
-- Name: resource_links resource_links_url_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.resource_links
    ADD CONSTRAINT resource_links_url_key UNIQUE (url);

--
-- Name: seats seats_licence_token_sha256_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seats
    ADD CONSTRAINT seats_licence_token_sha256_key UNIQUE (licence_token_sha256);

--
-- Name: seats seats_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seats
    ADD CONSTRAINT seats_pkey PRIMARY KEY (id);

--
-- Name: verification_attestations verification_attestations_account_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.verification_attestations
    ADD CONSTRAINT verification_attestations_account_id_key UNIQUE (account_id);

--
-- Name: verification_attestations verification_attestations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.verification_attestations
    ADD CONSTRAINT verification_attestations_pkey PRIMARY KEY (id);

--
-- Name: verification_attestations verification_attestations_vendor_evaluation_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.verification_attestations
    ADD CONSTRAINT verification_attestations_vendor_evaluation_id_key UNIQUE (vendor_evaluation_id);

--
-- Name: consent_records_account_idx; Type: INDEX; Schema: consent; Owner: -
--

CREATE INDEX consent_records_account_idx ON consent.consent_records USING btree (account_id);

--
-- Name: consent_records_processor_ref_idx; Type: INDEX; Schema: consent; Owner: -
--

CREATE UNIQUE INDEX consent_records_processor_ref_idx ON consent.consent_records USING btree (processor_reference) WHERE (processor_reference IS NOT NULL);

--
-- Name: consent_records_seat_code_idx; Type: INDEX; Schema: consent; Owner: -
--

CREATE UNIQUE INDEX consent_records_seat_code_idx ON consent.consent_records USING btree (owner_user_id, split_part(seat_label, '.'::text, 2));

--
-- Name: abuse_events_recent_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX abuse_events_recent_idx ON public.abuse_events USING btree (created_at DESC);

--
-- Name: bookmarks_account_subject_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX bookmarks_account_subject_idx ON public.bookmarks USING btree (account_id, subject, created_at DESC);

--
-- Name: catalog_candidates_url_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX catalog_candidates_url_idx ON public.catalog_candidates USING btree (url) WHERE (state <> 'rejected'::public.candidate_state);

--
-- Name: coop_affiliations_account_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX coop_affiliations_account_idx ON public.coop_affiliations USING btree (account_id);

--
-- Name: curricula_subject_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX curricula_subject_idx ON public.curricula USING btree (subject);

--
-- Name: entitlements_one_active_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX entitlements_one_active_idx ON public.entitlements USING btree (account_id) WHERE (status = 'active'::public.entitlement_status);

--
-- Name: listing_replies_from_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX listing_replies_from_idx ON public.listing_replies USING btree (from_account);

--
-- Name: listing_replies_listing_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX listing_replies_listing_idx ON public.listing_replies USING btree (listing_id, created_at);

--
-- Name: listing_reports_open_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX listing_reports_open_idx ON public.listing_reports USING btree (created_at DESC) WHERE (resolved_at IS NULL);

--
-- Name: listings_author_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX listings_author_idx ON public.listings USING btree (posted_by_account);

--
-- Name: listings_browse_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX listings_browse_idx ON public.listings USING btree (state_code, category, created_at DESC) WHERE (state = 'active'::public.listing_state);

--
-- Name: seats_account_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX seats_account_idx ON public.seats USING btree (account_id);

--
-- Name: user_roles_unique_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX user_roles_unique_idx ON public.user_roles USING btree (user_id, role, coop_listing_id) NULLS NOT DISTINCT;

--
-- Name: entitlements agreement_names_no_coop; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER agreement_names_no_coop BEFORE INSERT ON public.entitlements FOR EACH ROW EXECUTE FUNCTION public.agreement_names_no_coop();

--
-- Name: seats enforce_seat_cap; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER enforce_seat_cap BEFORE INSERT OR UPDATE OF state ON public.seats FOR EACH ROW EXECUTE FUNCTION public.enforce_seat_cap();

--
-- Name: entitlements entitlement_defaults; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER entitlement_defaults BEFORE INSERT ON public.entitlements FOR EACH ROW EXECUTE FUNCTION public.entitlement_defaults();

--
-- Name: entitlements entitlement_terms_fixed; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER entitlement_terms_fixed BEFORE UPDATE ON public.entitlements FOR EACH ROW EXECUTE FUNCTION public.entitlement_terms_fixed();

--
-- Name: listing_replies listing_replies_axis; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER listing_replies_axis BEFORE INSERT ON public.listing_replies FOR EACH ROW EXECUTE FUNCTION public.enforce_reply_axis();

--
-- Name: listings listings_class; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER listings_class BEFORE INSERT ON public.listings FOR EACH ROW EXECUTE FUNCTION public.enforce_listing_class();

--
-- Name: listings listings_keep_removed; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER listings_keep_removed BEFORE UPDATE OF state ON public.listings FOR EACH ROW EXECUTE FUNCTION public.keep_removed();

--
-- Name: consent_records consent_records_account_id_fkey; Type: FK CONSTRAINT; Schema: consent; Owner: -
--

ALTER TABLE ONLY consent.consent_records
    ADD CONSTRAINT consent_records_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id) ON DELETE RESTRICT;

--
-- Name: consent_records consent_records_notice_version_fkey; Type: FK CONSTRAINT; Schema: consent; Owner: -
--

ALTER TABLE ONLY consent.consent_records
    ADD CONSTRAINT consent_records_notice_version_fkey FOREIGN KEY (notice_version) REFERENCES consent.notice_versions(version);

--
-- Name: consent_records consent_records_owner_user_id_fkey; Type: FK CONSTRAINT; Schema: consent; Owner: -
--

ALTER TABLE ONLY consent.consent_records
    ADD CONSTRAINT consent_records_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES auth.users(id) ON DELETE RESTRICT;

--
-- Name: consent_records consent_records_seat_id_fkey; Type: FK CONSTRAINT; Schema: consent; Owner: -
--

ALTER TABLE ONLY consent.consent_records
    ADD CONSTRAINT consent_records_seat_id_fkey FOREIGN KEY (seat_id) REFERENCES public.seats(id) ON DELETE SET NULL;

--
-- Name: abuse_events abuse_events_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.abuse_events
    ADD CONSTRAINT abuse_events_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id) ON DELETE SET NULL;

--
-- Name: account_participants account_participants_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_participants
    ADD CONSTRAINT account_participants_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id) ON DELETE CASCADE;

--
-- Name: accounts accounts_owner_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounts
    ADD CONSTRAINT accounts_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES auth.users(id) ON DELETE RESTRICT;

--
-- Name: bookmarks bookmarks_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookmarks
    ADD CONSTRAINT bookmarks_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id) ON DELETE CASCADE;

--
-- Name: catalog_candidates catalog_candidates_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.catalog_candidates
    ADD CONSTRAINT catalog_candidates_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES auth.users(id);

--
-- Name: communication_waivers communication_waivers_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.communication_waivers
    ADD CONSTRAINT communication_waivers_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id) ON DELETE CASCADE;

--
-- Name: coop_affiliations coop_affiliations_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coop_affiliations
    ADD CONSTRAINT coop_affiliations_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id) ON DELETE CASCADE;

--
-- Name: coop_affiliations coop_affiliations_coop_listing_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coop_affiliations
    ADD CONSTRAINT coop_affiliations_coop_listing_id_fkey FOREIGN KEY (coop_listing_id) REFERENCES public.coop_listings(id) ON DELETE CASCADE;

--
-- Name: curricula curricula_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.curricula
    ADD CONSTRAINT curricula_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES auth.users(id);

--
-- Name: entitlements entitlements_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.entitlements
    ADD CONSTRAINT entitlements_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id) ON DELETE RESTRICT;

--
-- Name: listing_replies listing_replies_from_account_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.listing_replies
    ADD CONSTRAINT listing_replies_from_account_fkey FOREIGN KEY (from_account) REFERENCES public.accounts(id) ON DELETE CASCADE;

--
-- Name: listing_replies listing_replies_listing_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.listing_replies
    ADD CONSTRAINT listing_replies_listing_id_fkey FOREIGN KEY (listing_id) REFERENCES public.listings(id) ON DELETE CASCADE;

--
-- Name: listing_reports listing_reports_listing_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.listing_reports
    ADD CONSTRAINT listing_reports_listing_id_fkey FOREIGN KEY (listing_id) REFERENCES public.listings(id) ON DELETE CASCADE;

--
-- Name: listing_reports listing_reports_reported_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.listing_reports
    ADD CONSTRAINT listing_reports_reported_by_fkey FOREIGN KEY (reported_by) REFERENCES public.accounts(id) ON DELETE SET NULL;

--
-- Name: listings listings_posted_by_account_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.listings
    ADD CONSTRAINT listings_posted_by_account_fkey FOREIGN KEY (posted_by_account) REFERENCES public.accounts(id) ON DELETE CASCADE;

--
-- Name: onboarding_checklists onboarding_checklists_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.onboarding_checklists
    ADD CONSTRAINT onboarding_checklists_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id) ON DELETE CASCADE;

--
-- Name: moderation_actions moderation_actions_moderator_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.moderation_actions
    ADD CONSTRAINT moderation_actions_moderator_user_id_fkey FOREIGN KEY (moderator_user_id) REFERENCES auth.users(id);

--
-- Name: operator_reads operator_reads_listing_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.operator_reads
    ADD CONSTRAINT operator_reads_listing_id_fkey FOREIGN KEY (listing_id) REFERENCES public.listings(id) ON DELETE CASCADE;

--
-- Name: operator_reads operator_reads_operator_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.operator_reads
    ADD CONSTRAINT operator_reads_operator_user_id_fkey FOREIGN KEY (operator_user_id) REFERENCES auth.users(id);

--
-- Name: payment_disputes payment_disputes_seat_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_disputes
    ADD CONSTRAINT payment_disputes_seat_id_fkey FOREIGN KEY (seat_id) REFERENCES public.seats(id) ON DELETE SET NULL;

--
-- Name: resource_links resource_links_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.resource_links
    ADD CONSTRAINT resource_links_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES auth.users(id);

--
-- Name: seats seats_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seats
    ADD CONSTRAINT seats_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id) ON DELETE CASCADE;

--
-- Name: user_roles user_roles_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

--
-- Name: verification_attestations verification_attestations_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.verification_attestations
    ADD CONSTRAINT verification_attestations_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id) ON DELETE CASCADE;

--
-- Name: consent_records; Type: ROW SECURITY; Schema: consent; Owner: -
--

ALTER TABLE consent.consent_records ENABLE ROW LEVEL SECURITY;

--
-- Name: notice_versions; Type: ROW SECURITY; Schema: consent; Owner: -
--

ALTER TABLE consent.notice_versions ENABLE ROW LEVEL SECURITY;

--
-- Name: abuse_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.abuse_events ENABLE ROW LEVEL SECURITY;

--
-- Name: moderation_actions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.moderation_actions ENABLE ROW LEVEL SECURITY;

--
-- Name: communication_waivers accept own waiver; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "accept own waiver" ON public.communication_waivers FOR INSERT WITH CHECK ((account_id = public.current_account_id()));

--
-- Name: listings account holders post; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "account holders post" ON public.listings FOR INSERT WITH CHECK ((posted_by_account = public.current_account_id()));

--
-- Name: listing_replies account holders reply; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "account holders reply" ON public.listing_replies FOR INSERT WITH CHECK ((from_account = public.current_account_id()));

--
-- Name: onboarding_checklists account manages own checklist; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "account manages own checklist" ON public.onboarding_checklists USING ((account_id IN ( SELECT accounts.id
   FROM public.accounts
  WHERE (accounts.owner_user_id = auth.uid())))) WITH CHECK ((account_id IN ( SELECT accounts.id
   FROM public.accounts
  WHERE (accounts.owner_user_id = auth.uid()))));

--
-- Name: verification_attestations account reads own attestation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "account reads own attestation" ON public.verification_attestations FOR SELECT USING ((account_id = public.current_account_id()));

--
-- Name: account_participants; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.account_participants ENABLE ROW LEVEL SECURITY;

--
-- Name: accounts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;

--
-- Name: listings active listings are public; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "active listings are public" ON public.listings FOR SELECT USING (((state = 'active'::public.listing_state) AND (expires_at > now())));

--
-- Name: listings authors manage their listings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "authors manage their listings" ON public.listings FOR UPDATE USING ((posted_by_account = public.current_account_id())) WITH CHECK ((posted_by_account = public.current_account_id()));

--
-- Name: listings authors see their own listings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "authors see their own listings" ON public.listings FOR SELECT USING ((posted_by_account = public.current_account_id()));

--
-- Name: permitted_axes axes are public; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "axes are public" ON public.permitted_axes FOR SELECT USING (true);

--
-- Name: bookmarks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.bookmarks ENABLE ROW LEVEL SECURITY;

--
-- Name: catalog_candidates; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.catalog_candidates ENABLE ROW LEVEL SECURITY;

--
-- Name: communication_waivers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.communication_waivers ENABLE ROW LEVEL SECURITY;

--
-- Name: coop_affiliations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.coop_affiliations ENABLE ROW LEVEL SECURITY;

--
-- Name: coop_listings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.coop_listings ENABLE ROW LEVEL SECURITY;

--
-- Name: curricula; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.curricula ENABLE ROW LEVEL SECURITY;

--
-- Name: coop_listings directors edit their co-op; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "directors edit their co-op" ON public.coop_listings FOR UPDATE USING (public.directs_coop(id)) WITH CHECK (public.directs_coop(id));

--
-- Name: coop_affiliations directors vouch; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "directors vouch" ON public.coop_affiliations USING (public.directs_coop(coop_listing_id)) WITH CHECK (public.directs_coop(coop_listing_id));

--
-- Name: entitlements; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.entitlements ENABLE ROW LEVEL SECURITY;

--
-- Name: coop_listings listed co-ops are public; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "listed co-ops are public" ON public.coop_listings FOR SELECT USING (is_listed);

--
-- Name: listing_replies; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.listing_replies ENABLE ROW LEVEL SECURITY;

--
-- Name: listing_reports; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.listing_reports ENABLE ROW LEVEL SECURITY;

--
-- Name: listings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.listings ENABLE ROW LEVEL SECURITY;

--
-- Name: abuse_events moderators read abuse events; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "moderators read abuse events" ON public.abuse_events FOR SELECT USING (public.moderator_aal2());

--
-- Name: payment_disputes moderators read disputes; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "moderators read disputes" ON public.payment_disputes FOR SELECT USING (public.moderator_aal2());

--
-- Name: moderation_actions moderators read the action log; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "moderators read the action log" ON public.moderation_actions FOR SELECT USING (public.moderator_aal2());

--
-- Name: listing_reports moderators read reports; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "moderators read reports" ON public.listing_reports FOR SELECT USING (public.moderator_aal2());

--
-- Name: operator_reads moderators read the audit log; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "moderators read the audit log" ON public.operator_reads FOR SELECT USING (public.moderator_aal2());

--
-- Name: listings moderators see all listings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "moderators see all listings" ON public.listings FOR SELECT USING (public.moderator_aal2());

--
-- Name: onboarding_checklists; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.onboarding_checklists ENABLE ROW LEVEL SECURITY;

--
-- Name: operator_reads; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.operator_reads ENABLE ROW LEVEL SECURITY;

--
-- Name: support_cases; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.support_cases ENABLE ROW LEVEL SECURITY;

--
-- Name: bookmarks own bookmarks only; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "own bookmarks only" ON public.bookmarks USING ((account_id = public.current_account_id())) WITH CHECK ((account_id = public.current_account_id()));

--
-- Name: entitlements owner reads own entitlements; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "owner reads own entitlements" ON public.entitlements FOR SELECT USING ((account_id = public.current_account_id()));

--
-- Name: payment_disputes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.payment_disputes ENABLE ROW LEVEL SECURITY;

--
-- Name: permitted_axes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.permitted_axes ENABLE ROW LEVEL SECURITY;

--
-- Name: accounts read own account; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "read own account" ON public.accounts FOR SELECT USING ((owner_user_id = auth.uid()));

--
-- Name: account_participants read own classes; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "read own classes" ON public.account_participants FOR SELECT USING ((account_id = public.current_account_id()));

--
-- Name: user_roles read own roles; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "read own roles" ON public.user_roles FOR SELECT USING ((user_id = auth.uid()));

--
-- Name: seats read own seats; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "read own seats" ON public.seats FOR SELECT USING ((account_id = public.current_account_id()));

--
-- Name: communication_waivers read own waiver; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "read own waiver" ON public.communication_waivers FOR SELECT USING ((account_id = public.current_account_id()));

--
-- Name: listing_replies reply visible to the two parties; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "reply visible to the two parties" ON public.listing_replies FOR SELECT USING (((from_account = public.current_account_id()) OR public.is_my_listing(listing_id)));

--
-- Name: listing_reports report a listing; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "report a listing" ON public.listing_reports FOR INSERT WITH CHECK ((resolved_at IS NULL AND ((reported_by = public.current_account_id()) OR (reported_by IS NULL))));

--
-- Name: resource_links; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.resource_links ENABLE ROW LEVEL SECURITY;

--
-- Name: curricula reviewed catalog is public; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "reviewed catalog is public" ON public.curricula FOR SELECT USING (((reviewed_at IS NOT NULL) AND ((NOT faith_content) OR public.faith_content_allowed())));

--
-- Name: resource_links reviewed resources are public; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "reviewed resources are public" ON public.resource_links FOR SELECT USING (((reviewed_at IS NOT NULL) AND ((NOT faith_content) OR public.faith_content_allowed())));

--
-- Name: catalog_candidates reviewers read candidates; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "reviewers read candidates" ON public.catalog_candidates FOR SELECT USING (public.has_role('catalog_reviewer'::public.portal_role));

--
-- Name: seats; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.seats ENABLE ROW LEVEL SECURITY;

--
-- Name: user_roles; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

--
-- Name: verification_attestations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.verification_attestations ENABLE ROW LEVEL SECURITY;

--
-- Name: coop_affiliations vouches are public; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "vouches are public" ON public.coop_affiliations FOR SELECT USING ((revoked_at IS NULL));

--
-- Name: communication_waivers withdraw own waiver; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "withdraw own waiver" ON public.communication_waivers FOR UPDATE USING ((account_id = public.current_account_id())) WITH CHECK ((account_id = public.current_account_id()));

--
--

-- The communication axes are rows, inserted in both orders so a lookup never
-- has to normalise the pair.
insert into public.permitted_axes (a, b, note) values
  ('parent', 'parent', 'Households trading materials and information directly.'),
  ('parent', 'teacher', 'A parent and an educator, about instruction.'),
  ('teacher', 'parent', 'A parent and an educator, about instruction.'),
  ('guide', 'coop', 'A guide and a co-operative, about leading classes.'),
  ('coop', 'guide', 'A guide and a co-operative, about leading classes.');

-- Privileges are stated in full, so they do not depend on the platform's
-- default grants: each object is reset, then given exactly what it needs.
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
grant SELECT on table public.abuse_events to authenticated;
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
grant INSERT, SELECT on table public.listing_reports to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.listing_reports to service_role;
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
revoke all on table public.moderation_actions from anon, authenticated, service_role;
grant SELECT on table public.moderation_actions to authenticated;
grant SELECT on table public.moderation_actions to service_role;
revoke all on function public.moderator_aal2() from public, anon, authenticated, service_role;
grant execute on function public.moderator_aal2() to anon;
grant execute on function public.moderator_aal2() to authenticated;
grant execute on function public.moderator_aal2() to service_role;
revoke all on function public.moderate_listing(listing uuid, new_state listing_state) from public, anon, authenticated, service_role;
grant execute on function public.moderate_listing(listing uuid, new_state listing_state) to authenticated;
revoke all on function public.resolve_report(report uuid) from public, anon, authenticated, service_role;
grant execute on function public.resolve_report(report uuid) to authenticated;
revoke all on table public.operator_reads from anon, authenticated, service_role;
grant SELECT on table public.operator_reads to authenticated;
grant REFERENCES, SELECT, TRIGGER on table public.operator_reads to service_role;
revoke all on table public.support_cases from anon, authenticated, service_role;
grant INSERT, SELECT, UPDATE on table public.support_cases to service_role;
revoke all on table public.payment_disputes from anon, authenticated, service_role;
grant SELECT on table public.payment_disputes to authenticated;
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

-- Replies expire after 12 months (DECISIONS.md, amendment 1 section 4.4). Supabase
-- ships pg_cron; a database without it (local tests) skips the schedule.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('expire-replies', '17 3 * * *', 'select public.expire_replies()');
  end if;
end
$$;
