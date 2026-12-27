# Independent SaaS bot lifecycle readiness

This capability is **observational preflight, not activation**. Installation, configuration, MFA verification, a healthy Telegram response or a matching webhook URL never enables customer registration, Mini App login, webhook ingress, publication or billing. It cannot register/delete a webhook, send a Telegram message, retrieve updates or create a bot in BotFather. The pre-existing editorial bot is excluded by stable ID and reserved username.

## Integration

Migration `bot/migrations/0002-bot-lifecycle.sql` follows bot credential configuration. It creates singleton health state and append-only audit metadata; inserts no row, secret or enabled feature flag. Existing migration runner scans bot/migrations.

```js
import {createBotLifecycle,createBotLifecycleRepository} from './bot/lifecycle.js';
const lifecycle=createBotLifecycle(createBotLifecycleRepository(pool),{
  configuration: botConfiguration, // existing encrypted credential service
  masterKey: Buffer.from(env.SAAS_MASTER_KEY,'hex'),
  legacyBotId: env.SAAS_LEGACY_BOT_ID, // verified stable numeric ID only
  publicOrigin: env.SAAS_PUBLIC_ORIGIN, // canonical exact HTTPS origin
  webhookSecret: env.CUSTOMER_WEBHOOK_SECRET, // dedicated random server-only secret
});
```

Generate that dedicated webhook secret independently with a cryptographically secure generator in the existing protected server secret-file workflow. Never reuse the editorial bot's secret, admin master key, session secret, token, or any value from chat; do not print it, include it in a UI response, or hardcode it in source. The secret must be 32–256 URL-safe characters with basic diversity; syntax cannot prove randomness. The lifecycle stores only a scoped master-key HMAC fingerprint, never plaintext. A missing/invalid secret blocks verification without resolving the bot token.

Route contract:
- GET owner-only `bot-health` -> `status({principal})`: no Telegram calls. Returns safe metadata.
- POST owner-only `bot-health`, exact body `{action:"verify",confirm:true}` -> `verify({principal,confirm:true})`.
- POST owner-only `{action:"suspend",confirm:true}` -> `suspend({principal,confirm:true})`: sticky safe stop including in-flight checks; no Telegram mutations. There is deliberately no resume/admit/register method in this release.
- Principal must be central admin's **authenticated MFA-derived server object**, not request fields. Default `authorizeMfa` uses existing branded `canAdmin(principal,'system.write')` plus super_admin role. Caller must enforce secure session, CSRF, explicit confirmation and rate limiting on POST. For stricter fresh MFA step-up, inject a **server-trusted** authorizeMfa callback that verifies branded principal plus fresh challenge; never use a client-supplied boolean/proof alone. Active super_admin is checked in PostgreSQL before resolution, at reservation and again after external I/O.
- Errors are fixed codes, e.g. permission_denied, explicit_confirmation_required, dedicated_secret_required, bot_not_configured, legacy_bot_forbidden, bot_configuration_unavailable, verification_in_progress, bot_lifecycle_suspended, verification_stale, bot_lifecycle_unavailable, invalid_bot_lifecycle_configuration. Map to bounded safe HTTP statuses without logging raw transport errors or URL/token.
- `admissionAllowed()` and `authorizeIngress()` are **always false**. Do not mount these as public routes or interpret health states as permission to admit. Any existing environment-token ingress path must remain disabled and not bypass the lifecycle. A later separately authorized, tested and certified cutover must implement registration, real header delivery proof, rate/tenant/payment checks and an explicit admission flag.

## Verification and states

Verification resolves the encrypted configured token internally only after owner/secret/configuration checks. It confirms token's ID prefix matches stored ID; then uses only official fixed Telegram getMe and getWebhookInfo endpoints, POST/no caching/no redirects, 8-second request timeout and bounded 16 KiB responses. Numeric bot ID, is_bot and configured username must match. A legacy ID or reserved legacy name is blocked; identity mismatch stops before getWebhookInfo. Telegram provider descriptions, arbitrary reported URLs, addresses, tokens and raw responses are never saved or returned.

The expected webhook is precisely the trusted origin + `/subscription/telegram`. Different host/scheme/port/path, query, trailing slash, percent encoding or fragment is not accepted. The only disclosed webhook URL is that safe expected URL; observed webhook is classified empty/exact/different/unknown. Pending counts and error timestamps are metadata. A custom certificate or recent delivery/sync error requires review; backlog is never dropped. **getWebhookInfo does not reveal/verify the secret header**; even perfect report is not certification.

States: unconfigured, secret_missing, configured_unverified, checking, verification_stale, identity_mismatch, provider_unavailable, webhook_unregistered, webhook_conflict, webhook_backlog, webhook_error, ready_for_certification, suspended. All responses explicitly include certified=false, admissionEnabled=false, webhookRegistrationEnabled=false. Health expires after 15 minutes. A token rotation, origin/secret change or identity change invalidates prior health. Suspension is sticky for same bot identity, even after token rotation, and requires a separately designed future recovery pathway.

A check reserves a revision/operation lease under the same advisory lock as credential configuration. It rechecks config revision, origin, secret fingerprint and owner before the second provider request and before committing the result. Concurrent, expired, stale or suspended claims cannot overwrite state. Each transition audits only safe metadata in the same PostgreSQL transaction; app role cannot delete lifecycle or rewrite audit.

## Tests

`node --test saas/tests/bot-lifecycle.test.js saas/tests/bot-lifecycle-postgres.test.js`

Synthetic test transport only, covering owner MFA, explicit confirmation, encrypted-token resolver, distinct secret, identity, exact webhook path, no admission or registration, failure/backlog/error states, config/secret rotation, stale lease and suspension. Real PostgreSQL isolated test runs only when SAAS_TEST_DATABASE_URL is set, using actual encrypted credential service and MFA-authenticated admin principal, synthetic Telegram responses and lifecycle migration. No real Telegram or BotFather calls, payments, publication or production activation.
