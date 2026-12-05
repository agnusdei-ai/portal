"use client";

import { useActionState } from "react";

import { acknowledgeNotice } from "@/lib/setup/actions";
import { IDLE } from "@/lib/setup/state";
import { Alert, Button, Field, Input } from "@/components/ui";

export function NoticeForm() {
  const [state, formAction, pending] = useActionState(acknowledgeNotice, IDLE);

  return (
    <form action={formAction} className="max-w-md space-y-5">
      {state.error ? <Alert>{state.error}</Alert> : null}

      <Field
        label="Child's account name"
        hint="Shown on the purchase screen."
        errors={state.fieldErrors?.child_account_name}
      >
        <Input name="child_account_name" required maxLength={60} placeholder="Cecilia" />
      </Field>

      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          name="acknowledged"
          required
          className="mt-0.5 size-4 shrink-0"
        />
        <span>
          I have read the notice and am this child&apos;s parent or guardian.
        </span>
      </label>
      {state.fieldErrors?.acknowledged ? (
        <p role="alert" className="text-xs text-brand">
          {state.fieldErrors.acknowledged[0]}
        </p>
      ) : null}

      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Continue"}
      </Button>
    </form>
  );
}
