-- F01: an opaque seat label replaces the child account name (DECISIONS.md).
-- It is still the parental-consent.md §4 "name given for the child account".

-- Rows written before this hold real names. Relabelling or erasing consent
-- evidence is the owner's decision, so refuse rather than choose.
do $$ begin
  if exists (select 1 from consent.consent_records) then
    raise exception 'consent records exist: decide how to replace stored names before applying';
  end if;
end $$;

alter table consent.consent_records rename column child_account_name to seat_label;

-- <parent-word>.<code>; the code has no look-alike characters.
alter table consent.consent_records add constraint seat_label_format
  check (seat_label ~ '^[a-z]{2,20}\.[a-hjkmnp-z2-9]{4,6}$');

create unique index consent_records_seat_code_idx
  on consent.consent_records (owner_user_id, split_part(seat_label, '.', 2));
