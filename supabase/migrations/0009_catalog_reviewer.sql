-- Alone in its file: a new enum value cannot be used in the transaction that adds it.
alter type public.portal_role add value 'catalog_reviewer';
