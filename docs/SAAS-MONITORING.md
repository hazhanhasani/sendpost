# Subscription monitoring (alpha.9 foundation)

This server-side module observes only the **API container**. It is not host or VPS monitoring and does not discover other containers, read secrets, expose file paths, execute commands, inspect Docker, or notify external services. An administrator-only authenticated read route must call it; do not expose this information through the public health endpoint.

- API process uptime, RSS and JavaScript heap, plus process CPU delta in cores.
- cgroup v2 current memory, memory limit, CPU quota and measured CPU delta. Missing/interrupted reads are unavailable; an unlimited cgroup limit is null. The first CPU observation has no delta, so its usage is null.
- `statfs('/')` root filesystem total/available bytes and effective nonavailable percentage. This describes the API root mount, **not** PostgreSQL volume capacity or VPS disks.
- Database and Redis probes return explicit ready, not_ready or unavailable. The application supplies fixed internal probes; a false result is not_ready and a timeout/exception is unavailable. No exception contents are returned.
- Worker heartbeat is a fixed Redis key `sendpost:saas:monitor:worker:v1` with expiration 35 seconds. Only the trusted worker writes it after completing its current readiness pulse. It is ready aged under 30 seconds; stale before key expiry; missing after expiry/absence; invalid on malformed or future timestamp; unavailable if Redis fails. The API sees age only, never raw values. This is separate from the existing local Docker worker heartbeat. No external writable endpoint or change to Compose is needed.
- Samples have a five-second cache, single-flight reads, bounded one-second dependency timeouts, and a single pending operation per probe. A timed-out driver promise is not assumed cancelled, so repeated requests don't stack probes while it remains pending.
- No metric is extrapolated from configuration or fabricated. Percentages can exceed 100% if a cgroup measurement/window actually exceeds its limit; the interface should not clamp away evidence. Missing means unknown, not zero.

Integration:
```js
import {createMonitoringCollector, createWorkerHeartbeat} from './monitoring/index.js';
// API: use existing authenticated/read-authorized admin route and existing clients.
const heartbeat = createWorkerHeartbeat(redis);
const monitor = createMonitoringCollector({
  checkDatabase: async () => { await pool.query('SELECT 1 FROM saas_migrations LIMIT 1'); return true; },
  checkRedis: async () => redis.isReady && await redis.ping() === 'PONG',
  heartbeatReader: () => heartbeat.read()
});
const result = await monitor.sample();
// worker: separate instance; call only after successful DB, Redis, runner and local heartbeat pulse.
await heartbeat.beat();
```

The optional worker monitoring stamp must not replace the local Docker readiness check; a failed monitoring write returns false and ages out naturally. Keep paid processing, admission, and legacy publishing flags unchanged. Fixture tests cover metric arithmetic, missing and malformed inputs, deterministic CPU deltas, cache, timeout and Redis scope/TTL. No live VPS mutation or host-metric certification is implied. A future host monitor would require separate least-privilege exporter, explicit authorization and its own security review.
