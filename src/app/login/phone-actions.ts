"use server";

import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { challengeRequired, mfaSessionState } from "@/lib/auth/aal";
import { callbackTarget, safeNext } from "@/lib/auth/callback";
import { demoEnabled, isDemoPhone } from "@/lib/auth/demo.mjs";
import { normalizePhone, normalizePin, phoneEnabled } from "@/lib/auth/phone.mjs";
import type { PhoneState } from "@/lib/auth/phone-state";

/** Texts a six-digit PIN. Supabase sets the expiry and rate limits. */
export async function sendPin(_prev: PhoneState, formData: FormData): Promise<PhoneState> {
  if (!phoneEnabled(process.env)) return { step: "phone", error: "Phone sign-in is not available." };
  const phone = normalizePhone(formData.get("phone"));
  if (!phone) return { step: "phone", error: "Enter a mobile number, like 512 555 0123." };
  if (demoEnabled(process.env) && !isDemoPhone(phone)) {
    return { step: "phone", error: "Demo: only the test number shown above works. No texts are sent." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({ phone, options: { channel: "sms" } });
  if (error) {
    console.error("phone sign-in: send failed:", error.message);
    return { step: "phone", error: "We couldn't send a PIN. Wait a minute and try again." };
  }
  return { step: "pin", phone };
}

/** Checks the PIN, sets the session, and routes through the MFA challenge if one is enrolled. */
export async function verifyPin(_prev: PhoneState, formData: FormData): Promise<PhoneState> {
  if (!phoneEnabled(process.env)) return { step: "phone", error: "Phone sign-in is not available." };
  const phone = normalizePhone(formData.get("phone"));
  const token = normalizePin(formData.get("pin"));
  if (!phone || (demoEnabled(process.env) && !isDemoPhone(phone))) return { step: "phone" };
  if (!token) return { step: "pin", phone, error: "The PIN is six digits." };

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ phone, token, type: "sms" });
  if (error) {
    console.error("phone sign-in: verify failed:", error.message);
    return { step: "pin", phone, error: "That PIN is wrong or has expired." };
  }

  redirect(
    callbackTarget({
      sessionEstablished: true,
      challengeRequired: challengeRequired(await mfaSessionState(supabase)),
      next: safeNext(String(formData.get("next") ?? "")),
    }),
  );
}
