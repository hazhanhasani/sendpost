# Initial SendPost Subscription price proposal (2026-12-27)

The initial catalog is an **inactive, editable, 30-day standalone web draft**. No sales,
provider calls, new paid services, or Stars conversion are authorized by seeding. An
authenticated active super-admin explicitly invokes the setup; it only creates missing
plan IDs and uses the ordinary immutable BluePal pricebook setter. Existing plans,
versions and prices are not overwritten. If a separate price write fails, the inactive
draft is reported as pricePending and its price must be set by the owner. Every change
to entitlements creates a new plan version; BluePal prices are versioned separately.
A new plan version requires an explicit BluePal price. Stars prices are independent;
a null XTR amount and currency explicitly means Stars checkout unavailable.

| Plan | 30-day toman | Channels | Total posts/day across all channels | Text AI cap USD/term | Text AI budget toman | Illustrative hosting/support allowance toman | Payment/expense buffer (assumed) | Illustrative contribution toman |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Basic |119,000|1|3|0.10|31,000|20,000|9,000|59,000|
| Plus |249,000|2|6|0.25|77,500|40,000|9,960|121,540|
| Pro |579,000|5|12|0.60|186,000|80,000|23,160|289,840|
| Business |1,099,000|8|20|1.15|356,500|150,000|43,960|548,540|

These are illustrative contributions, **not guaranteed profits or confirmed
fees**. The reserve is the larger of 4% of price and 9,000 toman, as a planning
assumption, not a quoted gateway charge. Public blupal.top tariff statements
(as checked 2026-12-28) conflict: one section advertises 2% capped at 35,000
toman, the pricing section 3%, and the FAQ a fixed 9,000 toman. Do not treat
any one as the applicable merchant fee without actual account terms.
The current cap is enforced across the purchased term as well as against
the monthly limit by the AI reservation ledger. Planning FX is 310,000
toman/USD, not an actual settlement rate. Full 30-day VPS cost is the configured hourly rate multiplied by 720;
the actual rate and allocation remain private owner settings. The fixed
hosting/support allowances above are not VPS invoices or allocations.
Use the owner economics panel to model the current saved plan prices,
server allocation, hypothetical mixed customer counts, per-order support,
fee/expense buffer and shared minimum AI package. This local scenario
does not change prices, entitlements, sales or billing records and is not
a forecast of actual revenue. Reconcile actual merchant fees, taxes,
refunds, FX, provider/package and hosting costs before live sales.

Official FreeModel Starter reference: https://freemodel.in/models and
https://freemodel.in/docs/pricing-and-tokens. Per million input/output tokens:
Luna $0.0497/$0.199, Haiku $0.0745/$0.0745, Astra $0.199/$0.993,
Sonnet $0.621/$3.10. Luna and Haiku proposed for Basic/Plus, Astra also for Pro/Business;
no unbounded premium fallback. Model IDs are candidate IDs from existing project,
are seeded disabled if catalog empty, with advertised rates (not verified); require real catalog, current prices, independent writer/editor readiness and verified
scope before activation. Text quota/budget ceilings can run out before word/post caps.
User-provided media is subject to file and tenant storage limits; no arbitrary
external media acquisition or copyrighted music is included.

Generated images are **not included/enabled at launch**: Springboard estimate only,
Sunburst $0.0018 per image (separate balance). Future image quotas, if separately
implemented, tested and budgeted: Basic 10/mo ($0.018; 5,580 toman), Plus 30/mo ($0.054;
16,740), Pro 60/mo ($0.108; 33,480), Business 100/mo ($0.18; 55,800). Estimated
remaining contribution after future image provision: 53,420 / 104,800 / 256,360 /
492,740 toman. Do not promise AI-generated video, external music or untested features.
No generation spends made here.

Current provider: https://blupal.top/documentation; public tariff: https://blupal.top/landing/.
The invoice API takes integer rial, not toman. The editable web price is in toman;
convert to rial (multiply by 10) exactly once. Provider final amounts include
a 0–999 rial matching adjustment, not a disclosed merchant fee. Independent web
checkout only. Telegram digital service orders inside Telegram must use Stars;
no generated XTR conversion or external-checkout link in Telegram.

Commercial gate: https://freemodel.in/terms (as checked 2026-12-27) restricts resale
of access/credential sharing and services mainly repackaging FreeModel. Obtain written
confirmation that this independent managed editorial service is permitted before sale.
Never expose provider keys, directly resell API/model access or bypass regional,
quota or rate limits. Merchant approval, secure dedicated bot/model credentials,
production test and actual fee/cost verification required before activating plans.

Operator-only initial seed (after migrations, verified backup, empty commercial database):

`node saas/billing/seed-launch-plans.js --confirm-empty-catalog` with migration-owner DATABASE_URL. All rows inactive; empty-plan/customer/receipt and disabled-flag checks are inside a locked transaction, and system audit identifies the operation without fabricated MFA identity. Model candidates only inserted if catalog empty, disabled, no inference or credential calls. Existing model rows preserved. Subsequent owner edits are via normal MFA panel.
