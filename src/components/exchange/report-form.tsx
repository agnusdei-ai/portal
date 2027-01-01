"use client";

import { useActionState } from "react";

import { EXCHANGE_IDLE, reportListing } from "@/lib/exchange/actions";
import { Alert, Button, Textarea } from "@/components/ui";

export function ReportForm({
  listingId,
  replyId,
}: {
  listingId: string;
  /** Set when the report is about one reply rather than the listing. */
  replyId?: string;
}) {
  const [state, formAction, pending] = useActionState(reportListing, EXCHANGE_IDLE);

  if (state.ok) {
    return <p className="text-sm text-emerald-800">Your report is saved.</p>;
  }

  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-ink-faint underline">
        {replyId ? "Report this reply" : "Report this listing"}
      </summary>
      <form action={formAction} className="mt-3 space-y-3">
        <input type="hidden" name="listing_id" value={listingId} />
        {replyId ? <input type="hidden" name="reply_id" value={replyId} /> : null}
        {state.error ? <Alert>{state.error}</Alert> : null}
        <p className="text-xs text-ink-faint">
          Your report is saved with your account. Agnus Dei operators may read the reported{" "}
          {replyId ? "reply" : "listing"} in a ticketed review. The other person is not shown who
          reported it.
        </p>
        <Textarea
          name="reason"
          rows={3}
          required
          minLength={3}
          maxLength={500}
          aria-label="What is wrong"
          placeholder="What is wrong?"
        />
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Sending…" : "Send report"}
        </Button>
      </form>
    </details>
  );
}
