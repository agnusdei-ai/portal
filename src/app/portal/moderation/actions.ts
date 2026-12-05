"use server";

import { revalidatePath } from "next/cache";

import { createAdminClient } from "@/lib/abuse/admin";
import { moderatorId } from "@/lib/moderation/guard";

/**
 * Closes an open report: dismiss it, or remove the listing and close every open
 * report on that listing. Moderators only; the decision is recorded with who made it.
 */
export async function resolveReport(formData: FormData): Promise<void> {
  const moderator = await moderatorId();
  if (!moderator) return;

  const reportId = String(formData.get("report_id") ?? "");
  const decision = String(formData.get("decision") ?? "");
  if (!reportId || (decision !== "dismiss" && decision !== "remove")) return;

  const admin = createAdminClient();
  const { data: report } = await admin
    .from("listing_reports")
    .select("id, listing_id, resolved_at")
    .eq("id", reportId)
    .maybeSingle();
  if (!report || report.resolved_at) return;

  const now = new Date().toISOString();
  if (decision === "remove") {
    await admin.from("listings").update({ state: "removed" }).eq("id", report.listing_id);
    await admin
      .from("listing_reports")
      .update({ resolved_at: now, resolved_by: moderator, resolution: "listing_removed" })
      .eq("listing_id", report.listing_id)
      .is("resolved_at", null);
  } else {
    await admin
      .from("listing_reports")
      .update({ resolved_at: now, resolved_by: moderator, resolution: "dismissed" })
      .eq("id", reportId)
      .is("resolved_at", null);
  }

  revalidatePath("/portal/moderation");
}
