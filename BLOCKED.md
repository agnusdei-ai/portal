# Open item: earlier names outside this code

Before migration 0013, the setup form took a child's name, and checkout sent a seat name to Stripe
(product name, consent text). This code cannot scrub what it does not hold:

- Stripe history: product names and consent text on checkout sessions already created, and the
  receipts and dashboard entries built from them, still carry any earlier name. Only a manual
  action in Stripe, decided by the owner, can change that.
- Backups and write-ahead logs of the database still hold the old `child_account_name` values
  until they age out under the retention schedule.

Migration 0013 overwrites the live rows. It does not, and cannot, reach either of the above.
