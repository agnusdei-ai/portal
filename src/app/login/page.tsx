import { Suspense } from "react";
import type { Provider } from "@supabase/supabase-js";

import { demoEnabled, enabledProviders } from "@/lib/auth/demo.mjs";
import { LoginForm } from "./login-form";

// Read per request: the demo flag and provider list are server-only settings.
export const dynamic = "force-dynamic";

export default function LoginPage() {
  return (
    <div className="flex min-h-screen items-center justify-center px-6">
      <Suspense fallback={null}>
        <LoginForm
          demo={demoEnabled(process.env)}
          providers={enabledProviders(process.env) as Provider[]}
        />
      </Suspense>
    </div>
  );
}
