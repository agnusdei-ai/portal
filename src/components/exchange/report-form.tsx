"use client";

import { useActionState } from "react";

import { reportListing } from "@/lib/exchange/actions";
import { EXCHANGE_IDLE } from "@/lib/exchange/schema";
import { Alert, Button, Field, Textarea } from "@/components/ui";

export function ReportForm({ listingId }: { listingId: string }) {
  const [state, formAction, pending] = useActionState(reportListing, EXCHANGE_IDLE);

  if (state.ok) {
    return (
      <p className="text-sm text-emerald-800">
        Report sent. A moderator will review it.
      </p>
    );
  }

  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-ink-faint hover:text-ink">
        Report this listing
      </summary>
      <form action={formAction} className="mt-3 space-y-3">
        <input type="hidden" name="listing_id" value={listingId} />
        {state.error ? <Alert>{state.error}</Alert> : null}
        <Field label="What is wrong with it?">
          <Textarea name="reason" rows={3} required minLength={3} maxLength={500} />
        </Field>
        <Button type="submit" disabled={pending}>
          {pending ? "Sending…" : "Send report"}
        </Button>
      </form>
    </details>
  );
}
