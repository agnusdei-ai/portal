import { test } from "node:test";
import assert from "node:assert/strict";

import { formatSeatPrice, seatPriceId } from "@/lib/billing/seat-offer";

// Checkout is closed until the owner configures a Price. The consent page and the
// checkout action both ask this one function, so neither can disagree.
test("seat checkout is closed when no Price is configured, even if the variable is empty", () => {
  const saved = process.env.STRIPE_SEAT_PRICE_ID;
  try {
    delete process.env.STRIPE_SEAT_PRICE_ID;
    assert.equal(seatPriceId(), undefined);
    process.env.STRIPE_SEAT_PRICE_ID = "";
    assert.equal(seatPriceId(), undefined);
    process.env.STRIPE_SEAT_PRICE_ID = "price_x";
    assert.equal(seatPriceId(), "price_x");
  } finally {
    if (saved === undefined) delete process.env.STRIPE_SEAT_PRICE_ID;
    else process.env.STRIPE_SEAT_PRICE_ID = saved;
  }
});

test("the seat price is shown in US dollars from minor units", () => {
  assert.equal(formatSeatPrice(1234, "usd"), "$12.34");
});
