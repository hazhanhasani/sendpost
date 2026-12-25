# Channel performance implementation plan
**Goal:** trusted post performance reports and evidence-driven editorial feedback.
**Architecture:** authenticated D1 metrics targets/ingestion, fixed-age cohort statistics, private panel collector.
**Tech stack:** D1 SQLite, Node tests, Python aiohttp/Telethon, existing panel updater.
- Add migration 0009; red integration test for authenticated bounded ingestion and comparable rankings.
- Add aggregate status, private bot button, prompt hint and conservative topic weighting; keep quotas unchanged.
- Add one-hour panel loop using exact channel peer ID and known message IDs only, with secure account validation and cancellation; render Persian scorecards.
- Test worker and panel. CI merge, migrate, deploy exact worker and let existing VPS updater build/test/health-gate. Verify active collection and distinguish insufficient data.
