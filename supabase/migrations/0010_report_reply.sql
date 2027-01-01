-- Reporting a reply, and reporting only what the reporter can see.
--
-- A report may name one reply on the listing. The composite key makes the
-- reply belong to the listing it is reported under, so a report cannot pair
-- an unrelated reply with a listing. The reporter is always attributed, and
-- can file only against a listing or reply that row-level security already
-- shows them. The policy reads both tables with the caller's own rights, so
-- it discloses nothing the caller could not already read, and no account id.

alter table public.listing_replies
  add constraint listing_replies_id_listing_key unique (id, listing_id);

alter table public.listing_reports add column reply_id uuid;

alter table public.listing_reports
  add constraint listing_reports_reply_fkey
  foreign key (reply_id, listing_id)
  references public.listing_replies (id, listing_id) on delete cascade;

drop policy "report a listing" on public.listing_reports;
create policy "report what you can see" on public.listing_reports
  for insert with check (
    reported_by = current_account_id()
    and exists (select 1 from public.listings where id = listing_id)
    and (reply_id is null
         or exists (select 1 from public.listing_replies where id = reply_id))
  );
