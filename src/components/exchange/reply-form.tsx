"use client";

import { useActionState } from "react";

import { replyToListing } from "@/lib/exchange/actions";
import { EXCHANGE_IDLE } from "@/lib/exchange/schema";
import { Alert, Button, Field, Textarea } from "@/components/ui";

export function ReplyForm({
  listingId,
  threadId,
}: {
  listingId: string;
  /** The author answering a conversation; a replier needs none. */
  threadId?: string;
}) {
  const [state, formAction, pending] = useActionState(replyToListing, EXCHANGE_IDLE);

  if (state.ok) {
    return (
      <p className="text-sm text-emerald-800">
        Reply sent. The conversation is under Messages.
      </p>
    );
  }

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="listing_id" value={listingId} />
      {threadId ? <input type="hidden" name="thread_id" value={threadId} /> : null}
      {state.error ? <Alert>{state.error}</Alert> : null}
      <Field label="Your reply" errors={state.fieldErrors?.body}>
        <Textarea
          name="body"
          rows={4}
          required
          maxLength={2000}
          placeholder="Hi, is this still available?"
        />
      </Field>
      <Button type="submit" disabled={pending}>
        {pending ? "Sending…" : "Send reply"}
      </Button>
    </form>
  );
}
