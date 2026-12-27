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
- UI data scope is read-only presently except verified Mini App login; adding mutation controls requires corresponding server permissions, transaction handling, CSRF, safe confirmation and production tests.

Private data stays in page memory, not local storage. Preferences only (locale and theme) are stored locally. API and DOM code reject untrusted URL routing and never use HTML injection. Test with `node --test saas/tests/web.test.js`. Server integration and production deployment must be independently verified.
