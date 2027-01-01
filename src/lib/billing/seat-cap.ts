/**
 * The cap can fill between checkout and the charge's webhook, and the seat
 * insert then fails. A retry can never succeed, so the charge is refunded and
 * consent refused; any other failure is left to fail loudly. Refund first: a
 * crash between the two replays safely on the refund's idempotency key.
 */
export async function refuseIfSeatCapFull(io: {
  capHit: () => Promise<number | null>;
  refund: () => Promise<unknown>;
  refuse: () => Promise<unknown>;
}): Promise<boolean> {
  if ((await io.capHit()) === null) return false;
  await io.refund();
  await io.refuse();
  return true;
}
