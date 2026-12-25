# Migration-ready D1/VPS replica
- Red test authenticated full transactional snapshot, exact schema and deduplication, no secrets, fail closed if tables change.
- Build read-only Worker snapshot endpoint with bounded row and byte limits and SHA-256 integrity header.
- Derive SQLite schema from migrations 0001–0011, restore to isolated temporary file, compare tables/cols/counts/sequences and integrity/foreign keys; retain last good on failure, atomic replacement.
- Add private panel status and refresh, adaptive refresh loop starts immediately; snapshots stay private /data.
- Test tampering, schema mismatch, row count mismatch, foreign key failure, sequence, backup preservation and access control. CI and production deployment; verify actual replica counts and integrity, no raw data in logs.
- Document final cutover and single publisher condition; no migration or external posting now.
