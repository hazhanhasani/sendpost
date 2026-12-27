# Media quarantine validation foundation (alpha10)

Uploads are **disabled by default** without a trusted scanner + full decoder adapter. No customer-facing routes, scanner binaries, external providers, command execution, persistent quarantine files, customer uploads, or real malware scans are included in this alpha. Synthetic tests validate the fail-closed orchestration only. The existing private media library remains non-public.

## Runtime contract

```js
import {createMediaQuarantine} from './media/quarantine.js';
const quarantine=createMediaQuarantine({
 scanner:{id:'approved-scanner-id',version:'pinned-version',inspect:trustedScan},
 decoder:{id:'approved-decoder-id',version:'pinned-version',inspect:trustedDecode},
 policy:{timeoutMs,maxConcurrent,maxFileBytes,maxDefinitionAgeMs,maxPixels,maxDecodedPixels,maxAudioSamples,maxFrames,maxDurationMs,maxAudioChannels,maxSampleRate,maxStreams,maxPages,maxTextChars}
});
const media=createMediaService(createMediaRepository(pool),{storage,limits,quarantine});
```

All policy fields are required positive integers with conservative hard security ceilings (see module). Decoder adapters take fixed data-only args {bytes:Buffer,mime,kind,sha256,signal,limits}. Neither adapter receives file names, URLs, credentials, tenant IDs, user text fields, shell commands or filenames. No output is allowed to specify commands or external targets. Provider/engine identity is trusted server configuration, id/version safe bounded labels. Caller-supplied arbitrary scan objects cannot bypass gate: only instances branded by createMediaQuarantine are accepted. Each inspection receives its own byte copy; mutation, mismatched digest, timeout, scanner error, unknown verdict, stale/future definitions or suspect content fail closed. Body bytes must originate from an authorized customer upload, never copied remote music.

Scanner returns {verdict:'clean'|'infected',digest:SHA256-of-exact-input,definitionsUpdatedAt:epoch-ms}. Definitions freshness is bounded by configured policy. Scanner runs before decoder, no decoder call after failed scan. Decoder returns {digest,mime,kind,fullyDecoded:true,activeContent:false,embeddedFiles:false,privateMetadata:false,trailingBytes:false,metadata}. Decoder must fully parse/decode all bytes, not just echo a MIME header or MIME guess. This gate rejects extra/unexpected typed metadata keys and incorrect flags. Accepted typed metadata:
- image PNG/JPEG/WebP: {width,height,frames}.
- WAV/MP3: {durationMs,channels,sampleRate,streams}.
- MP4: {durationMs,width,height,frames,streams,audioChannels,sampleRate}; no audio requires both 0.
- PDF: {pages}.
- UTF-8 text: {chars}, also locally verified exact character count.

Decoder must enforce limits *during* parsing/decompression and reject ambiguous files, polyglots, attachments, active content, trailing payloads and private metadata (e.g. location tags) rather than simply claim absent. Gate validates reported dimensions, total decoded pixels, duration, audio samples, sample rate, streams, frame/page/text count. Original exact input bytes are stored unchanged only after clean scan and full decode; image derivatives for web/publication still require separate safe re-encoding and fresh scanning. PDF and media never rendered inline as active browser content.

Actual scanner+decoder must be isolated least-privilege worker/sandbox with fixed approved binaries and data-only transport, no network/credentials/writable shared storage, CPU/memory/temp quota and hard deadline with kill/reap. Promise timeout and AbortSignal alone cannot interrupt event-loop-blocking native or synchronous work; adapters must be genuinely async and cooperative. A hung adapter occupies admission capacity until settled; no new work allowed past concurrency cap. No unapproved scanner/provider automatically installed.

## Persistence and behavior

Media service checks tenant membership, verified channel, active plan and caps before any inspection; quota denies before scanning (except intended dedup verification). Rechecks exact purchased entitlement after scan, before storing. Duplicate input is re-scanned/revalidated, no cached clean or legacy row bypass. Only bounded internal scanner/decoder IDs, versions, timestamps are persisted in `saas_media_assets.validation` via 0002 migration; digest, raw content, raw decoder metadata and provider errors not exposed through metadata. Legacy rows remain validation=NULL; existing authenticated private read/remove control is only for data portability/deletion and **not** authorized publication. Infected or rejected retries cannot create or modify any asset. A fresh certification gate for future publishing is still required, including revalidation when definitions or policy age out. No untrusted quarantine bytes reach persistent disk on failed scan. No automatic cleanup/publication.

`quarantine.status()` exposes only configured booleans, inFlight, maxConcurrent and productionCertified:false; config/fixture success does not imply actual verified readiness. Readiness remains blocked until real pinned approved scanner & decoder, definition updates/failure recovery, isolation, adversarial fixtures, actual clean and malware test samples, private storage path and physical capacity, backup/restore/reconciliation, real upload provenance and authentication/CSRF/rate-limit integration, and production certification. Duplicate media, old rows, and internal trusted data portability are not automatic publish authorizations. See private storage README and infrastructure readiness report. No new costs, no live external access.
