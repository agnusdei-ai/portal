/** Response headers and the cross-origin write check. Applied by middleware only. */

const origin = (url: string | undefined) => (url && URL.canParse(url) ? new URL(url).origin : "");

export function securityHeaders(
  nonce: string,
  env: Record<string, string | undefined>,
): Record<string, string> {
  const dev = env.NODE_ENV !== "production";
  const supabase = origin(env.NEXT_PUBLIC_SUPABASE_URL);
  // Document capture runs in the verification vendor's SDK and frames.
  const vendor = ["https://*.socure.com", origin(env.NEXT_PUBLIC_SOCURE_DOCV_SDK_URL)];
  const csp: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", dev ? "'unsafe-eval'" : ""],
    "style-src": ["'self'", dev ? "'unsafe-inline'" : ""],
    "img-src": ["'self'", "data:", ...vendor],
    "connect-src": ["'self'", supabase, ...vendor, dev ? "ws:" : ""],
    "frame-src": vendor,
    // A form that posts without JavaScript is redirected on to the processor.
    "form-action": ["'self'", "https://checkout.stripe.com"],
    "base-uri": ["'self'"],
    "object-src": ["'none'"],
    "frame-ancestors": ["'none'"],
  };

  return {
    "content-security-policy": Object.entries(csp)
      .map(([name, values]) => `${name} ${values.filter(Boolean).join(" ")}`)
      .join("; "),
    "strict-transport-security": "max-age=63072000; includeSubDomains",
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    // The co-op directory asks the browser for location; nothing asks for a microphone.
    "permissions-policy": "geolocation=(self), microphone=()",
  };
}

/**
 * A browser write must come from this host, the site URL, or ALLOWED_ORIGINS.
 * A request with no Origin header is not a browser cross-origin write.
 */
export function originAllowed(
  requestOrigin: string | null,
  host: string | null,
  env: Record<string, string | undefined>,
): boolean {
  if (requestOrigin === null) return true;
  if (!URL.canParse(requestOrigin)) return false;
  const allowed = [env.NEXT_PUBLIC_SITE_URL, ...(env.ALLOWED_ORIGINS?.split(",") ?? [])];
  return (
    new URL(requestOrigin).host === host ||
    allowed.some((url) => origin(url?.trim()) === requestOrigin)
  );
}
