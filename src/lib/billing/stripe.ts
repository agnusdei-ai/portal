import "server-only";

import Stripe from "stripe";

let client: Stripe | null = null;

export function stripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
  client ??= new Stripe(key, { apiVersion: "2026-10-28.endive" });
  return client;
}

/**
 * One seat, in the smallest currency unit. The price is contract data
 * (DECISIONS.md), so it is configured and never defaulted. It must be non-zero:
 * see checkout.ts.
 */
export function seatPrice(): number {
  const amount = Number(process.env.SEAT_PRICE_MINOR);
  if (!Number.isInteger(amount) || amount <= 0) throw new Error("SEAT_PRICE_MINOR is not set");
  return amount;
}
export const SEAT_CURRENCY = process.env.SEAT_CURRENCY ?? "usd";

export { instrumentEstablishesParent } from "@/lib/billing/instrument";
