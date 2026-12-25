CREATE TABLE editor_access (
 id INTEGER PRIMARY KEY CHECK(id=1),
 handle TEXT,
 pending_id TEXT,
 active_id TEXT
);
