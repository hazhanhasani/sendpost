ALTER TABLE posts ADD COLUMN photo_file_id TEXT;
ALTER TABLE settings ADD COLUMN auto_publish INTEGER NOT NULL DEFAULT 0 CHECK(auto_publish IN (0,1));
CREATE TABLE IF NOT EXISTS sources (
 handle TEXT PRIMARY KEY, created INTEGER NOT NULL, updated INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS source_examples (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 handle TEXT NOT NULL REFERENCES sources(handle),
 original_message_id INTEGER NOT NULL,
 body TEXT NOT NULL,
 photo_file_id TEXT,
 created INTEGER NOT NULL,
 UNIQUE(handle,original_message_id)
);
CREATE INDEX IF NOT EXISTS source_examples_handle_id ON source_examples(handle,id);
