# Telegram Stars refund lifecycle (disabled)

Apply `refund-migrations/0001-refunds.sql` after `001_billing.sql` and the central admin migration.
No external refund method or wallet transfer is implemented. Never advertise refund
processing as active until actual Stars acceptance and all provider reconciliation tests
are complete. Use `createRefundService(createRefundRepository(pool), {enabled:false,
webhookSecret: dedicatedCustomerBotWebhookSecret})`. The `enabled` flag governs creation
of pending requests only; a verified provider receipt must still reconcile an already
refunded payment. No admin role or request alone moves money or changes entitlements.

`requestRefund({principal,chargeId,reason})` requires an object produced by central
`createAdminAuth.authenticate`, protected HTTP route, CSRF check, and current database
finance-manager/super-admin role. Allowed reasons: customer_support, duplicate_purchase,
service_issue, other. Repeat requests return the existing row. A future separately reviewed
worker may call Telegram `refundStarPayment`; until then a request stays pending.

`confirmTelegramRefund({update,secret})` is server-only and accepts the authenticated
customer-bot webhook secret (same configured secret, header verified again). It validates
`message.refunded_payment` using exact original invoice payload, Telegram charge ID,
integer XTR amount and stored payment. It never uses client-supplied “verified” flags.
A real provider refund with no prior admin request is reconciled as provider_receipt,
including a chargeback if the provider delivers the same verified receipt. On success,
one transaction marks the payment refunded, revokes exactly the linked subscription,
confirms the refund record and writes a sanitized audit event. Duplicate receipts are
idempotent. Unknown or conflicting receipts need investigation/reconciliation; do not
silently mark a different charge refunded or retry an outbound provider API.

Existing entitlement lookup excludes revoked_at. Later paid subscription dates remain
unchanged (no shortening or automatic extension due to a refund); earlier/later other
subscriptions are never revoked. Real publishers must revalidate entitlement at dispatch.
MRR/revenue reporting must omit or subtract confirmed refunded XTR, not convert Stars
into fiat without independently verified accounting. Pending rows remain not-refunded.

Official contract: https://core.telegram.org/bots/api#refundedpayment and
https://core.telegram.org/bots/api#refundstarpayment.
