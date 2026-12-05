import Link from "next/link";

import { createClient } from "@/lib/supabase/server";
import { ButtonLink } from "@/components/ui";

export async function SiteHeader() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <header className="border-b border-rule bg-parchment">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-4 px-6 py-3 sm:gap-6">
        <Link href="/" aria-label="Agnus Dei Technologies home" className="inline-flex shrink-0 items-center gap-3 text-ink">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/agnus-dei-logo.webp" alt="" width={44} height={44} className="size-11 object-contain" />
          <span className="font-serif text-base leading-tight font-semibold tracking-[0.14em] sm:text-lg">
            AGNUS DEI
            <small className="block font-sans text-[0.57rem] font-semibold tracking-[0.3em] text-ink-faint">
              TECHNOLOGIES
            </small>
          </span>
        </Link>

        <nav aria-label="Main navigation" className="order-3 flex w-full flex-wrap items-center gap-x-5 gap-y-2 text-[0.8rem] font-semibold tracking-wide text-ink-soft sm:order-none sm:w-auto">
          <Link href="/exchange" className="hover:text-ink">
            Exchange
          </Link>
          {user ? (
            <Link href="/portal/inbox" className="hover:text-ink">
              Messages
            </Link>
          ) : null}
          <Link href="/coops" className="hover:text-ink">
            Co-ops
          </Link>
          <Link href="/curriculum" className="hover:text-ink">
            Curriculum
          </Link>
          <Link href="/docs" className="hover:text-ink">
            Help
          </Link>
        </nav>

        <div className="ml-auto flex items-center gap-3 text-sm">
          {user ? (
            <ButtonLink href="/portal" variant="secondary">
              My home
            </ButtonLink>
          ) : (
            <>
              <Link href="/login" className="text-ink-soft hover:text-ink">
                Sign in
              </Link>
              <ButtonLink href="/setup">Get started</ButtonLink>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
