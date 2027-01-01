# Certificate failure

Use this when browsers warn about the certificate, or when calls between services fail with a certificate error. The certificate is served at Cloudflare in front of the host. The host has its own certificate to Cloudflare.

## 1. Find out which certificate failed

- **Purpose**: There are three places to fail: the public edge, the origin behind Cloudflare, and a provider's certificate.
- **Expected**: You can say which host name shows the error and whether it is the browser, the edge, or the service calling out.
- **Stop**: The error is only on one device.
- **Recovery**: Check that device clock and trust store first. Do not change the certificate for a single-device fault.

## 2. Read the certificate dates and name

- **Purpose**: Most failures are an expired certificate or a name that does not match.
- **Expected**: The dates and names are written down from the browser certificate view or the provider dashboard.
- **Stop**: The certificate is valid and the name matches.
- **Recovery**: Look at the Cloudflare SSL mode and the origin certificate next. A mismatch between them causes the same warning.

## 3. Renew or reissue

- **Purpose**: Put a valid certificate in place.
- **Expected**: The provider shows a new certificate, valid and not close to expiry.
- **Stop**: Domain validation fails.
- **Recovery**: Check the DNS records the validation needs. Fix them, then retry validation.

## 4. Confirm the origin is strict

- **Purpose**: Renewing the edge must not lead to turning off checking between Cloudflare and the host.
- **Expected**: The Cloudflare SSL mode still requires a valid origin certificate.
- **Stop**: Someone proposes a looser mode to clear the warning.
- **Recovery**: Do not loosen it. Install a valid origin certificate instead. A loose mode hides the fault and leaves traffic open to interception.

## 5. Verify from outside

- **Purpose**: Prove the fix works for a real visitor.
- **Expected**: A fresh browser loads the site with no warning, and `GET /health` returns status `ok`.
- **Stop**: The warning remains.
- **Recovery**: Wait for cache to clear at most a few minutes, test from a second network, then return to step 2.

## 6. Prevent a repeat

- **Purpose**: Expiry is a known date, so it should never be a surprise.
- **Expected**: The expiry date is on the calendar with a reminder at least thirty days ahead, and automatic renewal is on where the provider offers it.
- **Stop**: Renewal depends on a person remembering.
- **Recovery**: Turn on automatic renewal, or set the reminder before closing this runbook.
