# Rollback

Use this when a release breaks the service. Code rolls back by redeploying the previous image. The database does not roll back with it.

## 1. Confirm the release is the cause

- **Purpose**: Avoid rolling back for a problem that lives somewhere else.
- **Expected**: The trouble began at the deploy time, and the host or provider status pages show no outage.
- **Stop**: A provider is down.
- **Recovery**: Wait for the provider and do not roll back. Tell users if it lasts.

## 2. Find the last good build

- **Purpose**: Name the exact build to return to.
- **Expected**: The deploy history shows the previous build, and it is the deploy that was live before the release.
- **Stop**: No previous image is kept.
- **Recovery**: Check out the previous commit, rebuild, and deploy that instead.

## 3. Check whether the release changed the database

- **Purpose**: Old code may not work with a newer schema.
- **Expected**: The release has no new migration, or its migration only added things the old code ignores.
- **Stop**: The migration dropped, renamed, or tightened something the old code uses.
- **Recovery**: Do not roll back the code alone. Ship a fix forward, or write a new migration that reverses the change and test it on a local database before anything reaches production.

## 4. Redeploy the previous build

- **Purpose**: Return to the last known good code.
- **Expected**: The host shows the previous build live.
- **Stop**: The deploy fails.
- **Recovery**: Retry once. If it fails again, suspend the service and restore from the last good image by hand.

## 5. Verify

- **Purpose**: Prove service is back.
- **Expected**: `GET /health` returns status `ok`, the host shows the previous build live, sign-in works, and a public page loads.
- **Stop**: `/health` fails or the host does not show the previous build live.
- **Recovery**: The old instance may still be serving. Restart the service and check again.

## 6. Record and block the bad build

- **Purpose**: Keep the bad build from going out again.
- **Expected**: The bad commit is named in a ticket with the symptom, and the release is held until a fix has a test.
- **Stop**: The ticket would contain sensitive data.
- **Recovery**: Describe the symptom and ids only.
