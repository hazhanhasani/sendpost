# SendPost Subscription — Your Intelligent Channel Administrator
## Phase 1–2 and first staging increment (0.1.0-alpha.1)
The existing owner bot and primary SQLite on VPS remain the sole owner-channel publisher. The commercial service belongs in the **same repository** but runs as an isolated modular service under `saas/`, with its own PostgreSQL, Redis, separate BotFather token, isolated job store and scoped API. No new spend or automatic paid provider call is authorized by staging. This branch is not production-ready.

### Architecture and boundaries
* TLS reverse proxy routes a future separately approved customer origin/prefix to the loopback API. The existing `/telegram` endpoint remains untouched; customer webhook is `/subscription/telegram`. Telegram Mini App signed initData is checked against the customer token; signed HttpOnly Secure session, proof replay protection, current membership and CSRF checks gate APIs. Privileged admin endpoints fail closed until admin MFA is built.
* API queries only the server-derived tenant, with PostgreSQL transaction-local scope and forced RLS on channel/content/scheduler/usage/support tables. Separate DB migration owner versus non-superuser runtime role. Billing uses explicit tenant scope and verified webhook boundary; further RLS and audit tests are required before paid launch.
* Billing prices/terms/limits are data from active plan versions. Purchased terms are immutable. Telegram Stars receipt is checked against order/payer/currency/amount and unique charge; repeated receipts do not double activate. No live checkout until approved terms, refund path, provider integration and payment/abuse tests. No default real price.
* Onboarding uses persisted revisions, private verified Telegram identity and channel membership checks. Draft-only activation; provider API calls are not configured in staging.
* AI gateway uses existing originality logic, approved model catalog, per-tenant budget contract, independent review, ambiguous cost fail-closed and encrypted provider-key helpers. No music acquisition or unlicensed reuse. First stage does not publish on behalf of customers.
* Dashboard uses actual scoped API data; unimplemented sections explicitly report unavailable and privileged admin routes return 403. No demo figures in production. 
* Durable PostgreSQL job definitions and guarded publisher state transitions; worker initially checks readiness only. Redis rate limitation/worker heartbeat, not source of truth for money or Telegram acknowledgements.

### Design choice
A modular monolith with dedicated background worker and PostgreSQL durable records is preferable to multiple independently billed cloud services on the existing ~4 GB VPS. The active owner engine is not imported as a tenant: unverified migration could accidentally duplicate existing posts. Reuse shared pure editorial logic through adapters; never reuse operator credentials across tenants. Future cutover only after evidence and rollback.

### Phase and release gates
1. Inspect actual owner VPS and Worker state, preserve backups; verified VPS primary. 
2. Add DB migrations, core request/tenancy and billing, customer bot, gateway, dashboard and isolated deployment. Unit tests + actual PostgreSQL CI; no real inference or money.
3. Complete durable AI quota/catalog adapter, authorization and encrypted key management, source ingestion rights/SSRF/quality validation, queue lease and atomic publication reservations, real provider/Telegram staging. 
4. Complete customer dashboard mutations, analytics, media storage and all post types; central admin MFA/RBAC/audit/plan and cost controls, prompt studio, tickets/notifications, financial export/refund and licensed external payments. Until then unavailable, not mocked.
5. Acquire separate BotFather token securely, configure customer origin and verified webhook, test private nonproduction channel. Define production plan price/terms/financial policy; no unapproved new spend.
6. Integration: concurrent customer/payment isolation, expired subscription, revoked channel permission, idempotent jobs, Telegram 429 and ambiguous receipts, provider/quota failure, restore and load tests; all must pass. Test encrypted off-host backups.
7. Only then enable public intake, live billing and publishing using explicit release gate and successful rollback rehearsal. Keep legacy owner service working.

See [deployment and rollback](SAAS-OPERATIONS.md). 

## Alpha.2 integration (staging only)
Adds customer edit forms and validated actions for draft, account locale, channel settings, unapproved source reference and support ticket. Admin has separate password/TOTP authentication and privileged read views plus versioned plan API; no bundled admin identity, no live payments. AI reservation tables and tenant-scoped adapter have been integrated, but provider keys/models and feature flags remain disabled. Stage Docker ownership corrected for strict 077 checkout; PostgreSQL bootstrap scripts normalized to read-only readable modes. Live scheduler delivery, image/video/album production, source ingestion, complete analytics, wallet/refunds/coupons/referrals, integrated central panel navigation and production security/load/restore acceptance remain separate gates.

## Alpha.3–4 same-domain interface
Commercial and owner panels share the SendPost logo, original violet/blue visual identity, light/dark theme key, Vazirmatn font and RTL navigation. Until an actual authenticated session is verified, use the standalone matching login card (no empty dashboard or misleading metrics). First administrator has expiring single-use enrollment and mandatory TOTP. The owner panel links to the commercial workspace. The public route is operational, but production subscription purchase, live AI generation and automatic channel posting are not enabled. Bot credential provisioning requires a separate authorized customer bot.

## Alpha.5 commercial administrative controls
Owner-only secure independent Telegram bot credential registration validates getMe, forbids the existing editorial identity by trusted deployment ID/username, stores AES-GCM ciphertext and audit transaction, and returns metadata only. It does not configure webhooks or admit customers. Set SAAS_LEGACY_BOT_ID from the verified owner bot identity in the server configuration; do not copy the existing owner credentials. Plan editor stores immutable versioned terms, no price defaults; inactive by default, payment processing remains disabled. No commercial model budget is inferred from plans.

## Alpha.6 — queue, source permission, model and prompt controls (staging)
- Durable text queue: tenant-local daily quota reservation, explicit manual approval, verified channel and actor authorization, immutable body hash, lease and one-time send authorization, conservative uncertainty accounting, and Telegram retry-after handling. The worker reconciles expired leases while live publishing stays disabled.
- Source consent requires the authenticated customer/channel manager's explicit rights evidence and expiry, followed by distinct active super-admin review. Revocation invalidates samples. Hardened HTTPS transport and parser are tested, but the deployed source service has no network ingestion route. No external Telegram content or music is fetched.
- Prompt Studio: immutable global/language/topic revisions, audit and explicit activation/rollback. The reviewed-draft engine uses fixed plan/prompt/source snapshots, explicit budget and a separate reviewer; source consent is checked at every model call boundary and before publication authorization. Real inference is not enabled or wired to a live provider.
- Model catalogue requires explicit pricing, roles, timeouts and priority; purchases are not initiated. Plan AI caps are optional and require all tenant/channel/model quotas and an existing catalogue id. No price or quota seed, and no new provider credentials.
- Refund ledger reconciles authenticated provider receipts without initiating any production refund; no real charge. Customer and admin controls use exactly scoped endpoints; public intake, bot webhook, live billing, real AI, and publication stay disabled pending integrated real-service certification.
- New additive migrations have exact hashes; the staging upgrade guard verifies exact green CI, encrypted backup, unchanged database/Redis containers and previous compatible app rollback. See [staging upgrade](SAAS-STAGING-UPGRADE.md).

## Alpha.7 — commercial configuration and content profile controls (staging)
- Unified dashboard overview uses role-scoped, server-confirmed metrics, responsive navigation and searchable/filterable record tables; no fictitious activity or revenue numbers. Stars receipts and AI micro-USD accounting have distinct units; partially scanned tenant aggregates are omitted.
- Verified customer content profile editor persists revision-checked multilingual settings and scoped consent samples. Sample bodies are not supplied to AI. Draft generation enforcement of full style/hashtag/signature policy still requires provider integration.
- Central MFA owner may configure/revoke a **dedicated** commercial FreeModel credential; encryption and audit are server-side, metadata only, no verification or paid requests. No reuse of legacy or tenant keys.
- Finance-controlled staging promotion/coupon/referral rules preserve immutable terms and audit; quote/reservation/settlement gates remain false. Actual discounted checkout, wallet, payout and provider billing remain unavailable.
- Source links with credentials, private Telegram invite URLs and invalid network hosts are rejected before storage; onboarding references remain pending and require independent consent/review.
- Disposable CI lab exercises synthetic load, role/RLS isolation, restart and encrypted backup/restore without touching live services. Public intake, actual AI inference, payment and customer publication remain disabled.

## Alpha.8 — customer lifecycle and workflow controls (staging)
- Customer style samples are scoped to a verified channel; explicit rights consent, expiry and revoke controls. No sample bodies supplied to an external model.
- Tenant support inbox has customer/admin message threads, atomic closure, role recheck, bounded text and in-app notification/read state. No external notification dispatch.
- Discounted Stars checkout domain now atomically binds an immutable quote to an order, checks eligibility, validates checkout, settles verified receipts idempotently and reconciles refunds. Both billing and discounted-order flags remain false; no actual invoice, payment or refund is sent.
- Independent customer bot readiness is observational-only from fixed getMe/getWebhookInfo endpoints after owner confirmation and dedicated webhook-secret validation. Existing environment-token ingress is hard-disabled. No setWebhook, real Telegram admission or BotFather activity. Suspension is sticky.
- Tenant-fair commercial draft subsystem enforces canonical content profile settings, commercial credential reservation, plan budgets, current sources and independent review. Customer prepare is disabled, status is scoped, worker runs conservative stale reconciliation only. No live inference/transport or publication. Process flags remain false.

## Alpha.9 — central operations and consent-based source workflow (staging)
- Central MFA admin can disable/enable individual customer access or change verified channel schedule, timezone, quiet hours and draft/approval mode. Identities, paid terms and historical records remain intact. No automatic publishing mode available.
- Container monitoring reports genuine API process/cgroup CPU, memory, filesystem and DB/Redis readiness; a bounded Redis heartbeat reports worker freshness. Explicit unavailable states are not zeros and metrics are not VPS host totals.
- Finance can inspect actual immutable subscription/plan-version history and submit audited extension, trial, grant or revocation **proposals**; owner review remains staged and cannot create real entitlements/payments. No synthetic XTR values.
- Approved source refresh subsystem provides tenant-fair scheduling, explicit rights/revision and subscription checks, bounded supplied-text ingestion, freshness ranking and sample pruning. Network switch and DB source_refresh flag remain false; no private Telegram history or external protected media retrieval.
- Private encrypted media library schema and storage adapter are tested with synthetic uploads; plan caps are configurable but actual upload/download routes are unavailable until a private volume, scanner/decoder, authorization and backup/recovery drill are certified. No public media URL or real media acquisition.

## Alpha.10 — launch checklist, calendar, delivery analytics and finance reports (staging)
- Read-only owner readiness checklist reads live metadata, checks real container DB/Redis/worker and exposes explicit missing credentials/plan prices, scanner/volume and certification gates. No completion percentage or secrets.
- Calendar configuration and preview calculate quota-day slots with verified channel timezone/quiet hours, deterministic jitter, DST-safe wall minutes and immutable tenant quota timezone. No publication jobs or quota reservations are created; process and DB planning gates disabled.
- Customer delivery analytics uses confirmed settled queue attempts and post kinds, hour bins and actual latency; engagement/views/reactions are explicitly unavailable, not inferred. Finance reports/CSV show actual confirmed XTR receipts/refunds, distinct metered/uncertain/reserved microUSD, immutable plan versions and role/tenant scopes.
- Media quarantine requires a valid bounded malware scanner and decoder attestation before storage, rejects unavailable/timeout/malformed verdicts and validates exact bytes and entitlement. Actual scanner/decoder and dedicated private volume are not provisioned; production media remains disabled. No external content or costs.

## Web access and operations

See [alpha.14](SAAS-ALPHA14.md) for private web tenant isolation, independent customer credentials, early channel preparation, Stars invoice idempotency, plan templates, operational controls and the verified local PostgreSQL backup service.
