import { ButtonLink, Card } from "@/components/ui";

/**
 * compliance/parental-consent.md §2 step 2: an indication of thirteen or above
 * proceeds to ordinary self-run setup, and that document does not apply. Setup
 * for an adult happens in the client, not here, because the portal exists for
 * the licence and the consent ceremony rather than for account creation.
 */
export default function AdultSetupPage() {
  return (
    <div className="mx-auto max-w-2xl px-6 py-16">
      <h1 className="text-3xl font-semibold">Your own account</h1>
      <Card className="mt-6">
        <p className="text-sm text-ink-soft">
          Created in the app. No consent step. A household licence is bought in
          the portal.
        </p>
        <div className="mt-6 flex gap-3">
          <ButtonLink href="/portal">Portal</ButtonLink>
          <ButtonLink href="/" variant="secondary">
            Back
          </ButtonLink>
        </div>
      </Card>
    </div>
  );
}
