/** Enrollment is open only once the owner configures a Stripe Price. No price, no sale. */
export const enrollmentOpen = () => Boolean(process.env.STRIPE_SEAT_PRICE_ID);

export const ENROLLMENT_CLOSED = "Enrollment is closed. No payment is requested and no account is created.";
