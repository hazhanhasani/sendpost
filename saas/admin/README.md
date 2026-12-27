# Admin security contract

The central Admin identity store is separate from all customer Telegram sessions.
Apply `migrations/0001-admin.sql` after database initialization. Without an explicit
32-byte (`64` hexadecimal chars) `SENDPOST_ADMIN_MASTER_KEY`, admin access must not
be enabled. Protect this master key with a server-managed secret and encrypted backup;
no defaults, no seed or password in command arguments or logs.

Create the first administrator only from an access-controlled interactive TTY. Have a
trusted password manager create a cryptographically random Base32 seed (20–64 bytes)
and enroll it into an authenticator. With `DATABASE_URL` and `SENDPOST_ADMIN_MASTER_KEY`
provided through server secret injection, run `SENDPOST_ADMIN_BOOTSTRAP=1 node saas/admin/bootstrap.js`.
Enter username, a unique strong password, seed, and current OTP at the hidden prompts.
Bootstrap refuses a database containing any admin. Do not pipe input or print keys.

`createAdminAuth(createAdminRepository(pool), {masterKey: Buffer.from(keyHex,'hex')})`
requires a verified server-only `clientKey` for login rate limiting (actual peer IP or
carefully configured trusted reverse proxy, never arbitrary client headers). Login returns
null on denial or `{token,csrfToken,expiresAt,principal}`. The server must issue the token
only in a dedicated `__Host-` Secure, HttpOnly, SameSite=Strict, Path=/ cookie; never use
localStorage or share with customer auth. Use `authenticate(token)` on every request;
`canAdmin(principal, permission)` only accepts a principal authenticated by this module,
not deserialized or customer-supplied JSON. Check `validCsrf(token, csrfHeader)` and Origin
on all modifying browser requests. Handle errors with generic messages, never log
request bodies/session cookies/passwords/OTP. Apply login request-body and IP limits at
reverse proxy too. Logout revokes server-side token.

The adapter provides `pruneExpired(date)` for sessions/rate rows; schedule it periodically.
Audit rows are limited action codes and admin IDs. Retain appropriate audit history;
rotate master key only through explicit offline encrypted-seed migration. Password reset,
admin management, recovery codes, and deployment integration are not implemented here.
