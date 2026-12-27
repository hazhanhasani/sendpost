# Independent customer bot credential

This is an isolated provisioning service; installing it does **not** create a bot in BotFather, set a webhook, admission flag, payment flow or delivery mode. It calls Telegram's official `getMe` endpoint only during owner-initiated configuration. The existing editorial bot is not touched.

## Integration

After the existing core/admin migrations, register `bot/migrations` in the SaaS migration runner and apply `0001-bot-config.sql` as the dedicated migration user. No row or feature flag is inserted. Keep database and application backups encrypted and retain the master encryption key separately.

```js
import {createBotConfiguration,createBotConfigurationRepository} from './bot/configuration.js';
const config = createBotConfiguration(createBotConfigurationRepository(pool), {
  masterKey: Buffer.from(env.SAAS_MASTER_KEY, 'hex'),
  legacyBotId: env.LEGACY_BOT_ID, // verified stable numeric ID, never the existing token
  legacyUsername: 'AweneyJiyanBot',
});
```

- `configure({token,principalId})`: only from an authenticated owner-only POST with CSRF protection, secure SameSite/HttpOnly session and an appropriate re-auth/rate-limit policy. Never take `principalId` from form input; use the authenticated central-admin UUID. The service rechecks active `super_admin` before outbound verification and again while writing. Return only metadata.
- `status({principalId})`: read-only, owner-only, returns `{configured:false}` or `{configured:true,botId,username,revision,verifiedAt,updatedAt}`. Does not select or decrypt ciphertext.
- `resolve()`: trusted server runtime **only**. Returns null when no bot is configured or the above metadata plus plaintext token. Never expose this method as a route, response, log, diagnostic, remote command output or client asset. Do not mount arbitrary method dispatch over the service object.
- Configuration errors are sanitized fixed messages/codes: `permission_denied`, `invalid_bot_token`, `legacy_bot_forbidden`, `bot_verification_failed`, `bot_identity_change_requires_migration`, `bot_configuration_unavailable`; initialization throws `invalid_bot_configuration`. Map them to safe 4xx/5xx in the admin API.

The admin form should use a password field, never echo/reset it from server, clear entered token after submission, disable request body logging and avoid analytics on the settings route. Use HTTPS and `Cache-Control: no-store`. Do not prompt for the token in chat or commit it to GitHub. Do not log outgoing Telegram URL strings: Bot API tokens are part of the URL.

## Security model

- Stable legacy ID validated from trusted operator configuration and independently rejected by both ID and case-insensitive reserved legacy username, including any supplied operator alias. Invalid/missing legacy ID is a fail-closed initialization error.
- Only a syntactically valid token is sent to the fixed official Telegram HTTPS host; redirect forbidden, 8-second timeout, 16 KiB bounded response. The result must report a bot, matching numeric ID and safe username. Errors never preserve raw provider details.
- Server master key is 32 bytes. HKDF derives an independent key for this capability. AES-256-GCM uses random 96-bit nonce and AAD binding scope, bot ID, exact verified username and revision. Authentication tag validated on read; incorrect key or tampered metadata/ciphertext fails closed.
- The owner row is locked during the final transaction. The singleton write is serialized using a PostgreSQL advisory lock, guarded against identity/revision overwrite, and the audit row commits atomically. The application role receives no delete privilege on singleton and no update/delete privilege on audit. Audit contains identity metadata and admin UUID only.
- Same bot-ID token rotation is supported and revisioned. Changing to another bot ID requires separate controlled migration, because existing update identifiers and customer bot relationships must not be mixed.
- Resolve validates the decrypted token's numeric ID again. Secret storage does not enable any ingress, registration, publication, billing or AI flag. Activation and webhook configuration must follow a separately verified staging/cutover procedure.

## Tests

`node --test saas/tests/bot-configuration.test.js`

Synthetic data only. Tests exercise authorized fixed endpoint, no leaked token, invalid syntax, preflight and final authorization, legacy protection, provider validation, encryption, status metadata, rotation, tampering and rollback on audit failure, PostgreSQL parameterized transaction behavior. No production key, token or Telegram API call was used.
