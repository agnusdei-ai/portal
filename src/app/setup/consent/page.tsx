import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { getRecord } from "@/lib/consent/record";
import { consentStatement } from "@/lib/consent/notice";
import { formatSeatPrice, seatPriceId } from "@/lib/billing/seat-offer";
import { seatPrice } from "@/lib/billing/stripe";
import { ConsentForm } from "@/components/setup/consent-form";
import { Alert, Card } from "@/components/ui";

export default async function ConsentPage({
  searchParams,
}: {
  searchParams: Promise<{ cancelled?: string }>;
}) {
  const { cancelled } = await searchParams;
  const recordId = (await cookies()).get("adx_consent_record")?.value;
  if (!recordId) redirect("/setup/notice");

  const {
    data: { user },
  } = await (await createClient()).auth.getUser();
  const record = await getRecord(recordId);
  if (!record || record.owner_user_id !== user?.id) redirect("/setup/notice");
  if (record.state === "granted") redirect("/portal");

  // Closed checkout is a normal state, not a fault: show a notice, never the form.
  const open = seatPriceId() !== undefined;
  const price = open ? await seatPrice().then((p) => formatSeatPrice(p.unitAmount, p.currency)) : null;

  return (
    <div className="mx-auto max-w-2xl px-6 py-16">
      <h1 className="text-3xl font-semibold">Consent</h1>

      {cancelled ? (
        <div className="mt-6">
          <Alert>
            The purchase was cancelled, so no consent was recorded and no account
            was created. You can start it again below.
          </Alert>
        </div>
      ) : null}

      {record.state === "refused" ? (
        <div className="mt-6">
          <Alert>
            {record.refusal_reason ?? "That payment method could not be accepted."}{" "}
            The charge was refunded. Please use a card held by a parent or
            guardian, or contact us to arrange another method.
          </Alert>
        </div>
      ) : null}

      {price === null ? (
        <Card className="mt-8">
          <p className="text-sm text-ink">
            Seat purchase is not open yet. Nothing has been charged and no account has been created.
          </p>
        </Card>
      ) : (
      <Card className="mt-8">
        <p className="text-sm leading-relaxed text-ink">
          {consentStatement(record.seat_label)}
        </p>
        <p className="mt-4 text-sm text-ink-soft">
          The seat is {price}, charged once. The charge is what verifies that a
          parent gave consent, because your card issuer notifies you of it, so it
          is a real charge rather than a hold.
        </p>
        <p className="mt-3 text-xs text-ink-faint">
          We never see your card details. The processor handles them, and we keep
          only its transaction reference.
        </p>
        <div className="mt-6">
          <ConsentForm />
        </div>
      </Card>
      )}

      <p className="mt-6 text-xs text-ink-faint">
        The account for {record.seat_label} is created after this step,
        never before it.
      </p>
    </div>
  );
}
