CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK(id=1), paused INTEGER NOT NULL DEFAULT 0);
INSERT OR IGNORE INTO settings(id) VALUES(1);
CREATE TABLE IF NOT EXISTS updates (id INTEGER PRIMARY KEY, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS generation (slot TEXT PRIMARY KEY, day TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS posts (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 body TEXT NOT NULL, fingerprint TEXT NOT NULL UNIQUE,
 category TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('draft','sending','sent','rejected','uncertain')),
 created INTEGER NOT NULL, updated INTEGER NOT NULL, message_id INTEGER
);
CREATE INDEX IF NOT EXISTS posts_state_id ON posts(state,id);
CREATE INDEX IF NOT EXISTS generation_day ON generation(day);
CREATE INDEX IF NOT EXISTS updates_created ON updates(created);
CREATE INDEX IF NOT EXISTS generation_created ON generation(created);
