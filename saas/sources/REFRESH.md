# Staged approved source refresh

Apply `refresh-migrations/0001-refresh.sql` **after** source and billing migrations. This migration adds the disabled `source_refresh` flag and two indexes, no credentials or content.

Internal server capability: `createSourceRefreshSubsystem(pool,{networkEnabled:false,pinned?,clock?,tenantBatch?,maxFetchesPerTick?,perTenant?,pruneBatch?,onError?})`. All default network operations are disabled; the application must separately certify the process switch and enable the database flag. It must not be coupled to another flag. Never expose the `pinned` injection or clock to customers. Only the existing pinned HTTPS transport is used (no redirects/IP literals/private DNS/credential-bearing URL/media/Telegram hosts); test fixtures replace DNS and pinned connection at the transport boundary. No paid calls, credentials, LLM or playback.

* `customer.ingestSupplied(authenticatedUser,{channelId,sourceId,revision,consent:true,text,publishedAt,attribution})`: strict keys; tenant/actor from server-verified session, never request JSON. Text/plain directly supplied, max 65536 UTF-8 bytes (existing parser keeps bounded 1200-character sample, sanitizes markup). Explicit sample consent, approved direct source (telegram/file/custom), current exact revision, active member/channel/subscription, attribution. Only timestamped fresh samples can reach editorial data; no private Telegram history or download, URLs remain references, not instructions. Route requires existing Origin/CSRF/body size/rate controls. Returns only counts or safe code, not raw sample. No auto-publication.
* `customer.quality(authenticatedUser,{channelId})`: tenant-scoped metadata, current source rights/revision, fresh sample count, last publication date and last **attempt** date. Rank by fresh count and recency; this is observed yield, **not** a truth/credibility score or cross-source fact verification. No source body/URI, no fabricated engagement or usage.
* `worker.tick()`: bounded keyset tenant sweep, local overlap guard, defaults two network attempts per tick (one per tenant), due only reviewed approved, consent-revision bound, enabled source, verified channel, active consentor and subscription. Existing DB claim locks the source and advances last-fetch-at before network (five-minute minimum even after failure). Least recently attempted first, then rights-based priority. Existing repository verifies permission/revision/DB flag/active subscription again after I/O, so revoked/reconsented sources never commit old results. Active TLS request cannot be recalled after consent revocation, but no subsequent use of data. Existing editorial bridge still rechecks source consent independently. Network failed/unknown outcome never grants permission. Bounded pruning occurs even disabled; stale/unknown/expired/revoked/old-revision samples are deleted in batches (no retention beyond eligible freshness in this subsystem). Uses RLS scoped transactions. Logging callback accepts static error-code strings only.

A real multi-process load test, legal source authorization, operational network certification, customer UI and deployment flag approval are separate. Existing commercial plan schema lacks per-plan source count/refresh quotas, so this rollout adds no invented commercial plan limits; current hard safety bounds and active subscription apply. No real network tests or external text fetch performed.

## Owner-controlled public text runtime (0002-source-runtime)

The worker's certified-only collection path may be deployed with no owner grant.
The legacy process environment switch is still rejected, and an isolated
`source_refresh` flag is **not** sufficient to admit a request.

* The owner opens System → Authorized source collection and explicitly confirms
  the rights admission for 30 days; this does not contact any provider. Only an
  authenticated active super admin can change this state, with CSRF, a current
  revision and a separate confirmation; it writes the audit event. Disable
  immediately or allow certification expiry. Maintenance prevents new requests.
  Re-enabling creates a new revision and cannot accept responses from an older
  in-flight request. Existing independently authorized fresh samples are not
  deleted simply because collection stops.
* Every selected item requires a current, independently reviewed customer consent
  for a verified channel and active subscription. Only public HTTPS website
  metadata and RSS/Atom text with rights recorded as `license_verified`,
  `owner_provided` or `permission_granted` are admitted. Public-reference-only
  grants, unverified/expired/revoked grants, API/Telegram/file/private sources,
  credential-bearing URLs or URLs with a query string never enter this runtime.
  Owners must actually have such rights, not just public visibility.
* Network: DNS all-public verification, pinned TLS socket peer and TLS hostname,
  no redirects or authenticated requests, 10s whole-request deadline, maximum
  256 KiB identity-encoded text body, parser rejection of external/entity DTDs.
  One per tenant per tick, two attempts per 30s tick by default, five-minute
  per-source cooldown and persisted global four-claims-per-minute ceiling across
  worker processes. Every admitted attempt consumes budget, including failures.
* Only fresh timestamped bounded excerpts (240 characters of summary, 250 title)
  with attribution and source reference are retained as untrusted editorial data;
  no whole article/body, media, external posting, or paid model call occurs.
  Rights, tenant, subscription, epoch, flag and expiry are checked again before
  committing the samples. Last successful **fresh retrieval** metadata updates
  solely when actual valid samples are committed. No fake success or attribution
  metadata is inferred.
* Activation and license attestations are separate from transport verification;
  tests inject DNS/HTTP fixtures and exercise the real database/tenant runtime
  with no outbound network retrieval. Live source availability/rights still
  require the owner's approval for each source and operational validation.
  To roll back, first disable collection; leave additive tables/data in place.
