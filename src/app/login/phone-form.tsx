"use client";

import { useActionState } from "react";

import { PHONE_IDLE } from "@/lib/auth/phone-state";
import { Alert, Button, Field, Input } from "@/components/ui";
import { sendPin, verifyPin } from "./phone-actions";

export function PhoneForm({ next, prefill }: { next: string; prefill?: string }) {
  const [sent, send, sending] = useActionState(sendPin, PHONE_IDLE);
  const [checked, check, checking] = useActionState(verifyPin, PHONE_IDLE);
  // A failed check returns to the PIN step with its error; the number comes from the send.
  const state = checked.error ? { ...checked, phone: sent.phone } : sent;

  if (state.step === "pin") {
    return (
      <form action={check} className="mt-6 space-y-4">
        {state.error ? <Alert>{state.error}</Alert> : null}
        <input type="hidden" name="next" value={next} />
        <input type="hidden" name="phone" value={state.phone} />
        <Field label="Six-digit PIN" hint={`Texted to ${state.phone}.`}>
          <Input
            name="pin"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]{6,7}"
            maxLength={7}
            required
            autoFocus
          />
        </Field>
        <Button type="submit" className="w-full" disabled={checking}>
          {checking ? "Checking…" : "Sign in"}
        </Button>
      </form>
    );
  }

  return (
    <form action={send} className="mt-6 space-y-4">
      {state.error ? <Alert>{state.error}</Alert> : null}
      <Field label="Mobile number">
        <Input name="phone" type="tel" autoComplete="tel" placeholder="512 555 0123" defaultValue={prefill} required />
      </Field>
      <Button type="submit" className="w-full" disabled={sending}>
        {sending ? "Sending…" : "Text me a PIN"}
      </Button>
    </form>
  );
}
