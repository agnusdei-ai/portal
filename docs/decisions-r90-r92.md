# Decisions needed: R90–R92

None of these is approved. Each has a recommendation and its tradeoff. Hosted data today: 3 demo accounts, 8 listings, 0 replies, 0 reports, so there is no traffic to size anything against.

| # | Decision | Recommendation | Tradeoff |
|---|---|---|---|
| 1 | **Recipient cap** (replies one account may receive per hour, across all senders). Stored in `app_limits.reply_recipient_per_hour`; changing it is a one-row update, not a migration. Proposed: **100**. The per-sender cap is 60. | Approve 100 as a starting value and review it after two weeks of real traffic. | Lower (e.g. 30) stops a pile-on or spam wave sooner but can lock out genuine buyers on a popular listing. Higher weakens the protection. No data yet, so any value is a guess. |
| 2 | **Reporting window for closed listings** (how long after a listing closes it can still be reported). Today: **none**. | Decide it together with #4, not alone. Until then keep no window. | No window: a listing can be reported long after it closed, and any report pins it against purge. A short window (e.g. 30 or 90 days) bounds that but loses late-found fraud. |
| 3 | **Who may report a closed listing.** Proposed: **only an account that replied on it**. | Approve "replier only". | Any signed-in account is wider, yet cannot see a closed listing, so it adds little. The author reporting their own closed listing is refused (harmless). |
| 4 | **R92 retention windows** for removed, expired and reported listings, and for dismissed and resolved reports. Today: kept forever, and any report pins a listing. | Not mine to set: needs your legal input (R51). Deletion stays unchanged until you give the windows. | Long retention helps abuse investigations and disputes but holds more member data. Short retention shrinks that but loses evidence. A dismissed report pinning a listing forever is the clearest thing to change. |
| 5 | **Require the current waiver version in the database** (today only the app checks). | Leave it app-only for now. | Database enforcement closes a bypass for a hand-written request, but blocks every account on an older version until it re-accepts. |

Answer by number; anything you do not answer stays as it is today.
