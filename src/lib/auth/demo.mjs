// Demo sign-in policy. Pure, so the gate is testable.
//
// Demo mode exists only where DEMO_MODE=1 is set on the server. It signs a
// visitor in as one of three synthetic accounts seeded by
// supabase/demo-seed.sql (example.invalid addresses, no consent records, no
// seat). It can never name any other account.

export const DEMO_ACCOUNTS = [
  { key: "parent", label: "Parent", email: "demo-parent@example.invalid" },
  { key: "teacher", label: "Teacher", email: "demo-teacher@example.invalid" },
  { key: "coop", label: "Co-op director", email: "demo-coop@example.invalid" },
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

// Demo phone sign-in. No SMS provider is used and no real number is accepted or
// stored: the demo only takes this Supabase test number, whose fixed PIN is set
// under Authentication > Providers > Phone > Test numbers (12025550100=123456).
// 202-555-01xx is reserved for fiction, so it can never reach a real person.
export const DEMO_PHONE = { number: "+12025550100", display: "202 555 0100", pin: "123456" };

export function isDemoPhone(e164) {
  return e164 === DEMO_PHONE.number;
}
