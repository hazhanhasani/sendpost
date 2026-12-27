# SendPost on a single VPS

The VPS engine reuses src/index.js and src/schedule.js. Node 24 supplies the SQLite driver. The existing private Python panel still owns its Telegram client session and image branding. A deployment never mounts the session or the panel password file into the Node process.

## Validate a build

Use Node 24 and Git for npm run check and npm test. The tests exercise SQLite batch rollback, HTTP isolation, webhook authentication, manual jobs across restarts and scheduled slots. Run the existing panel suite and deploy tests with the pinned panel dependencies. From the repository root build the runtime with docker build -f vps/Dockerfile -t sendpost-engine:VERSION . using a reviewed commit. Only the package manifest and JS sources enter the runtime.

## Contracts

* Run one instance, non-root UID 10001, read-only filesystem, no Linux capabilities, no access to the Docker socket. Publish port 8080 to loopback only. Caddy should proxy the exact /telegram path from HTTPS. All other paths on this listener return 404.
* Mount a dedicated persistent /data. The existing, verified editorial.sqlite3 is required. Keep its WAL and SHM beside it. jobs.sqlite3 stores due times and undelivered manual requests. The process holds an exclusive SQLite file lock for its lifetime. Never copy a live DB file without its WAL. Use SQLite backup.
* Mount /config read-only. panel.sha256 holds the lowercase SHA-256 of the existing private panel token. Supply runtime.json via a protected server file with TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, TELEGRAM_CHANNEL_ID, TELEGRAM_OWNER_ID and FREEMODEL_API_KEY. Never commit, print or send values to diagnostics. Use the same bot and approved destination. Rotate the webhook secret only when no consent entries depend on it, or complete consent migration first.
* Mount only the panel data subdirectory engine at /run/editorial in the engine. The socket engine.sock is private. GET /health there returns active, configured, pending, queued, running and next. /panel-api/* also requires the panel bearer. The public web server must never proxy to that socket.
* The panel reads backend.mode within its existing data directory. The panel uses the local socket by default. Only the value vps or an absent marker permits calls. The value draining or any unexpected value blocks editorial calls. No cloud endpoint is compiled into the current panel. Write the marker atomically and retain it across upgrades. The panel continues to produce a separate read-only pair of verified replicas. It never writes to the primary file.

## Backups

On the target host install backup.py in /opt/sendpost-vps and create /opt/sendpost-vps/daily with mode 0700 owned by root. Install the two service and timer files in /etc/systemd/system and reload systemd. Test the service before enabling the timer. The daily timer runs at approximately 01:00 UTC. SQLite online backup captures committed WAL changes. Seven dated copies are kept locally, with no bot credentials, session or jobs queue. A successful integrity check alone does not establish that a restore is current. Confirm the last published message IDs and reservations before any production restore.

## Cutover and recovery

For historical migration from the old Worker use the bridge release for steps 1 to 4, then install the socket-only panel. Fresh VPS installations already use only the socket.

1. Preserve the active Cloudflare version, flags, old endpoint and a private validated replica. Rehearse on an isolated copy without a live marker. Compare all tables and sequences. An unauthenticated status request must fail. Confirm the next local time, media quotas, identity and database checks.
2. Choose a quiet interval. Stop the old scheduler from publishing and temporarily drain panel writes. Quiesce Telegram deliveries without discarding queued updates. Drain in-flight requests. Resolve any sending state. Require two stable authenticated snapshots, matching checksums, a consistent schema, no pending jobs and a successful integrity and foreign-key check. Preserve the original D1 data and existing Telegram session.
3. Build the new writable primary from the final snapshot in a separate directory. Restore the original pause flag locally. Check the socket and the private status with the live marker absent. Stage Caddy before touching the webhook. Verify the panel reaches the local backend. Switch Telegram using setWebhook with a secret token and drop_pending_updates false. Confirm getWebhookInfo reflects the exact new URL.
4. Only when the original writer is inactive, atomically install /config/enabled containing live. Confirm authentication rejection on the public webhook, the configured channel and bot, a future alarm, successful branding, model access and local snapshots. Disable the old Worker endpoint and ensure the old Durable Object cannot re-arm. Keep the old data and rollback version. DNS and TLS can remain in place.
5. If any step fails before cutover, restore the original settings and route. If the endpoint already moved, keep deliveries pending and recover locally with the last known good build and the same database. Never resume stale D1 once the VPS accepted writes. Reconcile update IDs, generation and media reservations, uncertain sends and all later data before a reverse migration. Never automatically repeat an ambiguous send.
6. For upgrades, retain the previous image. Build from a reviewed commit and re-run tests, stop the old engine gracefully and start the new engine against the same volumes. Health-check before proceeding. A new panel image is installed separately by the existing verified updater. Backups on one host do not protect from loss of the host.
