# SendPost Subscription dashboard

Server-rendered static HTML plus dependency-free application JavaScript and CSS. Mount the files at:

- GET `/subscription/` → `index.html`
- GET `/subscription/style.css` → `style.css`, Content-Type: text/css
- GET `/subscription/dashboard.js` → `dashboard.js`, Content-Type: text/javascript

Use HTTPS and set Content-Security-Policy restricting default-src, connect-src, and style-src to self, script-src to self and only the official Telegram SDK endpoint (telegram.org), object-src none, base-uri none, and frame-ancestors as appropriate for Telegram Mini App. Do not frame untrusted third parties. No analytics, external fonts or third-party business assets.

## API contract

- GET `/subscription/api/session`: verified server session. Response `{user:{displayName,role},tenant:{name}}`. No client-side role setting. Unknown roles fail closed. 401 when not authenticated.
- POST `/subscription/api/auth/telegram`: `{initData:string}`; backend must verify Telegram's signature, auth_date and bot identity, issue scoped session cookie, and bind the Telegram account to the correct tenant. Never trust initDataUnsafe. Login will re-fetch session. Standalone visitors without valid session see the restricted state.
- GET `/subscription/api/dashboard`, `channels`, `subscription`, `usage`, `schedule`, `drafts`, `posts`, `sources`, `ai`, `profiles`, `analytics`, `payments`, `wallet`, `support`, `settings`: scopes from authenticated session.
- GET `/subscription/api/admin/dashboard`, `users`, `channels`, `plans`, `financial`, `providers`, `prompts`, `queues`, `system`, `audit`, `support`: role checked server-side. UI filters navigation as defense in depth only.
- Each content view response: `{metrics:[{key:"published",label:"Posts sent",value:0}], columns:[{key:"state",label:"State"}],items:[{state:"draft"}]}` (shape illustration, not production data). Optional fields default to empty arrays. Values must be scalars. Sensitive data must never be present in response rows, even if not in display columns.
- Return 501 for an unimplemented product route, 403 forbidden, 503 for real unavailable dependencies. No synthetic data or magic success states. An empty successful response shows explicit empty state. Client never interprets API error as zero.
- Customer mutation endpoints POST `support {subject}`, `drafts {channelId,body}`, `settings {locale}`, `channels {channelId,paused,timezone,quietStart,quietEnd,publicationMode}`, `sources {channelId,kind,uri,permission:'pending'}` accept only authenticated scoped users and the session-provided CSRF token as X-CSRF-Token. Must return `{ok:true}` only on committed success. Mutations never send content, fetch sources or run inference. Automatic publishing cannot be enabled by this form. Channel settings require the GET channels payload to include both quiet_start and quiet_end, avoiding accidental overwrite.
- POST `/subscription/api/auth/admin`: explicit sign-in with `{username,password,otp}`, server-enrolled MFA required. Password and code are not persisted locally, cleared on every attempt. On confirmed success re-fetch session; no fabricated role.
- POST `/subscription/api/auth/logout`: CSRF-protected session invalidation; return `{ok:true}` on actual logout. No implicit Telegram sign-in after logout.
- Administration remains scoped read-only unless additional verified mutation controls are implemented.

Private data stays in page memory, not local storage. Preferences only (locale and theme) are stored locally. API and DOM code reject untrusted URL routing and never use HTML injection. Test with `node --test saas/tests/web.test.js`. Server integration and production deployment must be independently verified.

## Release notes
For every subscription release, update `package.json`, its lockfile, and `web/release.json` together. The release JSON must describe **only that release** in Persian, Sorani and English (1–8 short plain text bullet items per locale). The public version endpoint binds the notes to the actual installed asset revision; the browser rejects mismatched notes and displays them once after authentication. No account data, provider secrets or historical release notes belong in that file. CI rejects mismatched package/release versions.

Manual text draft management: GET drafts reports `editable` only for unqueued draft-state text without source or AI review provenance. POST draft-manage uses the exact selected expectedBody, channel and post ID; action edit takes the new body and checks active channel entitlements and duplicates, action discard requires explicit confirmation and retains the cancelled record. Client and server enforce session/CSRF and scoped membership. Neither action runs inference, queues or publishes.
