-- H04: a co-op is billed under its agreement ID, held by one paying account.
-- Grouping several family accounts by one ID would be the member roster that
-- locuto docs/portal.md §10 forbids, so the ID cannot repeat.

alter table public.entitlements
  add constraint one_account_per_contract unique (contract_id);
