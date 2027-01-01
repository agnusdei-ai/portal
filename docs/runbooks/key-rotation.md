# Key rotation

Use this when a key may have leaked, when someone with access leaves, or on the regular schedule. Secrets live only in the host environment. They are `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` (both only for the seat consent charge), `SOCURE_API_KEY`, `SOCURE_WEBHOOK_SECRET`, and `GOOGLE_SEARCH_API_KEY`. Rotate one key at a time.

## 1. Pick the key and note the time

- **Purpose**: Know exactly which key changes and when, so the log can be read later.
- **Expected**: One key name and a start time are written down.
- **Stop**: You cannot say which key leaked or which service it belongs to.
- **Recovery**: Treat every key for that provider as exposed and rotate them all, one at a time.

## 2. Create the new key at the provider

- **Purpose**: Have a working replacement before the old key is removed.
- **Expected**: The provider shows two active keys, old and new.
- **Stop**: The provider cannot issue a second key while the first is active.
- **Recovery**: Schedule a short maintenance window, tell users, and rotate with the old key revoked first.

## 3. Set the new value in the host environment and redeploy

- **Purpose**: Make the running service use the new key.
- **Expected**: The deploy finishes and `GET /health` returns status `ok`, and the host shows the new deploy live.
- **Stop**: The deploy fails or `/health` does not answer within five minutes.
- **Recovery**: Put the old value back, redeploy, and follow [Rollback](rollback.md). The old key is still active, so service returns.

## 4. Check the feature that uses the key

- **Purpose**: Confirm the new key works where it is used, since `/health` does not test providers.
- **Expected**: The matching action succeeds in a test account, for example a test-mode seat consent charge for Stripe, a sandbox verification for Socure, a sign-in for Supabase, or one search for Google.
- **Stop**: The action fails with an authorization error.
- **Recovery**: Recheck the value was copied in full with no trailing space. If it still fails, restore the old value and ask the provider to confirm the new key is active.

## 5. Revoke the old key

- **Purpose**: Make the leaked or retired key useless.
- **Expected**: The provider lists only the new key, and the old key returns an authorization error if tried.
- **Stop**: Errors appear in the service after revoking.
- **Recovery**: The new key was not fully deployed. Confirm every running instance has the new value, then redeploy. If the old key was leaked, do not restore it. Create a third key instead.

## 6. Rotate webhook secrets with both values accepted

- **Purpose**: Stripe and Socure sign events with a shared secret. Changing it on one side alone drops events.
- **Expected**: After the switch, new events verify and the provider shows no failed deliveries.
- **Stop**: The provider reports failed deliveries.
- **Recovery**: Have the provider resend the failed events once the correct secret is in place. Event handling is built to take a repeat safely, so resending does not double-apply.

## 7. Record the rotation

- **Purpose**: Keep an audit trail without the secret in it.
- **Expected**: One line holds the key name, the date, the reason, and who did it.
- **Stop**: The line contains a key value.
- **Recovery**: Remove the value, then rotate that key again because it is now exposed.
