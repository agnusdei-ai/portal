"use client";

import { useActionState } from "react";

import { replyToListing } from "@/lib/exchange/actions";
import { EXCHANGE_IDLE } from "@/lib/exchange/schema";
import { POSTING_REMINDER } from "@/lib/exchange/schema";
import { Alert, Button, Field, Textarea } from "@/components/ui";

export function ReplyForm({ listingId, answers }: { listingId: string; answers?: string }) {
  const [state, formAction, pending] = useActionState(replyToListing, EXCHANGE_IDLE);

  if (state.ok) {
    return (
      <p className="text-sm text-emerald-800">
        Reply sent. You can find the conversation under Replies in your home page.
      </p>
    );
  }

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="listing_id" value={listingId} />
      {answers ? <input type="hidden" name="answers" value={answers} /> : null}
      {state.error ? <Alert>{state.error}</Alert> : null}
      <Field label="Your reply" hint={POSTING_REMINDER} errors={state.fieldErrors?.body}>
        <Textarea
          name="body"
          rows={4}
          required
          maxLength={2000}
          placeholder={answers ? "Write your answer." : "Hi, is this still available?"}
        />
      </Field>
      <Button type="submit" disabled={pending}>
        {pending ? "Sending…" : "Send reply"}
      </Button>
    </form>
  );
}
