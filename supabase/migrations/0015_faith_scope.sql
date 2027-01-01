-- H06: school accounts do not see faith material unless the contract allows it.
-- Everyone else does, signed in or not. Nothing records a family's choice.

create function public.hides_faith_content()
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from entitlements
    where account_id = current_account_id()
      and is_school_plan(plan_kind)
      and not allow_faith_content
  );
$$;

drop policy "catalogue is public" on public.curricula;
create policy "catalogue is public" on public.curricula
  for select using (not faith_content or not public.hides_faith_content());

drop policy "resources are public" on public.resource_links;
create policy "resources are public" on public.resource_links
  for select using (not faith_content or not public.hides_faith_content());
