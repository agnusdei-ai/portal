# Open items

Notes from the foundational-release build. None of these stops work; each needs an owner decision or an operator step.

Schema gap (decision needed): `user_roles` has `coop_listing_id` in its primary key, so an account-wide role such as
`moderator` needs a placeholder value (the tests use the nil UUID). A real operator grant needs a
decision: a partial unique index with a nullable column, or a sentinel. Not changed here because
it alters a table from 0001.

Not enforced by the database: an owner or superuser can disable the `operator_reads` triggers.
Ship the log to storage they do not control if tamper evidence is required.
# Open item: earlier names outside this code

Before migration 0013, the setup form took a child's name, and checkout sent a seat name to Stripe
(product name, consent text). This code cannot scrub what it does not hold:

- Stripe history: product names and consent text on checkout sessions already created, and the
  receipts and dashboard entries built from them, still carry any earlier name. Only a manual
  action in Stripe, decided by the owner, can change that.
- Backups and write-ahead logs of the database still hold the old `child_account_name` values
  until they age out under the retention schedule.

Migration 0013 overwrites the live rows. It does not, and cannot, reach either of the above.
# Blocked: search index needs an operator migration

Keyword search on /exchange (`q`) uses `ilike '%word%'` on the title and body of active listings. It works without a migration. A leading wildcard cannot use a btree index, so each search scans the active listings. That is fine at launch volume and will not stay fine as the board grows.

Note for the operator migration slot (not written here, no migration is assigned to this task):

```sql
create extension if not exists pg_trgm;
create index listings_title_trgm_idx on public.listings using gin (title gin_trgm_ops) where state = 'active';
create index listings_body_trgm_idx on public.listings using gin (body gin_trgm_ops) where state = 'active';
```

The trigram indexes serve the existing `ilike` filters with no code change. A generated `tsvector` column with a GIN index is the alternative, but it would also need the query to move from `ilike` to `textSearch`.
