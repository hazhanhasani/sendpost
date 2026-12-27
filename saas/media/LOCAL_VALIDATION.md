# Real local media adapter foundation (alpha11)

**Not production-certified.** This module is a fixed-command integration, not installed on the actual VPS. It supports initial certification only for strict 8-bit RGB/RGBA non-interlaced PNG, PCM16 WAV, and plain UTF-8 text. All other formats (JPEG/WebP/MP3/MP4/PDF, even if the earlier header allowlist accepts them) fail closed until a full strict parser/sandbox audit is complete. No media retrieval, shell substitution, arbitrary command/URL/path, live uploads, mounted production media volume or external model spend.

```js
import {createLocalMediaAdapters} from './media/local-validation.js';
import {createMediaQuarantine} from './media/quarantine.js';
const {scanner,decoder}=createLocalMediaAdapters({
 scannerVersion: pinnedInstalledClamAVVersion, // exact distro version token
 decoderVersion: pinnedInstalledFFmpegVersion, // exact token e.g. 7.1.6-0+deb13u1
 timeoutMs, memoryBytes, cpuSeconds, maxOutputBytes // mandatory trusted resource caps
});
const quarantine=createMediaQuarantine({scanner,decoder,policy});
```

The scanner uses hard-coded `/usr/bin/clamscan` and stock `/var/lib/clamav` main/daily CVD/CLD only; checks pinned version and actual daily-signature timestamp via `clamscan --version`; requires definition freshness in configured policy both inside adapter and gate. It requests scan limits/alert-on-exceeded/encrypted, requires exit 0 plus exactly OK output for clean or exit 1 plus FOUND for infected, rejects any other output/status/error. It checks same version output before and after the scan. Use a protected dedicated scanner image and stock officially signed database update mechanism, with root-controlled updates quiesced/atomic outside requests, no update/fetch during scanning. Signature timestamp does not certify malicious signatures cannot evade detection. Never read or log raw scanner output beyond bounded internal parsing. Scanner receives authorized customer-supplied bytes only.

The decoder independently checks strict structure: PNG CRC, only IHDR/IDAT/IEND, exact bounded inflate, exact filter rows, no animation, metadata or trailing payload; WAV exact RIFF length, only PCM16 fmt/data, alignment/rate/channel/sample/duration, no trailing chunks; UTF-8 fatal decoding and bounded plain text, no markup or control/bidi overrides. PNG/WAV then require *real full decode* by fixed `/usr/bin/ffmpeg` with pinned version, forced demuxer, file/pipe-only protocols, map exactly one stream, one thread, strict error mode and no output files. UTF-8 text is decoded locally but requires the installed pinned decoder tool availability and namespace check. Probe-only success is not enough. This narrow allowlist intentionally rejects ordinary images with EXIF/ancillary metadata or WAV with tags rather than overclaim safe handling. Future derivatives need separate sanitization and scan. No inference, copyrighted music retrieval or real customer data.

Every subprocess is fixed `/usr/bin/prlimit` launching fixed `/usr/bin/bwrap` without shell, detached process group, no inherited secrets, all namespaces unshared (including network), dropped capabilities, readonly stock distro runtime and definitions mounts, readonly internally generated unique 0600 input file in 0700 /tmp directory, 32 MiB bounded temporary tmpfs, no host media volume or credentials, capped address space/CPU/open files/file size, bounded stdout/stderr and abort/deadline SIGKILL. Cleanup removes only own unique temp root. A non-cooperative or failed namespace cannot fall back to direct execution. Distro paths require standard usr/lib layouts, current bwrap with --size/--unshare-all, no host secrets in mounted distro folders. Dedicated container/service account plus hard cgroup memory, pids and disk limits and process-reaping verification are still required; bwrap and prlimit are not a complete security audit. Inner worker timeout does not override shorter aggregate quarantine deadline. Do not mount or weaken namespaces on production to work around an EPERM; provision a reviewed isolated runner/image.

## Verified disposable evidence and explicit certification

Ordinary test suite `node --test saas/tests/media-local-validation.test.js` covers strict container rejects, actual synthetic FFmpeg decoder when installed (test-only direct fixed CLI on generated files, **not** sandbox proof), strict ClamAV version parser, explicit resource budget and unsupported MIME deny. Nothing installs tools or definitions. Two real sandbox certification tests skip unless deliberately enabled, then absence/failure is a test failure:

```sh
# On an approved disposable isolated CI runner image only:
SAAS_CERTIFY_LOCAL_MEDIA=1 \
SAAS_CERT_CLAMAV_VERSION='<exact clamscan version token>' \
SAAS_CERT_FFMPEG_VERSION='<exact ffmpeg version token>' \
node --test saas/tests/media-local-validation.test.js
```

Prepare pinned distro packages (ClamAV, FFmpeg, bubblewrap, util-linux) and current official daily/main ClamAV definitions in that isolated runner; acquisition/setup must occur before runtime and independent of customer content. Do not use artificial local signature databases as official definitions or bypass sandbox. Cert tests include benign text and the standard harmless 68-byte EICAR test signature, clean synthetic one-pixel PNG and silent 100 ms PCM WAV. No real malware or personal files. Actual endpoint security must be separately reviewed. No external scan API, subscription, or auto-install.

Current workstation evidence: FFmpeg 7.1.6 present, direct test-only full decodes pass; ClamAV executable and stock DB absent. bwrap namespace creation fails NETLINK_ROUTE EPERM even in isolated command context. Explicit opt-in was attempted and failed closed on both scanner and namespace-bound decoder; **no actual EICAR detection or sandboxed FFmpeg certification claimed**. Root can enable explicit dedicated CI only when dependencies and namespace protections truly available, and must monitor resource cost before enabling. ProductionCertified remains false. Media admission continues disabled until real isolated certification, current database update health, backup/reconcile and storage limits, request authorization/volume, and actual production safety review.

Official refs: https://docs.clamav.net/manual/Usage/Scanning.html ; https://ffmpeg.org/ffprobe-all.html ; https://ffmpeg.org/ffmpeg.html .
