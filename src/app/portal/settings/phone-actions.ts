"use server";

import { revalidatePath } from "next/cache";

import { createClient } from "@/lib/supabase/server";
import { demoEnabled } from "@/lib/auth/demo.mjs";
import { normalizePhone, normalizePin, phoneEnabled } from "@/lib/auth/phone.mjs";
import type { PhoneState } from "@/lib/auth/phone-state";

/** Texts a PIN to a new number for the signed-in member. Nothing changes until the PIN is confirmed. */
export async function addPhone(_prev: PhoneState, formData: FormData): Promise<PhoneState> {
  if (!phoneEnabled(process.env) || demoEnabled(process.env)) return { step: "phone", error: "Phone sign-in is not available." };
  const phone = normalizePhone(formData.get("phone"));
  if (!phone) return { step: "phone", error: "Enter a mobile number, like 512 555 0123." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { step: "phone", error: "Sign in again to add a phone." };

  const { error } = await supabase.auth.updateUser({ phone });
  if (error) {
    console.error("add phone: send failed:", error.message);
    return { step: "phone", error: "We couldn't send a PIN to that number. Check it and try again." };
  }
  return { step: "pin", phone };
}

/** Confirms the PIN and attaches the number to this account. */
export async function confirmPhone(_prev: PhoneState, formData: FormData): Promise<PhoneState> {
  if (!phoneEnabled(process.env) || demoEnabled(process.env)) return { step: "phone", error: "Phone sign-in is not available." };
  const phone = normalizePhone(formData.get("phone"));
  const token = normalizePin(formData.get("pin"));
  if (!phone) return { step: "phone" };
  if (!token) return { step: "pin", phone, error: "The PIN is six digits." };

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ phone, token, type: "phone_change" });
  if (error) {
    console.error("add phone: verify failed:", error.message);
    return { step: "pin", phone, error: "That PIN is wrong or has expired." };
  }
  revalidatePath("/portal/settings");
  return { step: "done", phone };
}
