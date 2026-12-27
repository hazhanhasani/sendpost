# Manual customer text publication

This feature is independent from the editorial bot, billing, AI generation, automatic calendar execution and media uploads. Installation/migration does not enable it. The former environment switch `SAAS_PUBLISH_ENABLED=true` is still refused; the new owner-only Operations control is the explicit release gate. The worker only uses the current encrypted independent @post_airbot configuration and exact observed webhook release epoch, never a legacy/editorial credential. An unavailable or stale (>10-minute) observation suspends new sends. A token rotation, bot reactivation, emergency stop or changed admission generation requires a new owner activation and customer approval.

## Owner and customer workflow

1. Apply `queue/migrations/0002-manual-publication.sql` with the reviewed migration runner; verify `saas_manual_publication_admission` has revision 0 and enabled false on first installation. Existing queue rows retain null `publication_revision` and cannot send.
2. The owner with an active MFA session opens Settings / System health → Activate manual text publishing. It requires the exact status revision, current bot config revision, release epoch and explicit confirmation. No send happens during activation; only newly approved work is eligible. `customer_publish` and the separate persisted admission must both be active.
3. A customer with an active plan connects a channel as verified administrator/creator through the independent bot, chooses Approval mode and unpauses the entitled channel. Draft-only and automatic modes are not accepted by this runtime. Create a private text draft and open Publishing calendar → Queue text draft. Review the full exact content, choose a local date and expiry and explicitly consent **to real publication**. The API independently compares the exact reviewed body and current generation; missing/stale consent and the old staging API cannot enqueue for publication. Quiet hours, current rights and daily post cap are checked in the queue, not trusted from the UI.
4. The worker claims a due job under a durable fenced lease, verifies the exact channel type and ID, current approving user's Telegram membership and posting rights, and the independent bot's posting rights via official Telegram endpoints. It reauthorizes the single-use lease against current DB permissions/entitlement/source approval/generation and rechecks the bot binding immediately before sending the exact approved plain text (disabled link previews; no HTML/Markdown or arbitrary methods). Confirmed Telegram message ID and exact channel are required to count a send. Only explicit provider 429 rejection with valid `retry_after` is retried; unknown transport/provider responses become uncertain and are never replayed. A verified 400/401/403/404 is a known rejection. Unknown outcomes consume quota conservatively.
5. Emergency Stop publishing in owner Operations disables admission and rotates the generation and existing publication/planner/media switches in one transaction. In-flight HTTP requests may still complete; no distributed atomic stop is possible. Earlier queued work cannot resume automatically after activation, including legacy staging jobs; due stale jobs are marked cancelled on inspection. Create a fresh reviewed draft (not a replay of an uncertain delivery) for any intentional later publication. Maintenance pauses new sends via the existing independent channel-bot binding gate.

No automatic generation, planning-to-queue promotion, images, albums or other media sends are enabled by this feature. Other publication modes are intentionally out of scope. The worker performs one bounded attempt per tick in a separate loop from the readiness heartbeat; transport failures cannot masquerade as worker unavailability.

## Verification

`node --test tests/text-publication.test.js tests/publisher.test.js` runs the real fenced queue against disposable PostgreSQL WASM under a NOBYPASSRLS application role, and uses synthetic Telegram responses. It covers unauthenticated/forged owner or customer, default-off/legacy flag alone, old/stopped generation, exact consent and body, tenant isolation, bot release epoch, actor/bot permission, one-use transport permit and authenticated rejection classification. No production API keys or real sends. A separate reviewed real acceptance test on an authorized channel is required before claiming operational live delivery.

Read-only metadata after migration:

```sql
SELECT revision,enabled FROM saas_manual_publication_admission WHERE singleton=1;
SELECT name,enabled FROM saas_feature_flags WHERE name='customer_publish';
SELECT publication_revision, count(*) FROM saas_queue_jobs GROUP BY publication_revision;
SELECT state,count(*) FROM saas_jobs GROUP BY state;
```

Rollback: first stop publication using the owner operation, verify both gates false, wait for or conservatively classify existing fenced leases, preserve immutable queue/job/post and receipt records, then use the existing reviewed package rollback. Do not remove the admission migration from history or replay ambiguous sends. A downgraded binary's legacy worker remains disabled; the installed schema can remain in place.
