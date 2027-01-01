# Blocked

Schema gap (decision needed): `user_roles` has `coop_listing_id` in its primary key, so an account-wide role such as
`moderator` needs a placeholder value (the tests use the nil UUID). A real operator grant needs a
decision: a partial unique index with a nullable column, or a sentinel. Not changed here because
it alters a table from 0001.

Not enforced by the database: an owner or superuser can disable the `operator_reads` triggers.
Ship the log to storage they do not control if tamper evidence is required.
