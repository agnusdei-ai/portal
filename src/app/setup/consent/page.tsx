import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { getRecord } from "@/lib/consent/record";
import { consentStatement } from "@/lib/consent/notice";
import { SEAT_CURRENCY, SEAT_PRICE_MINOR } from "@/lib/billing/stripe";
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

  const record = await getRecord(recordId);
  if (!record) redirect("/setup/notice");
  if (record.state === "granted") redirect("/portal");

  const price = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: SEAT_CURRENCY.toUpperCase(),
  }).format(SEAT_PRICE_MINOR / 100);

  return (
    <div className="mx-auto max-w-2xl px-6 py-16">
      <h1 className="text-3xl font-semibold">Consent</h1>

      {cancelled ? (
        <div className="mt-6">
          <Alert>
            Cancelled. No consent recorded, no account created.
          </Alert>
        </div>
      ) : null}

      {record.state === "refused" ? (
        <div className="mt-6">
          <Alert>
            {record.refusal_reason ?? "That payment method could not be accepted."}{" "}
            Refunded. Use a parent or guardian&apos;s card.
          </Alert>
        </div>
      ) : null}

      <Card className="mt-8">
        <p className="text-sm leading-relaxed text-ink">
          {consentStatement(record.child_account_name)}
        </p>
        <p className="mt-4 text-sm text-ink-soft">
          {price}, charged once. A real charge, not a hold: your card issuer
          notifies you, which verifies parental consent.
        </p>
        <p className="mt-3 text-xs text-ink-faint">
          We never see your card details.
        </p>
        <div className="mt-6">
          <ConsentForm />
        </div>
      </Card>

      <p className="mt-6 text-xs text-ink-faint">
        {record.child_account_name}&apos;s account is created after this step.
      </p>
    </div>
  );
}
