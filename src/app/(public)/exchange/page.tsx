import type { Metadata } from "next";
import Link from "next/link";

import { createClient } from "@/lib/supabase/server";
import { CATEGORIES } from "@/lib/exchange/schema";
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

  const label = (v: string) => CATEGORIES.find((c) => c.value === v)?.label ?? v;

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 text-[0.9rem]">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule pb-2">
        <h1 className="text-xl font-semibold">Exchange</h1>
        <Link href="/exchange/new" className="text-link underline">
          post a listing
        </Link>
      </div>

      {posted ? (
        <p className="mt-3 bg-parchment-deep px-3 py-2">Your listing is live. It closes after 30 days.</p>
      ) : null}

      {/* Plain GET form: the ZIP or city only narrows this one response and is stored nowhere. */}
      <form className="mt-3 flex flex-wrap items-center gap-2">
        {isCategory(category) && <input type="hidden" name="category" value={category} />}
        <input
          name="near"
          defaultValue={near}
          maxLength={40}
          placeholder="ZIP or city"
          aria-label="ZIP code or city"
          className="w-40 rounded-sm bg-white px-2 py-1 ring-1 ring-rule"
        />
        <button type="submit" className="rounded-sm bg-parchment-deep px-3 py-1 ring-1 ring-rule hover:bg-white">
          search
        </button>
        {area && (
          <span role="status" className="text-ink-soft">
            near {area.label} ·{" "}
            <a href={isCategory(category) ? `/exchange?category=${category}` : "/exchange"} className="text-link underline">
              all areas
            </a>
          </span>
        )}
        {asked && !area && (
          <span role="status" className="text-ink-soft">
            {choices.length > 0 ? (
              <>
                which one?{" "}
                {choices.map((c) => (
                  <a key={c} href={`/exchange?near=${encodeURIComponent(c)}`} className="mr-2 text-link underline">
                    {c}
                  </a>
                ))}
              </>
            ) : (
              "Not a known ZIP or city, so all areas are shown."
            )}
          </span>
        )}
      </form>

      <div className="mt-4 grid gap-6 md:grid-cols-[11rem_1fr]">
        <nav aria-label="Filter by category">
          <ul className="flex flex-wrap gap-x-4 gap-y-1 md:block md:space-y-1">
            <Cat href={withNear("")} label="all" active={!category} />
            {CATEGORIES.map((c) => (
              <Cat key={c.value} href={withNear(`category=${c.value}`)} label={c.label.toLowerCase()} active={category === c.value} />
            ))}
          </ul>
        </nav>

        {listings.length === 0 ? (
          <p className="text-ink-soft">Nothing here{area ? ` near ${area.label}` : ""}.</p>
        ) : (
          <ul>
            {listings.map((l) => (
              <li key={l.id} className="flex gap-3 border-b border-rule/60 py-1 leading-snug">
                <span className="w-14 shrink-0 text-ink-faint">
                  {new Date(l.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}
                </span>
                <span className="min-w-0">
                  <Link href={`/exchange/${l.id}`} className="text-link hover:underline">
                    {l.title}
                  </Link>{" "}
                  <span className="text-ink-faint">
                    ({l.region}, {l.state_code}) · {label(l.category)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <p className="mt-8 border-t border-rule pt-2 text-xs text-ink-faint">
        Meet in public. Keep children&apos;s names and private details out of listings. Adults only; no
        childcare, tutoring, or rides.
      </p>
    </div>
  );
}

function isCategory(value: string | undefined): value is ListingCategory {
  return CATEGORIES.some((c) => c.value === value);
}

function Cat({ href, label, active }: { href: string; label: string; active: boolean }) {
  return (
    <li>
      <a href={href} className={active ? "font-semibold text-ink" : "text-link hover:underline"}>
        {label}
      </a>
    </li>
  );
}
