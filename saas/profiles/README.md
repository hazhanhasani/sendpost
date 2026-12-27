# Customer Content Profile

This module owns validated customer-editable content preferences, profile revision CAS and explicitly consented text style samples. It has no provider token, Telegram network client, automatic publishing or live inference. Existing publication mode, channel verification, pause state, commercial entitlements and central prompt management remain authoritative elsewhere.

## Migration and server integration

Add `profiles/migrations` to the SaaS migration runner after core/billing migrations. The migration adds `saas_channels.profile_revision` (default 0, no existing profile rewrite) and a tenant-isolated FORCE RLS sample table. It does not activate or unpause channels.

```js
import {createProfileRepository} from './profiles/postgres.js';
import {createProfileService} from './profiles/service.js';
const profiles=createProfileService(createProfileRepository(pool));
```

All API actions must derive `tenantId` and `actorId` from authenticated customer/channel_manager session and require CSRF for mutations. The repository independently rechecks active tenant membership, verified channel and current immutable subscription plan within a transaction. No customer-supplied plan limits, model, prompt, channel identity, role or publication controls are accepted. Suggested routes/actions:

- GET `profiles`: `profiles.list({tenantId,actorId})`; rows `{channelId,title,revision,profile,limits:{postTypes,maxChars}}`. Unconfigured or unsafe legacy profile projects to null; dashboard may prefill a default.
- POST `profiles`: `profiles.update({tenantId,actorId,channelId,expectedRevision,profile})`. Accept channelId, expectedRevision (integer 0..2147483646) and only the profile shape below. Response `{ok:true,channelId,title,revision,profile,limits}` or `{ok:false,code:'profile_conflict'|'invalid_profile'|'profile_not_available'}`. CAS protects concurrent edits; on conflict reload and review, never blindly overwrite.
- POST `profile-samples`: `profiles.addSample({tenantId,actorId,channelId,text,consent:true,rights,evidence,expiresAt,attribution?})`. User must affirm they own/have permission/license for the **text** sample and permit style analysis. Rights enum owner_provided, permission_granted, license_verified; evidence 1–400 codepoints, text 1–2000 codepoints (max 8000 bytes), optional attribution up to 200; future expiry required (max 90 days). Max 20 active samples per channel, SHA-256 dedup. No Telegram history fetch, audio acquisition, embedding, or external provider transmission.
- GET authorized sample list: `profiles.listSamples({tenantId,actorId,channelId})` returns the customer's own currently unexpired sample text/metadata or null if denied.
- POST `profile-sample-revoke`: `profiles.revokeSample({tenantId,actorId,channelId,sampleId})` removes the text and records metadata-only audit. List/revoke remain available to authenticated managers even after expiry of subscription or loss of channel verification, to protect privacy.
- Trusted internal `profiles.styleHints({tenantId,actorId,channelId})`: active subscribers only; returns numeric averages for >=3 consented, unexpired samples, with trust=aggregate_only. No example sentences, raw corpus, model training, provider submission or source copyright claims.

## Validated profile

```js
{
 language: 'ckb',
 topic: 'culture',
 style: 'literary',
 tone: 'literary',       // optional, defaults to style
 minChars: 20,
 maxChars: 300,
 emojiPolicy: 'minimal',
 emojis: ['🌿'],
 hashtags: ['کوردی','life'],
 signature: '🌿 ئاوێنەی ژیان | @AweneyJiyan',
 types: ['text','image'],
 restrictions: ['No politics'] // optional short labels
}
```

Required except tone/restrictions; unknown keys rejected. Language supports fa, ckb, kmr (kept distinct), en, ar, tr, de and safe ICU-recognized BCP47 locale codes (e.g. es-es, zh-hant-tw), no private-use/extension/prose. Topic/style/tone/restrictions plain short labels 1–120 codepoints. Length bounds 10..3000, min<=max and max restricted by immutable plan maxChars or ai.maxChars. Emoji policy none/minimal/balanced/expressive; at most 12 validated single-grapheme emoji, empty list when none. Hashtags up to 8, optional # stripped, Unicode L/M/N/underscore, 1–40 codepoints with letter/number. Signature plain max160 codepoints/two lines, optional literal @handle, no URL or markup. Types unique, nonempty subset of text/image/album/video/poll/file/mixed/audio and plan postTypes. Restrictions up to 10. Stored preferences do not imply that media generation or publishing for that type is operational.

`normalizeLegacyProfile(raw,limits)` projects only known content fields from old onboarding JSON and fills safe defaults, dropping raw references/prompts/keys unrelated to editorial settings. For bot activation, use this trusted projection or equivalent validator under the current paid subscription transaction; reject null and preserve independent channel controls. If replacing an already registered channel profile, increment profile_revision. Onboarding source references are not permission approvals. Source ingestion and generation remain separate.

## Customer bot integration

The existing private customer bot now offers content → profile → verified channel → editable fields. It validates draft settings locally, saves only after explicit button and current Telegram channel permission check, and handles profile revisions. Custom onboarding topic/style labels and locale codes use the shared validator. New onboarding supplies template defaults for content style settings; plan bounds still validated authoritatively by the activation adapter.

Supply optional store methods from trusted bot adapter:
- `listProfiles(userId)` -> `profiles.list({tenantId,actorId:userId})` using server-resolved tenant.
- `getProfile(userId,channelId)` -> same scoped get.
- `updateProfile({userId,channelId,expectedRevision,profile})` -> scoped service update above.
Without methods the bot returns unavailable, never pretends mutations succeeded. Do not retain bot session raw style samples before consent; sample API is separate until a dedicated consent-first bot flow is integrated.

No new formatting or AI output guarantee: draft engine currently consumes language/topic/style/tone/maxChars; enforcing min length, emoji/hashtag/signature/restrictions and actual media formats in reviewed generation/publishing requires separate integration and live certification. Never trust preferences as system instructions or budget authority.

## Verification

`node --test saas/tests/profiles.test.js saas/tests/profile-bot.test.js saas/tests/profiles-postgres.test.js`

Synthetic unit/state-machine tests, no network/real Telegram or payment. PostgreSQL test runs only when SAAS_TEST_DATABASE_URL points to dedicated CI test database; creates/disposes isolated schema and restricted role, applies actual migration, tests cross-tenant RLS, concurrent CAS, plan caps, sample consent and post-subscription privacy revocation.
