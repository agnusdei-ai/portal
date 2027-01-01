# Blocked: search index needs an operator migration

Keyword search on /exchange (`q`) uses `ilike '%word%'` on the title and body of active listings. It works without a migration. A leading wildcard cannot use a btree index, so each search scans the active listings. That is fine at launch volume and will not stay fine as the board grows.

Note for the operator migration slot (not written here, no migration is assigned to this task):

```sql
create extension if not exists pg_trgm;
create index listings_title_trgm_idx on public.listings using gin (title gin_trgm_ops) where state = 'active';
create index listings_body_trgm_idx on public.listings using gin (body gin_trgm_ops) where state = 'active';
```

The trigram indexes serve the existing `ilike` filters with no code change. A generated `tsvector` column with a GIN index is the alternative, but it would also need the query to move from `ilike` to `textSearch`.
