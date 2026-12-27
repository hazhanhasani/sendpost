# First-admin browser enrollment

Run `0002-enrollment.sql` after `0001-admin.sql`. Construct the service using the same
32-byte server-only master key used by `createAdminAuth`. `issueToken()` is an operator-only
method (call via the trusted server process or separately audited operator action, never
an HTTP endpoint). It returns `{token,expiresAt}` once. Deliver to the verified owner in
an HTTPS URL fragment, not query/path. No tokens, password, seed or OTP in logs, tickets,
analytics, redirects or third-party requests. The browser removes the fragment from
history immediately, holds the token in memory, and sends JSON only to the same-origin
HTTPS POST endpoint. Use Cache-Control: no-store, Referrer-Policy: no-referrer, strict CSP,
no external resources, origin validation, tight body limits and generic denial messages.

`enroll({token,username,password,seed,otp,clientKey})` returns null for rejection or `{adminId}`
for first setup. The client provides a Base32 seed (20–64 random bytes from a trusted
password manager, or browser WebCrypto without external network) and a current six-digit
TOTP code. `clientKey` is a trusted peer identifier derived server-side, not from arbitrary
forwarded headers. The token defaults to 15 minutes; reissue invalidates previous tokens.
Per-IP and per-token attempts are limited. The service validates before scrypt and rechecks
expiry, first-admin status and OTP inside a transaction with the same exclusive admin-table
lock as the offline CLI bootstrap. OTP used in setup is marked consumed; wait for the next
30-second code for normal login. Enrollment never issues a session. Existing or disabled
admin blocks setup, including after token issue. Do not mount setup POST in non-HTTPS mode.

Keep operator tokens and browser forms out of logs. Do not use the setup path as a password
reset or delete existing administrators to recreate the first-admin account. Test production
reverse proxy TLS and origin controls before issuing an actual token. Periodically prune
expired enrollment rows through a trusted maintenance task.
