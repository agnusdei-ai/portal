import { redirect } from "next/navigation";

import { PhoneAdd } from "@/components/auth/PhoneAdd";
import { demoEnabled } from "@/lib/auth/demo.mjs";
import { phoneEnabled } from "@/lib/auth/phone.mjs";
import { TotpEnroll } from "@/components/auth/TotpEnroll";
import { createClient } from "@/lib/supabase/server";
import { Card } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/portal/settings");

  const { data: factors } = await supabase.auth.mfa.listFactors();
  const enrolled = (factors?.all ?? []).some(
    (f) => f.factor_type === "totp" && f.status === "verified",
  );

  return (
    <div className="mx-auto max-w-4xl px-6 py-12">
      <h1 className="text-3xl font-semibold">Settings</h1>

      {phoneEnabled(process.env) && !demoEnabled(process.env) ? (
        <>
          <h2 className="mt-10 text-lg font-medium">Phone</h2>
          <p className="mt-1 max-w-xl text-sm text-ink-soft">
            Add your mobile number to sign in with a six-digit PIN texted to it.
          </p>
          <Card className="mt-4">
            <PhoneAdd current={user.phone ? user.phone.slice(-4) : null} />
          </Card>
        </>
      ) : null}

      <h2 className="mt-10 text-lg font-medium">Your data</h2>
      <p className="mt-1 max-w-xl text-sm text-ink-soft">
        Download what we hold about you: your account, listings, replies you sent, bookmarks and
        consent records.
      </p>
      <p className="mt-3 text-sm">
        <a href="/portal/settings/export" className="text-link underline">
          Download my data (JSON)
        </a>
      </p>

      <h2 className="mt-10 text-lg font-medium">Extra sign-in security</h2>
      <p className="mt-1 max-w-xl text-sm text-ink-soft">
        Use an authenticator app for an extra check when you sign in.
        Once enabled, you will need its six-digit code for protected Exchange actions.
      </p>
      <Card className="mt-4">
        <TotpEnroll initiallyEnrolled={enrolled} />
      </Card>
    </div>
  );
}
