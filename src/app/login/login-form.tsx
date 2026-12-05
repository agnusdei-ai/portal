"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { createClient } from "@/lib/supabase/client";
import { Alert, Button, Card, Field, Input } from "@/components/ui";
import type { Provider } from "@supabase/supabase-js";
import { demoSignIn } from "./demo-actions";
import { PhoneForm } from "./phone-form";
import { ProviderIcon } from "./provider-icons";
import { DEMO_ACCOUNTS, DEMO_PHONE } from "@/lib/auth/demo.mjs";

/** Supabase's Microsoft entry point is the `azure` provider. */
const PROVIDERS: { id: Provider; label: string }[] = [
  { id: "google", label: "Continue with Google" },
  { id: "azure", label: "Continue with Microsoft" },
  { id: "github", label: "Continue with GitHub" },
];

export type LoginOptions = { demo: boolean; phone: boolean; providers: Provider[] };

export function LoginForm({ demo, phone, providers }: LoginOptions) {
  const params = useSearchParams();
  const next = params.get("next") ?? "/portal";
  const isSignup = params.get("mode") === "signup";
  const expired = params.get("expired") === "1";
  const callbackError = params.get("error");

  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(
    callbackError && demo
      ? "Sign-in failed. Try again."
      : callbackError ? "That sign-in link has expired or was already used. Start again." : null,
  );

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setStatus("sending");
    setError(null);

    const supabase = createClient();
    const origin =
      process.env.NEXT_PUBLIC_SITE_URL ?? (typeof window !== "undefined" ? window.location.origin : "");

    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}`,
      },
    });

    if (error) {
      setError(error.message);
      setStatus("idle");
      return;
    }
    setStatus("sent");
  }

  async function signInWith(provider: Provider) {
    setError(null);
    const supabase = createClient();
    const origin =
      process.env.NEXT_PUBLIC_SITE_URL ?? (typeof window !== "undefined" ? window.location.origin : "");

    // The callback route exchanges the PKCE code, routes an enrolled factor
    // to the challenge, and only then continues to `next`.
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}`,
      },
    });
    if (error) setError(error.message);
  }

  return (
    <Card className="w-full max-w-sm p-8">
      <h1 className="text-2xl font-semibold">
        {isSignup ? "Get started" : "Sign in"}
      </h1>
      <p className="mt-2 text-sm text-ink-soft">
        {status === "sent"
          ? "Check your email for a one-time sign-in link."
          : phone && demo
            ? "Demo. Nothing is texted and no number is stored."
          : phone
            ? "We'll text a six-digit PIN to your phone. There is no password."
            : demo
              ? "Demo. Pick a sample account."
              : "We'll email you a sign-in link. There is no password."}
      </p>

      {expired && status !== "sent" ? (
        <div className="mt-4">
          <Alert>
            You were signed out after a period of inactivity. This is deliberate:
            the portal reaches an adults-only space, so it does not stay open.
          </Alert>
        </div>
      ) : null}

      {phone && demo ? (
        <p className="mt-4 text-xs text-ink-soft">
          Test number {DEMO_PHONE.display}, PIN {DEMO_PHONE.pin}. Real numbers are not accepted.
        </p>
      ) : null}
      {phone ? <PhoneForm next={next} prefill={demo ? DEMO_PHONE.display : undefined} /> : null}

      {demo && phone ? <p className="mt-6 text-xs text-ink-faint">Or try a demo account:</p> : null}
      {demo ? (
        <form action={demoSignIn} className={phone ? "mt-2 space-y-2" : "mt-6 space-y-2"}>
          {error ? <Alert>{error}</Alert> : null}
          {DEMO_ACCOUNTS.map((a) => (
            <Button key={a.key} type="submit" name="account" value={a.key} variant="secondary" className="w-full">
              {a.label}
            </Button>
          ))}
        </form>
      ) : null}

      {!demo && !phone && status !== "sent" ? (
        <>
          <form onSubmit={onSubmit} className="mt-6 space-y-4">
            {error ? <Alert>{error}</Alert> : null}
            <Field label="Email">
              <Input
                type="email"
                name="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </Field>
            <Button type="submit" className="w-full" disabled={status === "sending"}>
              {status === "sending" ? "Sending…" : "Email me a link"}
            </Button>
          </form>

          {providers.length > 0 ? (
          <div className="mt-6">
            <div className="flex items-center gap-3 text-xs text-ink-faint">
              <span className="h-px flex-1 bg-rule" />
              or continue with
              <span className="h-px flex-1 bg-rule" />
            </div>
            <div className="mt-3 space-y-2">
              {PROVIDERS.filter((p) => providers.includes(p.id)).map((p) => (
                <Button
                  key={p.id}
                  variant="secondary"
                  className="w-full"
                  onClick={() => signInWith(p.id)}
                >
                  <ProviderIcon id={p.id} />
                  {p.label}
                </Button>
              ))}
            </div>
          </div>
          ) : null}
        </>
      ) : null}

      <p className="mt-6 text-xs text-ink-faint">
        Browsing{" "}
        <Link href="/curriculum" className="underline">
          curriculum
        </Link>{" "}
        and{" "}
        <Link href="/coops" className="underline">
          co-ops
        </Link>{" "}
        never requires an account.
      </p>
    </Card>
  );
}
