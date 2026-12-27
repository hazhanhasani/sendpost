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
