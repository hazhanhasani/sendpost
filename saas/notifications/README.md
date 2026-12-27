# Customer in-app notification lifecycle

Apply `migrations/0001-notification-lifecycle.sql` after existing support, queue and billing
migrations. Prior migration hashes unchanged. Existing support notices/insert format and
RLS remain intact. No Telegram, SMS, email, push, payment or AI call is made.

Construct `createNotificationService(createNotificationRepository(pool), {sweepEnabled:false})`.
Root may enable **in-app** sweep only after CI and migration checks. Customer API must derive
`tenantId`/`actorId` from authenticated server identity and revalidate current membership.
`preferences({tenantId,actorId})` and `updatePreferences({tenantId,actorId,preferences})`
return `{subscriptionExpiry,quotaUsage,paymentEvents,support:true,externalDelivery:false,
editable:{subscriptionExpiry,quotaUsage,paymentEvents}}`. Account owner (`customer`) defaults
all three categories on, can explicitly opt out; `channel_manager` defaults quota on,
financial categories false/noneditable. Support remains mandatory and unchanged. Updates
accept a nonempty boolean patch of these three keys, no unknown fields. Opt-out suppresses
future generated notices, not existing history. Preference and sweep membership operations
serialize on the current member/user row.

`list({tenantId,actorId,limit?})` returns `{items,unreadCount,truncated}` (limit 1–100,
default100, unreadCount exact decimal string). `acknowledge({tenantId,actorId,notificationId})`
marks only current recipient's allowed notification, idempotent. Item fields are camelCase
`id,kind,targetId,details,createdAt,readAt`. Customer owner sees own actual finance, quota,
support; manager sees quota and support only, even after demotion. **The old support
notification read route must be replaced with this unified route or limited to support_reply/
support_closed; otherwise it can expose financial event target IDs to demoted managers.**
Existing support reply/close creation remains unchanged.

Kinds and exact factual details:
- support_reply/support_closed: target ticket ID, `{}`.
- subscription_expiring/subscription_expired: target purchased subscription ID,
  `{endsAt:ISO}`. Only real non-revoked/non-refunded terms; no expiry if already contiguous
  renewed, no notice from staged/imagined grants. Default approaching 3 days, expired lookback 7.
- quota_near/quota_exhausted: target actual quota day, `{quotaDay,cap,published,uncertain,
  pending,used}` decimal counters from immutable active plan posts limit and original queue
  timezone. Used = confirmed published + ambiguous uncertain today + all pending reservations
  (including carry from other days), NOT all confirmed published. Default warning 80%, exact
  integer comparison. No quota notification when plan/queue timezone unavailable. This is post
  quota only; no invented AI budget counters.
- payment_confirmed/payment_refunded: target real billing order ID,
  `{amountXtr:positive decimal string,currency:'XTR',eventAt:ISO}` derived only from verified
  receipt/refund ledger rows; last 30 days, no invented payments or customer charge IDs.

Worker `tick()` returns `{enabled,scanned,recipients,created,failed}`. Default disabled.
Durable round-robin tenant cursor and tenant-scoped recipient cursors bound work to configurable
10 tenants/20 recipients/10 unseen payment events per recipient per tick. Per-tenant transaction
preserves single factual dedup key per recipient/event; cursor advances across tenants even if
one fails. Payment backlog progresses oldest unseen first within lookback. No external sends.
If opt-in occurs later, eligible recent ledger events may appear. This is not financial receipt
issuance or subscription activation. Use a single scheduled worker tick, sanitized failure counts,
no details or tokens in logs. Root routes must enforce session, Origin/CSRF on mutation and no-store.
