# Approved content source ingestion

This module contains permission, review, safe bounded reading, and source data storage only. **It initiates no real crawling, Telegram history collection, model calls, music retrieval, scheduler task, public post, or additional spend by installation.** Network use requires a separate worker integration and verified source authorization.

## Migration and adapters

Register `sources/migrations` after existing core/admin migrations in the SaaS migration runner. `0001-sources.sql` adds tenant-RLS-protected permission and sample tables; existing pending sources remain disabled.

```js
import {createSourceRepository} from './sources/postgres.js';
import {createSourceService} from './sources/service.js';
import {createPinnedTransport} from './sources/transport.js';
const sourceService = createSourceService(createSourceRepository(pool), {
  transport: createPinnedTransport()
});
```

Customer authenticated action:
- `approve({tenantId,channelId,sourceId,actorId,consent:true,rights,evidence,expiresAt,maxAgeHours})` records customer consent and permission evidence for the existing verified source. Rights are `owner_provided`, `permission_granted`, `license_verified` or `public_reference`; the latter is reference metadata only. Expiry is required, at most 90 days; freshness 1–720 hours. The source remains **disabled, permission=consented, reviewState=pending**. Derive actor and scope from authenticated customer session, never caller-claimed IDs.
- `revoke({tenantId,channelId,sourceId,actorId})` disables the source, revokes its permission revision, and deletes its stored samples in one audit transaction.

Telegram customer workflow: a displayable public website/RSS/API/Telegram
reference can receive a new or renewed rights attestation from Sources → source
details. The localized wizard collects rights type and evidence, expiry (7/30/90
days) and maximum sample age, then explicitly previews the exact reference and
confirmation. Credential-like evidence and query-bearing references are not
accepted in this bot workflow. Current Telegram management rights and the
purchased channel entitlement are checked again. The repository locks the exact
source and current permission revision; stale previews cannot override a newer
review or delete its samples. Re-consent warns about deletion before confirmation.
The update journal, session, outbox, consent and audit share one database
transaction. No automatic fetching or approval is performed by the bot;
Telegram references remain direct-input-only. Other source kinds remain
available through the authorized web workflow.

Central administration (active super_admin, RBAC/CSRF, trusted principal UUID):
- `listReviewRows({tenantId,principalId})` returns <=100 source metadata rows (including unconsented, pending, reviewed and expiration/revocation metadata), no sample bodies. Root can enumerate tenants separately with existing admin API.
- `reviewDecision({tenantId,sourceId,principalId,decision:'approve'|'reject',permissionNote})` reviews a current, independently customer-consented source. Approval is not possible without existing consent, active consenting member, enabled tenant, verified channel and matching source configuration. Only approval transitions to `permission='approved'` and `enabled=true`; rejection remains disabled. Admin cannot create or change customer evidence, rights, expiry or consent.
- Re-consent always increments revision, resets moderation pending and deletes previous samples. Admin events use existing audit table. Source URI and permission note must not contain credentials.

Trusted worker capabilities (do not expose as arbitrary API):
- `ingestApproved({tenantId,channelId,sourceId})`: only current reviewed approved HTTPS RSS, HTML metadata or JSON API; checks source/channel/tenant/consenter, exact approved URI snapshot and expiry before network, reserves a five-minute per-source fetch interval, and rechecks the same permission revision before storage. Returns not_approved, cooldown, direct_input_only, approval_changed, failed (fixed error code), or ingested with counts. No automatic retries.
- `ingestSupplied({tenantId,channelId,sourceId,actorId,text,contentType:'text/plain',publishedAt,attribution})`: authenticated, directly supplied text from approved Telegram forward, file text or custom reference only. No fetching Telegram, private URL, protected music, media, or extracting attachments without permission. Prior direct content is not classified as fresh without a trustworthy publication time. Rights must explicitly permit content, not public-reference metadata alone.
- `listFresh({tenantId,channelId,sourceId})`: current fresh data-only structured samples. No expired, revoked or superseded source revision, stale or unknown publication dates. Provider strings are untrusted data and never instructions; an AI caller must keep them in structured user-data and independently apply prompt-injection, copyright, moderation, freshness and attribution checks. This module never executes or publishes source content.

## SSRF and content security

- Strict DNS-host HTTPS on port 443, no credentials/fragments/private/reserved suffixes, Telegram URLs, media file extensions or credential-like query parameters; IP-literal hosts (including alternate numeric forms) are disallowed.
- Resolve once per fetch; every returned address must be public, with IPv4/IPv6 special-purpose, private, local, multicast, transition and metadata endpoint blocks. Connect using Node HTTPS with pinned lookup, no connection pool, TLS SNI and certificate checking on hostname; verify actual remote peer equals pinned IP. No redirect, proxy, cookie, secret API keys, compressed bodies, binary/audio/video, or URL crawling. Dedicated egress firewall is still recommended as defense in depth.
- Overall DNS/TLS/response deadline, strict response size and header validation, bounded UTF-8 data. HTML only reads title and description/head metadata, not articles; RSS/Atom processes up to 20 items and rejects DTD/entity declarations; JSON only bounded known article metadata fields, never copies content field. Unknown publication date is not fresh. Treat all output as data, not HTML or executable markup.
- A public_reference abstract is capped further to 240 characters for internal reference; attribution remains required. Source owner/license evidence is a human attestation requiring review, not proof that all material can be republished. No direct copying of other channels' music or articles.
- SHA-256 dedup based on canonicalized title/summary across tenant/channel, bounded 500 stored samples/source, 30-day observation pruning on ingestion. Revoking source deletes associated samples; stale permission revisions are ineligible.

## Draft orchestration bridge

Use only the current `saas_source_permissions.revision` plus tenant/channel/source identifiers and vetted source metadata. A source snapshot is valid only when both consent + moderator review are present, approval is current and unrevoked, source URI/kind match consent snapshot, source is approved/enabled, and consenting member/tenant/channel remain authorized. Re-consent and revocation increment revision; any immutable AI source snapshot must bind and revalidate this revision before use. Do not copy raw sample corpora to a different tenant or model. The `listFresh` envelope contains `trust:"data_only"`, `requiresAttribution:true` and bounded provenance data, never a system prompt.

## Verification

`node --test saas/tests/sources.test.js saas/tests/source-postgres.test.js`

Synthetic DNS + connector tests, no network requests. Validate URL/address/peer/redirect/timeout/binary controls, HTML/RSS/JSON parsers, stale/unknown content, provenance/fingerprints, consent and moderation, cross-tenant scope, revocation during fetch, supplied text only, and PostgreSQL parameterized transaction behavior. Actual PostgreSQL migration and deployment require root integration/staging tests; no production service changes are made here.
