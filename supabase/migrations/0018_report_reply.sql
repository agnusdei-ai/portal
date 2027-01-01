-- G05: a reply can be reported too. The subquery runs under the reporter's own
-- row-level security, so only a reply they can see may be named.

alter table public.listing_reports
  add column reply_id uuid references public.listing_replies (id) on delete set null;

drop policy "report a listing" on public.listing_reports;
create policy "report a listing" on public.listing_reports
  for insert with check (
    (reported_by = public.current_account_id() or reported_by is null)
    and (reply_id is null or exists (
      select 1 from public.listing_replies r
      where r.id = reply_id and r.listing_id = listing_reports.listing_id
    ))
  );
