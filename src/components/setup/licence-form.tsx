"use client";

import { useActionState } from "react";

import { issueLicence } from "@/lib/setup/actions";
import { IDLE } from "@/lib/setup/state";
import { Alert, Button } from "@/components/ui";

export function LicenceForm({
  seatId,
  alreadyIssued,
}: {
  seatId: string;
  alreadyIssued: boolean;
}) {
  const [state, formAction, pending] = useActionState(issueLicence, IDLE);

  if (state.licenceToken) {
    return (
      <div className="space-y-2">
        <p className="text-xs font-medium text-ink">
          Copy it now. Shown once.
        </p>
        <code className="block overflow-x-auto rounded-md bg-parchment-deep px-3 py-2 font-mono text-xs break-all">
          {state.licenceToken}
        </code>
        <p className="text-xs text-ink-faint">
          For your household build. Carries nothing about your child.
        </p>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="seat_id" value={seatId} />
      {state.error ? <Alert>{state.error}</Alert> : null}
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending
          ? "Issuing…"
          : alreadyIssued
            ? "Issue a new licence key"
            : "Issue licence key"}
      </Button>
      {alreadyIssued ? (
        <p className="text-xs text-ink-faint">
          A new key replaces the old one.
        </p>
      ) : null}
    </form>
  );
}
