# Runbook: key rotation

Rotate on a schedule, when an operator leaves, and at once if a key may have leaked.
Never paste a key into a chat, a ticket, or a commit.

## Order of work

1. Create the new key at the provider. Keep the old one active if the provider allows two.
2. Set the new value in the host's environment settings.
3. Redeploy. A `NEXT_PUBLIC_*` value is compiled into the build, so it needs a new build.
4. Check `/health`, then do the check in the table.
5. Revoke the old key at the provider.

| Variable | Provider | Check after rotating |
| --- | --- | --- |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase | A test webhook delivery succeeds |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase | A synthetic account can sign in |
| `DATABASE_URL` password | Supabase | The consent notice page saves for a synthetic account |
| `STRIPE_SECRET_KEY` | Stripe | A test-mode checkout opens |
| `STRIPE_WEBHOOK_SECRET` | Stripe | A test event returns 200 |
| `SOCURE_API_KEY` | Socure | A sandbox verification starts |
| `SOCURE_WEBHOOK_SECRET` | Socure | A sandbox event returns 200 |
| `GOOGLE_SEARCH_API_KEY` | Google | A search returns results |

## Seat license keys

Only a hash is stored. A parent replaces their own key from the Portal home page, and
the old key stops working. To cancel one without a replacement, set
`seats.licence_token_sha256` to null for that seat. This is a production change and
needs approval first.
