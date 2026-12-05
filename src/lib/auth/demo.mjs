// Demo sign-in policy. Pure, so the gate is testable.
//
// Demo mode exists only where DEMO_MODE=1 is set on the server. It signs a
// visitor in as one of three synthetic accounts seeded by
// supabase/demo-seed.sql (example.invalid addresses, no consent records, no
// seat). It can never name any other account.

export const DEMO_ACCOUNTS = [
  { key: "parent", label: "A parent", email: "demo-parent@example.invalid" },
  { key: "teacher", label: "A teacher", email: "demo-teacher@example.invalid" },
  { key: "coop", label: "A co-op director", email: "demo-coop@example.invalid" },
];

export const PROVIDER_IDS = ["google", "azure", "github"];

export function demoEnabled(env) {
  return env.DEMO_MODE === "1";
}

/** The seeded account for a key, or null. Only demo accounts are reachable. */
export function demoAccount(key, env) {
  if (!demoEnabled(env)) return null;
  return DEMO_ACCOUNTS.find((a) => a.key === key) ?? null;
}

/**
 * OAuth providers to offer. Unset means all three (production default);
 * otherwise a comma list, and "none" or an empty list means no buttons.
 */
export function enabledProviders(env) {
  const raw = env.AUTH_PROVIDERS;
  if (raw === undefined) return [...PROVIDER_IDS];
  return raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => PROVIDER_IDS.includes(s));
}
