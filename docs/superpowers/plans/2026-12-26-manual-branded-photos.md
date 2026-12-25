# Manual branded image implementation plan
- Red tests: independent manual image control, approval-only preview, separate automatic quota, branding failure and minimal consistent mark.
- Add two default-zero post fields in migration 0010; guarded owner manual generation, use existing provider and separate automatic quota.
- Implement private authenticated binary renderer, source-image downloads restricted to already validated provider URL and user-supplied Telegram photo file IDs. Multipart upload to Telegram, store branded preview ID; ensure published assets all branded.
- Run worker / panel tests, CI, merge. Migrate D1; deploy VPS first and verify renderer, then deploy worker. No live charge or public sample without explicit user instruction.
