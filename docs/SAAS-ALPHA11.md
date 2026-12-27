# Subscription alpha.11 staging scope

- Owner-only explicit FreeModel metadata catalogue inspection; no inference, no auto-enrolment of models or price commitments.
- In-app, role-scoped support/payment/expiry/quota notifications, durable deduplication and preference changes. No external delivery.
- A guarded dedicated webhook-secret preparation utility; does not activate or register the bot. Existing live ingress remains disabled.
- Local scanner/decoder adapters and staged simulated multimedia publication. Actual ClamAV signatures and isolated namespace certification are still required; upload, real media transport and publication remain disabled.
- The customer bot token, a dedicated provider key and owner-defined prices are outstanding unless explicitly configured. No legacy credentials are copied. No live payments, customer admission or commercial AI inference are enabled.
- Additive migration directories: queue/media-migrations and notifications/migrations. Previous SQL files remain unchanged. Restore rehearsal and exact CI are required before upgrading the staging instance.
