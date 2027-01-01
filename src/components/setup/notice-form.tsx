"use client";

import { useActionState, useState } from "react";

import { acknowledgeNotice, IDLE } from "@/lib/setup/actions";
import { wordWarning } from "@/lib/seat-label";
import { Alert, Button, Field, Input } from "@/components/ui";

export function NoticeForm() {
  const [state, formAction, pending] = useActionState(acknowledgeNotice, IDLE);
  const [word, setWord] = useState("");
  const warning = wordWarning(word);

  return (
    <form action={formAction} className="max-w-md space-y-5">
      {state.error ? <Alert>{state.error}</Alert> : null}

      <Field
        label="Choose one word for this seat"
        hint="We add a short code, such as lantern.k7q2. Do not use a child's name, initials, birth date, or school."
        errors={state.fieldErrors?.seat_word}
      >
        <Input
          name="seat_word"
          required
          maxLength={20}
          placeholder="lantern"
          value={word}
          onChange={(e) => setWord(e.target.value)}
        />
      </Field>
      {warning ? (
        <p role="status" className="text-xs text-brand">
          {warning} Consider a different word.
        </p>
      ) : null}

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
