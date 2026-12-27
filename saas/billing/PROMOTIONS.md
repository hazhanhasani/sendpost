# Coupons, discounts and referral benefits (staging only)

Apply `promo-migrations/0001-promotions.sql` **after** core, billing and central-admin
migrations. There are no seeded prices, promotions or provider calls. Both operational
gates default false: `createPromotionService(createPromotionRepository(pool), {enabled:false,
settlementEnabled:false})`. **Do not enable on production** until real Stars checkout/receipt acceptance is independently approved.
Apply the additive 0002 migration and see [integrated discounted orders](DISCOUNTED-ORDERS.md).
Synthetic transaction tests now cover exact discounted-order creation and binding, checkout,
receipt settlement and refund; separate staging bind/settle methods remain disabled.
No Stars are spent, transferred or refunded by this module.

Central Finance/Super Admin may call `createPromotion({principal,code,kind,discountType,
discountValue,planId,startsAt,expiresAt,maxRedemptions,referrerTenantId?,eligibleTenantId?,
eligiblePayerId?,firstPurchaseOnly?})`, `listPromotions({principal,limit})`, and
`disablePromotion({principal,promotionId})`. Real admin principal and current DB role are
required; modifying browser routes also require secure session + origin/CSRF. Codes are
6–32 ASCII letters/digits/underscore/hyphen, normalized case-insensitively and stored
only as hashes. Discount types `basis_points` (1–9999) and `fixed_xtr` (integer) require
explicit values. All terms, cap and expiry are configured by admin; no 100% free invoice.
Referral is an invitee's first-purchase discount with immutable referrer attribution;
no commission, transferable credit, wallet or referrer payout. Self-referral excluded;
first-purchase referrals cannot reserve multiple different codes for one tenant/payer.
Rules are immutable: disable and create a fresh code instead of silently changing a rule.
Published rules are staging configuration until both gates and checkout are approved.

`reserveQuote({tenantId,payerId,planId,code})` must derive tenant/payer from trusted
customer session or independently verified Telegram update (never from request JSON).
DB membership, eligibility, cap, validity and exact active plan version are checked.
Reservation locks tenant + promotion and snapshots plan price/version/limits, integer XTR
discount and referral identity. Duplicate same reservation returns same quote; used
campaigns reject subsequent purchases. Expired unbound reservations release cap.
`bindOrder({quoteId,tenantId,payerId,orderId})` requires existing pending discounted order
with matching immutable fields. Existing quote remains valid until expiry even if rule
disabled, preserving the snapshot. Bound quotes do not expire automatically: an in-flight
payment may need reconciliation. No order is created or modified by this method.

`settleQuote({quoteId,chargeId})` is server-worker-only after the existing verified payment
pipeline has inserted the actual matching, paid, non-refunded XTR payment. It checks linked
order plus all monetary and tenant/payer fields. Repeat settlement with same charge is
idempotent. A payment after quote expiry or conflicting/unknown receipt requires manual
reconciliation rather than invented credit. Never invoke settlement from customer JSON.
For integrated checkout use createBillingService's quoteId option instead; never call standalone
settleQuote for an integrated order. The integrated path atomically binds before invoice dispatch
and settles a verified payment receipt in the same transaction as entitlement activation.

Audit events record IDs/state changes, never raw codes or private payment information.
Quote/rule snapshots have database-level immutability triggers and unique reservation
constraints. Revenue reporting in this stage is still the actual billing payment ledger,
not quote amounts. Telegram digital services use integer XTR (Stars) inside Telegram;
see https://core.telegram.org/bots/payments-stars and https://core.telegram.org/bots/api#sendinvoice.

