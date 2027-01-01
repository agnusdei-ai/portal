import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { origin, securityHeaders } from "./src/lib/security/headers";

export default function config(phase: string): NextConfig {
  // The CSP and Permissions-Policy are built from this value. Without it the
  // policy would silently drop Supabase and sign-in would fail in the browser.
  if (phase === PHASE_PRODUCTION_BUILD && !origin(process.env.NEXT_PUBLIC_SUPABASE_URL)) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL is missing or not a valid URL; set it before building.");
  }
  return {
    output: "standalone",
    poweredByHeader: false,
    // Lets the image name the build it carries (Dockerfile BUILD_ID).
    generateBuildId: () => process.env.BUILD_ID || null,
    async headers() {
      return [{ source: "/:path*", headers: securityHeaders() }];
    },
  };
}
