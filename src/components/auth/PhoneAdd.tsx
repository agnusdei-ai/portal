"use client";

import { useActionState } from "react";

import { PHONE_IDLE } from "@/lib/auth/phone-state";
import { addPhone, confirmPhone } from "@/app/portal/settings/phone-actions";
import { Alert, Button, Field, Input } from "@/components/ui";

export function PhoneAdd({ current }: { current: string | null }) {
  const [sent, send, sending] = useActionState(addPhone, PHONE_IDLE);
  const [checked, check, checking] = useActionState(confirmPhone, PHONE_IDLE);
  const state = checked.step === "done" || checked.error ? { ...checked, phone: sent.phone ?? checked.phone } : sent;

  if (state.step === "done") {
    return <p role="status" className="text-sm">Phone added. You can now sign in with a PIN.</p>;
  }

  if (state.step === "pin") {
    return (
      <form action={check} className="space-y-4">
        {state.error ? <Alert>{state.error}</Alert> : null}
        <input type="hidden" name="phone" value={state.phone} />
        <Field label="Six-digit PIN" hint={`Texted to ${state.phone}.`}>
          <Input name="pin" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required autoFocus />
        </Field>
        <Button type="submit" disabled={checking}>
          {checking ? "Checking…" : "Confirm"}
        </Button>
      </form>
    );
  }

  return (
    <form action={send} className="space-y-4">
      {current ? <p className="text-sm text-ink-soft">Current number ends in {current}.</p> : null}
      {state.error ? <Alert>{state.error}</Alert> : null}
      <Field label={current ? "New mobile number" : "Mobile number"}>
        <Input name="phone" type="tel" autoComplete="tel" placeholder="512 555 0123" required />
      </Field>
      <Button type="submit" disabled={sending}>
        {sending ? "Sending…" : "Text me a PIN"}
      </Button>
    </form>
  );
}
