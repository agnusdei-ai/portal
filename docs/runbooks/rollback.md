# Runbook: rollback

## Application

1. Find the last good commit. The host lists each deploy with its commit.
2. Redeploy that commit from the host's deploy history.
3. Check `/health`, then sign in with a synthetic account.
4. Revert the bad change on a branch and merge it through review, so the next deploy does
   not bring it back.

## Database

Migrations only go forward. There are no down scripts.

- If the old application code works with the new schema, leave the schema alone.
- If it does not, write a new migration that fixes forward, and test it on a local
  database first.
- Restoring a backup loses every write made after it, including consent records. The owner
  decides that, not the person on call.

Applying or restoring anything on the live database needs approval first.
