import { Suspense } from "react";
import type { Provider } from "@supabase/supabase-js";

import { demoEnabled, enabledProviders } from "@/lib/auth/demo.mjs";
import { phoneEnabled } from "@/lib/auth/phone.mjs";
import { LoginForm } from "./login-form";

// Read per request: the demo flag and provider list are server-only settings.
export const dynamic = "force-dynamic";

export default function LoginPage() {
  return (
    <div className="flex flex-1 items-center justify-center px-6 py-12">
      <Suspense fallback={null}>
        <LoginForm
          demo={demoEnabled(process.env)}
          phone={phoneEnabled(process.env)}
          providers={enabledProviders(process.env) as Provider[]}
        />
      </Suspense>
    </div>
  );
}
