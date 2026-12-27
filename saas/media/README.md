# Private media library foundation (alpha9)

This module stores only customer-supplied bytes after explicit permission. It does not retrieve external URLs, Telegram media, protected music, submit model calls, create public links, publish posts or expose web upload/download routes. Never pass arbitrary input application paths. The endpoint/operator must verify the customer's identity and authorized upload provenance independently of fields in a user payload, and enforce CSRF, request size, rate and concurrency limits.

```js
import {createPrivateMediaStorage,createMediaService} from './media/index.js';
import {createMediaRepository} from './media/postgres.js';
const storage=await createPrivateMediaStorage({
 root:'/var/lib/sendpost/media', // private dedicated volume, canonical path
 masterKey:serverSecretBuffer32, // separate from bot/provider keys; never from user
 maxDiskBytes:configuredVolumeCap, minFreeBytes:configuredReserve
});
const media=createMediaService(createMediaRepository(pool),{
 storage,limits:{maxFileBytes, maxTenantBytes, maxTenantAssets}
});
```

All limits mandatory positive server configuration (minFreeBytes may be zero in isolated tests only). Each active purchased immutable subscription must also contain explicit `limits.media:{maxFileBytes,maxTenantBytes,maxTenantAssets}`. Missing media entitlement denies upload. Effective per-tenant limits are min(server, plan snapshot); 32 MiB/file and 1000 assets/tenant are additional bounded-memory/listing safety ceilings. Root billing validation/editor must add this plan field deliberately; existing plans are not silently changed. Physical cap includes encryption overhead and orphan/pending files. No customer-facing usage enabled now.

Scope is {tenantId,actorId,channelId} from trusted authenticated session and selected verified tenant channel. Channel ID may be a Telegram negative ID. Methods:
- upload({...scope,bytes:Buffer,mime,filename,consent:true,rights:'owner_provided'|'permission_granted'|'license_verified',evidence}) -> {ok,duplicate?,asset?,code?}. Requires active same-tenant member customer/channel_manager, verified channel and active subscription. No remote URL.
- list(scope) -> metadata array (no digest/paths/evidence).
- read({...scope,assetId}) -> {asset,bytes} or null, trusted authorized server adapter only. Tamper/missing storage is an error, never fallback to fetching.
- remove({...scope,assetId}) -> boolean; deliberate user-authorized deletion. Read/list/remove permit same-tenant members after expiry/unverification for privacy and data portability. No cross-tenant read or wrong actor access, including when guessing an ID.
- Metadata {id,filename,mime,kind,size,rights,createdAt}; ID is random UUID; no storage key/URL. Audit action media.upload/media.remove only, no bytes/evidence.

Allowlisted MIME + filename extension + bounded signature checks: PNG/JPEG/WebP, WAV/MP3, MP4, PDF/plain UTF-8. These checks are *not* full decoding, copyright proof, malware scanning or active-content sanitization; before enabling any upload/publication, require actual media decoder validation, image resampling and safety scanner/quarantine as appropriate. PDFs and all other documents must never be embedded as active web content; if later authorized for download, use attachment, nosniff, no-store, exact same-tenant authorization for every request. Do not mount directory as public static files. No HTML/SVG/archives/executables accepted. The library stores original authorized bytes unchanged.

Storage root pre-create in dedicated non-public volume, owned by dedicated Linux service UID mode 0700, canonical/no symlink parent components, inaccessible for writes by other processes/tenants. All writer instances sharing a volume must use the **same PostgreSQL DB and advisory lock**; no side writers or direct file operations. Restrict PostgreSQL runtime grants and FORCE RLS; add media/migrations to explicit migration scanner and require schema version before enable. AES-256-GCM random nonce, HKDF-separated encryption and HMAC dedup keys; authenticated AAD tenant/channel/id/MIME/size. Same-scope content dedup only. Files mode 0600, random ID names, no filename-derived path, no symlink/hardlink access, atomically linked durable write with fsync. Directory identity checked; private root ownership is required for race safety. Physical cap plus reserve checked before writing under global database lock. Use encrypted backups of both metadata and files and separately protected key backup; restore and verify on disposable environment before relying on backup. Key loss means bytes cannot be recovered; do not rotate without migration/verified restore.

File + database are separate durability domains. Successful file write before DB commit may leave orphan on interruption or ambiguous commit; it remains private, counts toward volume cap and never becomes visible without metadata. Unlink before metadata commit can leave a stale private metadata row on crash; read fails closed and authorized remove can retry missing file. A crash during atomic link can leave a two-link pending pair; capacity fails closed. Never auto-delete guessed files; planned recovery must quiesce all media operations, verify backed-up metadata against private files, reconcile authenticated objects and remove only verified orphan/pending artifacts with owner authorization. No automatic GC or key-rotation claimed. Channel deletion restricted until media explicitly removed; backup retention is separate from deletion of primary bytes. Production activation remains blocked on provisioned private volume, explicit caps and plan field, malware/decoder gate, recovery + backup/restore drills and route/auth/security review.
