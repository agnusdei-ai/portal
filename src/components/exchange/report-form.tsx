"use client";

import { useActionState } from "react";

import { reportListing } from "@/lib/exchange/actions";
import { EXCHANGE_IDLE, POSTING_REMINDER } from "@/lib/exchange/schema";
import { Alert, Button, Field, Textarea } from "@/components/ui";

/** Reports a listing, or one reply under it. */
export function ReportForm({ listingId, replyId }: { listingId: string; replyId?: string }) {
  const [state, formAction, pending] = useActionState(reportListing, EXCHANGE_IDLE);

  if (state.ok) return <p className="text-xs text-ink-faint">Report sent.</p>;

  return (
    <details className="text-xs text-ink-faint">
      <summary className="cursor-pointer underline">
        Report this {replyId ? "reply" : "listing"}
      </summary>
      <form action={formAction} className="mt-2 space-y-2">
        <input type="hidden" name="listing_id" value={listingId} />
        {replyId ? <input type="hidden" name="reply_id" value={replyId} /> : null}
        {state.error ? <Alert>{state.error}</Alert> : null}
        <Field label="What is wrong with it?" hint={POSTING_REMINDER}>
          <Textarea name="reason" rows={2} required minLength={3} maxLength={500} />
        </Field>
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Sending…" : "Send report"}
        </Button>
      </form>
    </details>
  );
}
