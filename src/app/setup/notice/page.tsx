import { NOTICE } from "@/lib/consent/notice";
import { NoticeForm } from "@/components/setup/notice-form";
import { ENROLLMENT_CLOSED, enrollmentOpen } from "@/lib/billing/enrollment";
import { Alert } from "@/components/ui";
import { ConsentDocumentView } from "@/components/consent-document";

// Read per request, so a build cannot freeze the enrollment state.
export const dynamic = "force-dynamic";

/** parental-consent.md §2 step 4: presented in full. No summary, no accordion. */
export default function NoticePage() {
  return (
    <ConsentDocumentView
      title="Before you consent"
      doc={NOTICE}
      footnote={`Notice version ${NOTICE.version}. We record which version you were shown, and when you acknowledged it.`}
    >
      {enrollmentOpen() ? null : <Alert>{ENROLLMENT_CLOSED}</Alert>}
      <NoticeForm />
    </ConsentDocumentView>
  );
}
