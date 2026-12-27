# Exact-unit finance reporting and CSV

Construct `createFinanceReportingService(createFinanceReportingRepository(pool))`.
No schema migration, new costs, provider calls, payment or refund actions are made.
Admin methods `adminReport({principal,tenantId?,from?,to?,limit?})` and `adminCsv(...)`
require an actual central admin session with billing.read and current active database
super_admin/administrator/finance_manager role. Customer methods
`customerReport({tenantId,userId,from?,to?,limit?})` and `customerCsv(...)` must derive
tenant/user from the server-verified session; the database rechecks active customer
(account owner) membership. Delegated channel_manager may not read whole account finances.
Do not accept tenant/user identity from customer JSON. All routes need same-origin HTTPS
and authenticated session; return CSV as attachment with no-store, nosniff.

Window: UTC ISO timestamp ending Z or YYYY-MM-DD (midnight UTC), inclusive start and
exclusive end, maximum 366 days and no future end. Default end is now, start 30 days
before end. `limit` is 1–200 preview rows, default 100. Current subscription counts are
as-of report time, not historical cohort. Admin may scope one tenant; AI global aggregation
iterates each tenant's transaction-local RLS context under a regular NOBYPASSRLS role.
If tenant count exceeds the configured cap (default 500), require one-tenant filter,
never present a silently partial global aggregate. Repeatable-read transaction keeps
all sections consistent. Financial tables use explicit tenant predicates.

Report shape: `{window:{from,to,asOf},scope:{tenantId},receipts,subscriptions,ai,ledger}`.
Money/tokens/counts are decimal strings, avoiding IEEE-754 rounding. Labels and meanings:

* `receipts.confirmedReceivedXtr`: **Confirmed Stars received (XTR)** — actual stored
  successful receipts by paid_at in window; includes charges refunded later.
* `receipts.confirmedRefundedXtr`: **Confirmed Stars refunded (XTR)** — actual confirmed
  refunds by refunded_at in window, independently of original receipt date.
* `receipts.netConfirmedXtr`: **Net confirmed Stars movement (XTR)** — received minus
  refunded in the window, may be negative. Not MRR, fiat proceeds, tax or profit.
* `confirmedReceiptCount` / `confirmedRefundCount`: actual event counts.
* `subscriptions.active/expired/scheduled/revoked/refunded/inconsistent`: counts of real
  purchased terms as of now; refunded and revoked distinct. A refunded payment without
  matching revocation or amount/currency mismatch is inconsistent, not active.
* `ai.chargedMicrousd`: **Known AI metered charges (microUSD)** — internal known usage ledger
  for reservations in charged state; not an external provider statement.
* `ai.uncertainMicrousd`: **Uncertain AI maximum exposure (microUSD)** — pessimistic
  uncertain reservations, NOT confirmed actual charges.
* `ai.reservedMicrousd`: **Outstanding reserved AI maximum (microUSD)** — pending reservations,
  NOT charges. These three units are separate, never added into XTR or treated as profit.
  AI cohort is reservation created_at in window (`ai.cohort`); display charged/uncertain/
  reserved tokens and counts separately; releasedCount and tenantCount are actual counts.
* `ledger.items`: actual receipt/refund events; `eventType,eventAt,tenantId,orderId,planId,
  planVersionId,planName,amountXtr` (signed integer XTR). Purchased order snapshot and version,
  not latest plan pricing. No provider charge IDs or payer identifiers. `ledger.truncated`
  explicitly indicates limited preview.

CSV returns `{csv,filename,contentType,rowCount,window,scope}`. Contains actual ledger
events only, not inferred revenues. Default max 500 rows; if more rows match, fail
EXPORT_ROW_LIMIT and require narrower date range, not a silently incomplete export.
Text cells are quoted and formula-risk prefixes neutralized; numeric signed XTR fields
are strictly validated decimal integers. Never embed raw CSV in HTML.

No recurring revenue number is invented because purchases are one-time Stars terms,
not verified auto-renewing fiat contracts. No FX rate, payout amount, or profit is inferred.
Synthetic database fixtures are tests only and must never be seeded into production.
