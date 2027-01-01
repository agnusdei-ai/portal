/**
 * Browser security headers. The static set is applied by next.config.ts; the
 * CSP is built per request by the middleware because it carries a nonce.
 *
 * Next's App Router streams inline bootstrap scripts into every page. A CSP
 * without 'unsafe-inline' can only admit them by nonce, so the nonce is the
 * one thing that makes a strict script-src possible here. 'unsafe-eval' is
 * needed only by React's dev tooling and never appears in production.
 */

export function origin(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/** The Socure tenant's origin, from the SDK URL the operator configures. */
const socureOrigin = () => origin(process.env.NEXT_PUBLIC_SOCURE_DOCV_SDK_URL);

export function securityHeaders() {
  const socure = socureOrigin();
  // The verification iframe is cross-origin, so camera must be delegated to it by name.
  const camera = socure ? `(self "${socure}")` : "(self)";
  return [
    { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: `camera=${camera}, microphone=(), geolocation=(), payment=()` },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ];
}

/**
 * The allow-list comes from configuration, never from constants: the Supabase
 * project and the Socure tenant are per-deployment. The Socure SDK may need
 * more origins than its script host; confirm them at tenant onboarding and
 * extend this list, not the policy keywords. No script host is listed:
 * 'strict-dynamic' makes browsers ignore it, and the SDK loads from a nonced script.
 */
function allowedOrigins() {
  const supabase = origin(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const socure = socureOrigin();
  return {
    connect: [supabase, supabase?.replace(/^http/, "ws"), socure].filter(Boolean) as string[],
    frame: socure ? [socure] : [],
  };
}

export function contentSecurityPolicy(nonce: string): string {
  const allow = allowedOrigins();
  const dev = process.env.NODE_ENV !== "production";
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(dev ? ["'unsafe-eval'"] : [])],
    // Inline style attributes cannot carry a nonce. Scripts are what matter.
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:"],
    "font-src": ["'self'"],
    "connect-src": ["'self'", ...allow.connect],
    "frame-src": allow.frame.length ? allow.frame : ["'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
    ...(dev ? {} : { "upgrade-insecure-requests": [] }),
  };
  return Object.entries(directives)
    .map(([name, values]) => [name, ...values].join(" "))
    .join("; ");
}
