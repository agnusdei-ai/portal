/** The one place that says whether seat checkout is open: a Price is configured. */
export function seatPriceId(): string | undefined {
  return process.env.STRIPE_SEAT_PRICE_ID || undefined;
}

export function formatSeatPrice(unitAmount: number, currency: string): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(
    unitAmount / 100,
  );
}
