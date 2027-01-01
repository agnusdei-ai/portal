-- Reporting a reply, and reporting only what the reporter can see.
--
-- A report may name one reply on the listing. The composite key makes the
-- reply belong to the listing it is reported under, so a report cannot pair
-- an unrelated reply with a listing. The reporter is always attributed.
--
-- Reports are evidence: deleting a reply (12-month expiry, or its sender's
-- account) clears reply_id and keeps the report. on_reply remembers that the
-- report was about a reply, so the cleared row does not collide with a
-- report about the listing itself in the one-report-per-target indexes.

alter table public.listing_replies
  add constraint listing_replies_id_listing_key unique (id, listing_id);

alter table public.listing_reports
  add column reply_id uuid,
  add column on_reply boolean not null default false,
  add constraint listing_reports_on_reply_check check (reply_id is null or on_reply);

alter table public.listing_reports
  add constraint listing_reports_reply_fkey
  foreign key (reply_id, listing_id)
  references public.listing_replies (id, listing_id) on delete set null (reply_id);

create unique index listing_reports_once_per_listing
  on public.listing_reports (reported_by, listing_id) where not on_reply;
create unique index listing_reports_once_per_reply
  on public.listing_reports (reported_by, reply_id) where reply_id is not null;

-- A reply is reportable by its sender or the listing's author whether or not
-- the listing is still open, because both can still read it. A report about
-- the listing alone needs the listing to be visible. Both reads use the
-- caller's own rights, so the policy discloses no account id.
drop policy "report a listing" on public.listing_reports;
create policy "report what you can see" on public.listing_reports
  for insert with check (
    reported_by = current_account_id()
    and on_reply = (reply_id is not null)
    and (
      case when reply_id is null
        then exists (select 1 from public.listings where id = listing_id)
        else exists (select 1 from public.listing_replies where id = reply_id)
      end
    )
  );
