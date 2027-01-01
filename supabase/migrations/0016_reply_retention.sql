-- G03: Exchange replies expire after 12 months (DECISIONS.md). The count is all
-- that leaves, so the job can log it. The "both parties keep it" exception has
-- no way to be expressed yet, so nothing is kept.

create function public.expire_replies()
returns integer language sql security definer set search_path = public as $$
  with gone as (
    delete from listing_replies where created_at < now() - interval '12 months' returning 1
  )
  select count(*)::integer from gone;
$$;

revoke execute on function public.expire_replies() from public, anon, authenticated;
