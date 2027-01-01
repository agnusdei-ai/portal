# Runbook: certificate failure

Browsers refuse the site, or Cloudflare shows a 525 or 526 error.

## Find the broken side

1. Public side (browser to Cloudflare):
   `openssl s_client -connect <host>:443 -servername <host> </dev/null | openssl x509 -noout -dates -issuer`
2. Origin side (Cloudflare to the host): run the same command against the host's own
   address, with the public name as `-servername`.

## Fix it

- Expired or missing public certificate: check the certificate status in Cloudflare and
  the DNS records that prove ownership.
- Expired or missing origin certificate: check the custom domain status at the host and
  verify the domain again.

Do not turn off TLS verification, and do not lower Cloudflare below Full (strict). Both
hide the fault and expose sign-ins. The `Strict-Transport-Security` header also means
browsers will refuse plain HTTP, so there is no HTTP fallback.
