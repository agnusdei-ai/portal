"use client";

import { useActionState } from "react";

import { acknowledgeNotice, IDLE } from "@/lib/setup/actions";
import { Alert, Button, Field, Input } from "@/components/ui";

export function NoticeForm() {
  const [state, formAction, pending] = useActionState(acknowledgeNotice, IDLE);

  return (
    <form action={formAction} className="max-w-md space-y-5">
      {state.error ? <Alert>{state.error}</Alert> : null}

      <Field
        label="Choose one word for this seat's private label"
        hint="We add a short random code, such as lantern.k7q2. The label appears on our consent screen and in your portal, never on the purchase screen. Do not use a child's name, initials, birth date, school, or anything else that identifies a child."
        errors={state.fieldErrors?.label_word}
      >
        <Input name="label_word" required maxLength={16} placeholder="lantern" autoComplete="off" />
      </Field>

      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          name="acknowledged"
          required
          className="mt-0.5 size-4 shrink-0"
        />
        <span>
          I have read the notice above. I am the parent or guardian of this child.
        </span>
      </label>
      {state.fieldErrors?.acknowledged ? (
        <p role="alert" className="text-xs text-brand">
          {state.fieldErrors.acknowledged[0]}
        </p>
      ) : null}

      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Continue to consent"}
      </Button>
    </form>
  );
}
