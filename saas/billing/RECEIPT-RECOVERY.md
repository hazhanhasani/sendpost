# Durable verified receipt reconciliation (launch gate)

The previous customer bot claimed `saas_telegram_updates` before processing a successful
payment, swallowed a billing error, returned a normal HTTP response, and then ignored
replay as duplicate. Reproduced on disposable PGlite with mocked Telegram and a synthetic
receipt: the generic claim survived while both payment and subscription rolled back.

Apply `receipt-migrations/0001-receipt-inbox.sql` after existing billing migrations.
The internal inbox records only provider order payload, charge ID, amount/currency,
payer ID for successful payment, recurring flag, source customer-bot ID/update ID, digest,
lease and sanitized state/error. Never log receipt data, token or webhook secret. No raw
Telegram update, profile/body, provider secret, or full payment information is stored.
Customer-facing endpoints must never expose or accept inbox writes. Keep the existing
live ingress, checkout, publication and payment flags **disabled**; this change does not
activate provider access. Do not enable live ingress until the live acceptance checklist is approved.

Construct `createReceiptRecovery(createReceiptInboxRepository(pool), {botId, webhookSecret,
billing, refundService, workerEnabled:false})`, using the actual dedicated customer-bot
identity from validated server config, not client JSON or the legacy bot. Wire the same
service to `createStagingBot({...,receiptRecovery})` and `createHandler({...,receiptRecovery})`
only in the verified ingress configuration. Both successful payment and refund inbox writes
check the same secret-verified ingress; `createHandler` still rejects absent bot or secret.
No outbound invoice/payment/refund/provider calls are introduced. A receipt that was
already paid is reconciled even if the customer's membership was disabled afterward;
financial order/payer/checkout state is authoritative, and entitlement access remains
subject to existing account/publishing authorization. No automatic channel activation.

Successful receipts bypass generic update claim; pre-checkout retries use the existing
order/checkout idempotence and may re-answer the same query (must fail closed on errors).
Inbox key `(bot_id,update_id)` rejects conflicting replay content. It commits before
processing, stores a lease with bounded exponential retry, and only marks applied when
billing/refund transaction returned verified success. Unknown/false/temporary results
return retry (HTTP 503, not silent acknowledgement). A crash after ledger commit but
before inbox completion is safely reprocessed after lease expiry; the ledger's unique
charge/order and entitlement locks prevent duplication. A real deterministic conflict,
unsupported recurring receipt, or exhausted attempts becomes terminal manual-review
state, not a fictional entitlement. If receipt was processed before a final crash,
review may coexist with a real ledger entry; inspect authoritative ledger before any
manual action. Previously claimed receipts lacking raw data cannot be reconstructed;
provider history/manual verified reconciliation would be required if any existed.

`tick()` is bounded (default20, max100), disabled by default; enable only in the worker
when the same customer-bot identity/secret and verified ingress are explicitly approved.
No external notification is replayed by the worker. The current globally disabled server and worker are unchanged; approved future ingress must explicitly wire the scheduled recovery tick before accepting payments. `summary()` returns only counts of
pending/processing/applied/review for operator launch checks. Refunds use the identical
inbox/lease pattern; refund before its corresponding payment may retry boundedly.
A duplicate actual charge/update or refund cannot create another purchased term or
revoke unrelated terms. Changing bot identity or provider configuration requires a
separate reconciliation review; do not assume update IDs are transferable.

Current payment product is **one-time fixed-term Stars**, no auto renewal. Native recurring
Stars invoices are refused by the bot; a recurring receipt is retained for manual review,
not granted as fixed-term. Native Telegram recurring requires a 30-day subscription period
and separate verified recurring lifecycle, not implemented. `/paysupport` has localized
fallback directing customers to existing dashboard Support and explicitly discouraging
re-paying during reconciliation or sharing passwords/codes. `/terms` fallback is factual
payment information, not a substitute for owner-approved commercial terms/refund policy and explicit pre-purchase acceptance. Telegram requires timely merchant support and a clear /paysupport route; the fallback directs buyers to SendPost rather than Telegram for purchase disputes.
See https://core.telegram.org/bots/payments-stars and https://core.telegram.org/bots/api#sendinvoice.

Reusable PGlite test injects rollback before subscription commit, restarts/replays despite
old generic claim, then injects crash after financial commit before inbox completion,
recovers from expired lease, verifies duplicate/refund/recurring/false-result handling and
zero channel activations. It uses synthetic receipts and mock transport, never live payment.
