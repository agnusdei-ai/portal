# Runbooks

Each step has four lines.

- **Purpose**: why the step exists.
- **Expected**: what you should see when it worked.
- **Stop**: the result that means do not go on.
- **Recovery**: what to do when you stop.

Never paste a key, token, seat label, or message body into a ticket, chat, or log. Name the secret (for example `STRIPE_SECRET_KEY`), not its value. Only one person is on call, so write each result down as you go.

- [Key rotation](key-rotation.md)
- [Data exposure](data-exposure.md)
- [Rollback](rollback.md)
- [Certificate failure](certificate-failure.md)

Health check: `GET /health` returns `{"status":"ok","build":"<id>"}`. It shows the process is up and which build is running. It does not check the database or any provider.
