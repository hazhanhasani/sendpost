# Discounted invoice lifecycle (gated, synthetic verification only)

Apply `promo-migrations/0002-discounted-orders.sql` after existing migrations
`001_billing.sql`, `refund-migrations/0001-refunds.sql`, and
`promo-migrations/0001-promotions.sql`. It is additive to the payment/order schema
and does not replace applied migrations. Run it before restarting the new billing code.

`createBillingService(createBillingRepository(pool), {enabled:false,
discountedOrdersEnabled:false})` preserves full-price invoice creation when no quoteId
is supplied; the discounted option is separately disabled by default. Keep all live billing,
promotion reservation, discounted order, and refund-request flags off until real provider
acceptance/operational review. No invoice or provider request is made by this module.

For future integration, derive tenant and payer exclusively from verified customer session
or Telegram identity. Reserve a quote via the promotion service. Then invoke
`createOrder({tenantId,payerId,planId,quoteId})`; this verifies membership and atomically
creates the exact quoted order and binds it to the quote, returning invoice arguments for
the server-owned bot. The order references the exact quote's tenant, payer, plan/version,
currency and payable integer Stars at database level. Retries return the same pending
order and invoice until expiry, not a second order. Do not separately call the old staging
bind or settle methods for integrated orders. A quote cannot silently fall back to the
full list price. In-flight bound quotes are conservatively retained, including a bound
invoice that was never paid; safe pending-invoice cleanup and uncertain-payment
reconciliation remain operator responsibilities before broader rollout.

Pre-checkout and receipt processing use identity locks (tenant then payer), order lock,
and linked quote checks. In a valid first-purchase discounted checkout, competing open
checkouts for that tenant/payer are disallowed until the accepted payment is reconciled.
The pre-checkout timestamp is durable. Invalid or expired quote, membership, amount,
currency, payer, plan/quote mismatch, or competing checkout is denied. A successful
receipt received after expiry is reconciled only if authoritative checkout was accepted
before expiry. Full-price checkout/payment semantics otherwise remain unchanged.

On verified Telegram successful_payment (server-only secret-verified customer-bot
webhook), create payment, subscription, update order state and settle the quote in a
single transaction. Duplicate charge receipt is idempotent and a competing charge cannot
grant an additional term. Verified refund reconciliation revokes only the linked term,
marks the settled quote refunded_at, and retains the redemption; no coupon is reopened.
No wallet transfers or referrer cash benefit. Audit events record IDs/state, not secrets.

PGlite integration test can run via BILLING_TEST_PGLITE_MODULE (or the existing
AI_TEST_PGLITE_MODULE) pointing at the local PGlite package. It uses synthetic receipts,
never a network payment call, and fault-injects binding/settlement to prove transactional
rollback. Real Telegram checkout/charge/refund acceptance is not tested or authorized.
