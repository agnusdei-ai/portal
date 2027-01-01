import { notFound } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { CATEGORIES } from "@/lib/exchange/schema";
import { ReplyForm } from "@/components/exchange/reply-form";
import { ReportForm } from "@/components/exchange/report-form";
import { Card } from "@/components/ui";
import type { ListingView } from "@/lib/types";

export default async function ListingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();

  const { data } = await supabase.from("listings_v").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const listing = data as ListingView;

  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <div className="mx-auto max-w-2xl px-6 py-14">
      <p className="text-xs text-ink-faint">
        {CATEGORIES.find((c) => c.value === listing.category)?.label} ·{" "}
        {listing.region}, {listing.state_code}
      </p>
      <h1 className="mt-2 text-3xl font-semibold">{listing.title}</h1>
      <p className="mt-6 leading-relaxed whitespace-pre-wrap text-ink-soft">
        {listing.body}
      </p>

      <Card className="mt-10">
        <h2 className="font-medium">Ask about this listing</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Your reply appears in the Portal. Agnus Dei can read Exchange replies
          for safety and fraud reviews. They are not end-to-end encrypted.
          Please do not include sensitive or private contact details.
        </p>
        <div className="mt-4">
          {listing.mine ? (
            <p className="text-sm text-ink-faint">This is your listing. Answer its replies under Replies.</p>
          ) : user ? (
            <ReplyForm listingId={listing.id} />
          ) : (
            <p className="text-sm text-ink-faint">
              Sign in with an eligible household account to reply. Browsing is free.
            </p>
          )}
        </div>
      </Card>

      <div className="mt-6 flex flex-wrap items-start justify-between gap-4">
        <p className="text-xs text-ink-faint">
          Expires {new Date(listing.expires_at).toLocaleDateString()}.
        </p>
        <ReportForm listingId={listing.id} what="listing" />
      </div>
    </div>
  );
}
