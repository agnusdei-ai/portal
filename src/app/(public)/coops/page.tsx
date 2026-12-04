import type { Metadata } from "next";

import { createClient } from "@/lib/supabase/server";
import { ButtonLink, Card } from "@/components/ui";
import { CoopDirectory } from "@/components/coops/directory";
import { resolveArea } from "@/lib/coop/areas.mjs";

export const metadata: Metadata = {
  title: "Homeschool co-op directory",
  description:
    "Find homeschool co-ops by state and region. Free to browse, no account needed.",
};

export default async function CoopsPage({
  searchParams,
}: {
  searchParams: Promise<{ state?: string; near?: string }>;
}) {
  const { state, near } = await searchParams;
  const area = near?.trim() ? resolveArea(near) : null;
  const supabase = await createClient();
  let q = supabase
    .from("coop_listings")
    .select(
      "id, name, state_code, region, description, meeting_day, meeting_area_lat, meeting_area_lng, meeting_area_radius_mi",
    )
    .eq("is_listed", true)
    .order("name");
  if (state) q = q.eq("state_code", state.toUpperCase());
  const { data } = await q;
  const coops = data ?? [];

  return (
    <div className="mx-auto max-w-5xl px-6 py-14">
      <h1 className="text-4xl font-semibold">Find a homeschool co-op</h1>
      <p className="mt-3 max-w-xl text-ink-soft">
        Explore co-ops that have chosen to be listed here. See their general
        meeting area, schedule, and what they offer. We do not publish member lists.
      </p>

      {/* Plain GET form: the ZIP or city is read once to order results and is stored nowhere. */}
      <form className="mt-8 flex flex-wrap items-center gap-3">
        {state && <input type="hidden" name="state" value={state} />}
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
          Find co-ops near this area
        </button>
        {near?.trim() && !area && (
          <p role="status" className="text-sm text-ink-soft">
            We don&apos;t have that ZIP or city yet, so the list stays in name order.
          </p>
        )}
      </form>

      {coops.length === 0 ? (
        <Card className="mt-8 text-sm text-ink-soft">
          No co-ops listed{state ? ` in ${state.toUpperCase()}` : ""} yet.
          Try another area or check back later.
        </Card>
      ) : (
        <CoopDirectory coops={coops} area={area} />
      )}

      <Card className="mt-10 flex flex-wrap items-center justify-between gap-4 p-6">
        <p className="max-w-md text-sm text-ink-soft">
          Lead a co-op? Learn how the directory works before getting started.
        </p>
        <ButtonLink href="/docs" variant="secondary">
          Learn more
        </ButtonLink>
      </Card>
    </div>
  );
}
