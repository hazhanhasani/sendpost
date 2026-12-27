# Single-tester customer bot pilot
The public SaaS bot remains suspended and commercial operations remain disabled.
The owner explicitly approved a private, 24-hour test. The pilot binds the independent
bot's encrypted credential revision, existing suspension revision, secret digest,
active super-admin, and one Telegram tester. It uses the actual onboarding wizard
and persistent sessions; registration is private, plan purchase and channel activation
are unavailable and no AI/publishing/payment requests occur.

A trusted operator validates the exact Telegram identity and matches three private
/start timestamps supplied by the owner (no offset, no backlog deletion). Capture the
identify result only in a protected variable. Insert the exact binding using the
bootstrap database role under the existing advisory lock after checking current
config, suspension, owner, and disabled commercial flags. Then register the exact
HTTPS webhook with the existing independent server secret; never replace a different
webhook or drop pending updates. Verification requires real authenticated delivery.
The app role cannot provision a pilot. The admin readiness screen's existing Suspend
action revokes it atomically; the gate also closes at expiry or token rotation.
Rollback: revoke the pilot row and preserve all stored state; production/public
admission remains suspended throughout. If necessary remove only this independently
configured webhook after confirming identity and exact URL, without dropping updates.
