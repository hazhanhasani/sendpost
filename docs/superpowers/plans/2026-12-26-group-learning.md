# Consent-based group sampling implementation plan

**Goal:** adapt original Sorani editorial prompts from consenting contributors' post structure.
**Architecture:** additive D1 tables, authenticated group route separated from private bot commands, bounded aggregates in generation.
**Tech Stack:** Node test runner, SQLite/D1, Telegram Bot API, Cloudflare Worker.
**Spec:** docs/superpowers/specs/2026-12-26-group-learning-design.md

- [ ] Add failing integration tests for group enable authorization, two-step consent, revocation, denial of forwards, dedupe, bounded metrics and prompt privacy.
- [ ] Add migration 0008 with group registry, consent and numeric sample tables.
- [ ] Implement group command and sample handler in src/index.js; keep private controls untouched; owner status, private global revocation.
- [ ] Use live consent only in aggregate prompt, delete revoked or expired records, test no raw content, no AI/media or unsolicited sends.
- [ ] Run npm test and npm run check; commit exact files, CI, merge, additive migration and deploy exact merged code.
- [ ] Verify live empty group state and deployment; provide activation instructions and clearly mark live group testing pending.
