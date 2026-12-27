# Central subscription lifecycle (read-only + staged proposals)

Apply `lifecycle-migrations/0001-subscription-proposals.sql` after central-admin and
billing migrations. Prior migrations are unchanged. Construct
`createSubscriptionAdminService(createSubscriptionAdminRepository(pool), {lifecycleExecutionEnabled:false})`.
The operational gate cannot be enabled: initialization with any non-false value fails,
and `applyProposal()` always rejects. No actual extension, trial, grant, manual revocation,
charge, wallet credit, or entitlement is created here. Existing payment, refund and active
entitlement behavior remains unchanged. **Approved staged is not active.**

Read-only central permissions (`billing.read`, current active super_admin/administrator/
finance_manager): `listSubscriptions({principal,tenantId?,limit?})`,
`listPlanVersions({principal,planId?,limit?})`, `listProposals({principal,tenantId?,limit?})`.
All return up to 100 real rows, not generated estimates. Subscription records show actual
paid XTR, immutable purchased plan/version and limits, exact dates and status
(active/scheduled/expired/revoked/refunded/inconsistent). Historical plan versions include
current/active state. No payment balance or fiat conversion is invented; absent data remains absent.

Finance/Super Admin with actual authenticated `billing.write` principal and current DB role
may `createProposal({principal,requestId,kind,tenantId,targetSubscriptionId?,planId?,
planVersionId?,durationDays?,reason})`. Request ID is a UUID idempotency key (same request/
actor returns the same record; changed payload rejects). `kind` is extension/trial/grant/
revoke. Reason is customer_support/service_compensation/trial_access/admin_grant/
policy_violation/other; never place personal or sensitive notes in financial logs.

* Extension: target real unrevoked/non-refunded subscription, durationDays, separate proposed
  interval after existing paid terms using exact purchased plan/version/limits. Never edits the
  original purchased contract or its dates.
* Revoke: target real unrevoked/non-refunded subscription, no duration or new plan. Only proposal;
  future actual revocation requires separately reviewed refund/entitlement safeguards.
* Trial: explicit active current plan/version and durationDays, tenant must have no paid history,
  one open or approved staged trial per tenant. Do not equate trial to a payment.
* Grant: explicit active current plan/version and durationDays, proposed interval separate from
  bought terms. No synthetic XTR amount or fake invoice/transaction.

Super Admin alone may `reviewProposal({principal,proposalId,decision:'approve'|'reject'})`.
Approval rechecks target paid snapshot/current plan and overlap, then records `approved_staged`.
It is not deployment or execution. Rejection records `rejected`. Repeat same decision is
idempotent. Scope and snapshots are immutable at database level, with sanitized audit IDs.
Admin HTTP integrations must re-authenticate on each request, enforce Origin/CSRF on POST,
use same-origin HTTPS, and never expose execution as active or accept client authorization data.
Before real lifecycle execution, separately design durable independent grant entitlements,
quota reconciliation, expiry and reversal policies, finance authorization and live acceptance tests.

## Owner manual grant / renewal (0002)

The Subscriptions page now has a separate owner-only **Grant / renew manually** action.
Select an existing, enabled customer and their workspace, an explicit CURRENT plan version
(including one inactive for sale), duration, reason and confirm. The entitlement starts now
if no term exists, otherwise at the latest valid, non-revoked term end. It does not modify
previous paid or complimentary terms, create a payment/order, enable purchases, enable AI,
or bypass plan limits and the usual channel permission checks. The existing proposal queue
remains staging only and cannot execute.

New records are in `billing_subscriptions`, with `order_id=NULL`, explicit immutable manual
provenance and an audit event. Paid orders retain their existing non-null payment binding.
Retries of the identical request UUID and owner/payload return the same term; conflicting
reuse is denied. The owner UI retains the UUID for a retry of an uncertain response. A term
can expire normally; account suspension is still available in the existing admin controls.
Receipt revenue/ledger queries do not include grants. Subscription statistics include active,
scheduled, expired and revoked complimentary terms. Customer bot and dashboard expose the
term but not the internal request hash or admin identity.

Rollback: additive migration leaves old paid rows compatible. Old releases that display only
paid joins will not display complimentary terms consistently, even though their entitlement
checks can see the new rows. Keep paid external settlement disabled if reverting to a release
whose provider renewal query excludes manual terms; do not remove manual columns or restore
a stale database if grants have already been recorded. No production grants are seeded.
