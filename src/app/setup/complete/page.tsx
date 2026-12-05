import { ButtonLink, Card } from "@/components/ui";

/**
 * The processor redirects here on success. Deliberately does not create
 * anything: the seat and the consent record are written by the webhook, because
 * a success redirect is a claim made by a browser and the webhook is a claim
 * made by the processor with a signature attached.
 */
export default function SetupCompletePage() {
  return (
    <div className="mx-auto max-w-2xl px-6 py-16">
      <h1 className="text-3xl font-semibold">Consent recorded</h1>
      <Card className="mt-6">
        <p className="text-sm text-ink-soft">
          Your seat appears in the portal shortly. Next: your household build,
          where your child&apos;s account is created.
        </p>
        <div className="mt-6">
          <ButtonLink href="/portal">Portal</ButtonLink>
        </div>
      </Card>
    </div>
  );
}
