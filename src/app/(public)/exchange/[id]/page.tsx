import { notFound } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { CATEGORIES } from "@/lib/exchange/schema";
import { ReplyForm } from "@/components/exchange/reply-form";
import { ReportForm } from "@/components/exchange/report-form";
import { closeListing } from "@/lib/exchange/close-action";
import { Button, ButtonLink, Card } from "@/components/ui";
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

      {listing.mine ? (
        <Card className="mt-10">
          <h2 className="font-medium">Your listing</h2>
          <p className="mt-1 text-sm text-ink-soft">
            Answer the people who wrote to you under Replies. Close the listing when
            it is done. A closed listing is no longer shown and takes no more replies.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <ButtonLink href="/portal/inbox" variant="secondary">
              Open your replies
            </ButtonLink>
            {listing.state === "active" ? (
              <form action={closeListing}>
                <input type="hidden" name="listing_id" value={listing.id} />
                <Button type="submit" variant="secondary">
                  Close this listing
                </Button>
              </form>
            ) : null}
          </div>
        </Card>
      ) : (
      <Card className="mt-10">
        <h2 className="font-medium">Ask about this listing</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Your reply appears in the Portal. Agnus Dei can read Exchange replies
          for safety and fraud reviews. They are not end-to-end encrypted.
          Please do not include sensitive or private contact details.
        </p>
        <div className="mt-4">
          {user ? (
            <ReplyForm listingId={listing.id} />
          ) : (
            <p className="text-sm text-ink-faint">
              Sign in with an eligible household account to reply. Browsing is free.
            </p>
          )}
        </div>
      </Card>

      )}

      {!listing.mine && user ? (
        <div className="mt-6">
          <ReportForm listingId={listing.id} />
        </div>
      ) : null}

      <p className="mt-6 text-xs text-ink-faint">
        Expires {new Date(listing.expires_at).toLocaleDateString()}.
      </p>
    </div>
  );
}
