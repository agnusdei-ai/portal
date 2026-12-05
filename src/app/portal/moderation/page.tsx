import { notFound } from "next/navigation";

import { createAdminClient } from "@/lib/abuse/admin";
import { moderatorId } from "@/lib/moderation/guard";
import { Button, Card } from "@/components/ui";
import { resolveReport } from "./actions";

export const dynamic = "force-dynamic";

export default async function ModerationPage() {
  // Not signed in, or not a moderator: the page does not exist for them.
  if (!(await moderatorId())) notFound();

  const admin = createAdminClient();
  const { data: reports } = await admin
    .from("listing_reports")
    .select("id, listing_id, reason, created_at")
    .is("resolved_at", null)
    .order("created_at");

  const listingIds = [...new Set((reports ?? []).map((r) => r.listing_id))];
  const { data: listings } = listingIds.length
    ? await admin.from("listings").select("id, title, body, state").in("id", listingIds)
    : { data: [] };
  const byId = new Map((listings ?? []).map((l) => [l.id, l]));

  return (
    <div className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-3xl">Reports</h1>
      <p className="mt-2 text-sm text-ink-soft">
        Open reports on Exchange listings. Dismissing keeps the listing. Removing hides it and
        closes every open report on it. Each decision is recorded with your account.
      </p>

      {(reports ?? []).length === 0 ? (
        <Card className="mt-8 text-sm text-ink-soft">No open reports.</Card>
      ) : (
        <ul className="mt-8 space-y-4">
          {(reports ?? []).map((r) => {
            const l = byId.get(r.listing_id);
            return (
              <li key={r.id}>
                <Card>
                  <p className="font-medium">{l?.title ?? "Listing no longer available"}</p>
                  {l ? <p className="mt-1 line-clamp-3 text-sm text-ink-soft">{l.body}</p> : null}
                  <p className="mt-3 text-sm">
                    <span className="text-ink-faint">Reported: </span>
                    {r.reason}
                  </p>
                  <form action={resolveReport} className="mt-4 flex gap-2">
                    <input type="hidden" name="report_id" value={r.id} />
                    <Button type="submit" name="decision" value="dismiss" variant="secondary">
                      Dismiss
                    </Button>
                    <Button type="submit" name="decision" value="remove">
                      Remove listing
                    </Button>
                  </form>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
