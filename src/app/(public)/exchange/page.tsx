import type { Metadata } from "next";
import Link from "next/link";

import { createClient } from "@/lib/supabase/server";
import { CATEGORIES } from "@/lib/exchange/schema";
import { ButtonLink, Card } from "@/components/ui";
import type { ListingCategory, ListingView } from "@/lib/types";
import { areaChoices, nearbyCities, resolveArea } from "@/lib/coop/areas.mjs";

export const metadata: Metadata = {
  title: "Share and exchange homeschool materials",
  description:
    "Homeschool materials, co-op openings and classes, offered by households near you. Free to browse.",
};

export default async function ExchangePage({
  searchParams,
}: {
  searchParams: Promise<{ state?: string; category?: string; posted?: string; near?: string }>;
}) {
  const { state, category, posted, near } = await searchParams;
  const asked = near?.trim();
  const area = asked ? resolveArea(asked) : null;
  const choices = asked && !area ? areaChoices(asked) : [];
  const supabase = await createClient();

  let query = supabase
    .from("listings_v")
    .select("*")
    .eq("state", "active")
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(60);

  if (state) query = query.eq("state_code", state.toUpperCase());
  if (isCategory(category)) query = query.eq("category", category);
  // Regions are free text, so match the area's city and the cities around it. The
  // names come from our own table (letters, spaces, . ' - only), so they carry
  // no LIKE wildcards and need only the quotes PostgREST wants in a list.
  if (area) query = query.or(nearbyCities(area).map((c) => `region.ilike."${c}"`).join(","));

  const { data } = await query;
  const withNear = (extra: string) => {
    const p = new URLSearchParams(extra);
    if (asked) p.set("near", asked);
    const qs = p.toString();
    return qs ? `/exchange?${qs}` : "/exchange";
  };
  const listings = (data ?? []) as ListingView[];

  return (
    <div className="mx-auto max-w-5xl px-6 py-14">
      <h1 className="text-4xl font-semibold">Share, swap, and find what you need</h1>
      <p className="mt-3 max-w-xl text-ink-soft">
        Browse books, supplies, classes, and co-op openings shared by other adults.
        Looking around is free. You and the other person arrange any handover.
      </p>

      {posted ? (
        <Card className="mt-6 border-emerald-200 bg-emerald-50">
          <p className="text-sm text-emerald-900">
            Your listing is live. It will close automatically after 30 days.
          </p>
        </Card>
      ) : null}

      {/* Plain GET form: the ZIP or city only narrows this one response and is stored nowhere. */}
      <form className="mt-8 flex flex-wrap items-center gap-3">
        {isCategory(category) && <input type="hidden" name="category" value={category} />}
        <input
          name="near"
          defaultValue={near}
          maxLength={40}
          placeholder="ZIP or city"
          aria-label="ZIP code or city"
          className="rounded-md bg-white px-3 py-2 text-sm text-ink ring-1 ring-rule"
        />
        <button
          type="submit"
          className="inline-flex items-center justify-center rounded-md px-4 py-2 text-sm font-medium ring-1 ring-rule bg-white text-ink hover:bg-parchment-deep"
        >
          Show listings in this area
        </button>
        {area && (
          <p role="status" className="text-sm text-ink-soft">
            Showing listings in and around {area.label}.{" "}
            <a href={isCategory(category) ? `/exchange?category=${category}` : "/exchange"} className="underline">Show all areas</a>
          </p>
        )}
        {asked && !area && (
          <p role="status" className="text-sm text-ink-soft">
            {choices.length > 0 ? (
              <>
                Which one?{" "}
                {choices.map((c) => (
                  <a key={c} href={`/exchange?near=${encodeURIComponent(c)}`} className="mr-2 underline">
                    {c}
                  </a>
                ))}
              </>
            ) : (
              "We don't recognise that ZIP or city, so every area is shown. Try a five-digit ZIP, or a city and state like Austin, TX."
            )}
          </p>
        )}
      </form>

      <nav className="mt-6 flex flex-wrap gap-2" aria-label="Filter by category">
        <Chip href={withNear("")} label="All" active={!category} />
        {CATEGORIES.map((c) => (
          <Chip
            key={c.value}
            href={withNear(`category=${c.value}`)}
            label={c.label}
            active={category === c.value}
          />
        ))}
      </nav>

      {listings.length === 0 ? (
        <Card className="mt-8 text-sm text-ink-soft">
          Nothing here just yet{area ? ` in or around ${area.label}` : ""}. Try another category
          {area ? " or area" : ""}, or check back later.
        </Card>
      ) : (
        <ul className="mt-8 grid gap-4 md:grid-cols-2">
          {listings.map((l) => (
            <li key={l.id}>
              <Card className="h-full">
                <Link href={`/exchange/${l.id}`} className="font-medium hover:underline">
                  {l.title}
                </Link>
                <p className="mt-1 text-xs text-ink-faint">
                  {CATEGORIES.find((c) => c.value === l.category)?.label} ·{" "}
                  {l.region}, {l.state_code}
                </p>
                <p className="mt-3 line-clamp-3 text-sm text-ink-soft">{l.body}</p>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <Card className="mt-10 flex flex-wrap items-center justify-between gap-4 p-6">
        <div className="max-w-md">
          <p className="text-sm font-medium text-ink">A note about meeting up</p>
          <p className="mt-1 text-sm text-ink-soft">
            Arrange handovers in a public place. Leave children&apos;s names and private
            details out of listings. This adults-only exchange does not arrange
            childcare, private tutoring, or rides.
          </p>
        </div>
        <ButtonLink href="/exchange/new" variant="secondary">
          Post a listing
        </ButtonLink>
      </Card>
    </div>
  );
}

function isCategory(value: string | undefined): value is ListingCategory {
  return CATEGORIES.some((c) => c.value === value);
}

function Chip({ href, label, active }: { href: string; label: string; active: boolean }) {
  return (
    <a
      href={href}
      className={`rounded-full px-3 py-1 text-sm ring-1 ring-inset transition-colors ${
        active
          ? "bg-brand text-white ring-brand"
          : "bg-white text-ink-soft ring-rule hover:bg-parchment-deep"
      }`}
    >
      {label}
    </a>
  );
}
