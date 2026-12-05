// Phone PIN sign-in policy. Pure, so the rules are testable.
//
// Sign-in by a six-digit PIN texted to the member's mobile. Offered only where
// PHONE_PIN=1 is set, because it needs an SMS provider configured in Supabase.

export function phoneEnabled(env) {
  return env.PHONE_PIN === "1";
}

/**
 * E.164 form of a typed number, or null. A bare 10-digit number (or 11 digits
 * starting with 1) is read as US/Canada; anything else must start with "+".
 */
export function normalizePhone(raw) {
  const text = String(raw ?? "").trim();
  const digits = text.replace(/\D/g, "");
  if (text.startsWith("+")) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return null;
}

/** The PIN is exactly six digits; spaces are tolerated. */
export function normalizePin(raw) {
  const pin = String(raw ?? "").replace(/\s/g, "");
  return /^\d{6}$/.test(pin) ? pin : null;
}
