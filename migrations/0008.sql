CREATE TABLE IF NOT EXISTS learning_target (
 id INTEGER PRIMARY KEY CHECK(id=1),
 handle TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS learning_control (
 id INTEGER PRIMARY KEY,
 created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS learning_group (
 id INTEGER PRIMARY KEY CHECK(id=1),
 chat_id TEXT NOT NULL UNIQUE,
 enabled_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS learning_consent (
 chat_id TEXT NOT NULL,
 contributor TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('pending','active')),
 expires INTEGER NOT NULL,
 last_message_id INTEGER NOT NULL,
 PRIMARY KEY(chat_id,contributor),
 FOREIGN KEY(chat_id) REFERENCES learning_group(chat_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS learning_sample (
 chat_id TEXT NOT NULL,
 contributor TEXT NOT NULL,
 sample_key TEXT NOT NULL,
 created INTEGER NOT NULL,
 lines INTEGER NOT NULL CHECK(lines BETWEEN 2 AND 5),
 chars INTEGER NOT NULL CHECK(chars BETWEEN 30 AND 400),
 emojis INTEGER NOT NULL CHECK(emojis BETWEEN 0 AND 5),
 formatted INTEGER NOT NULL CHECK(formatted IN (0,1)),
 photo INTEGER NOT NULL CHECK(photo IN (0,1)),
 PRIMARY KEY(chat_id,sample_key),
 FOREIGN KEY(chat_id,contributor) REFERENCES learning_consent(chat_id,contributor) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS learning_sample_contributor ON learning_sample(chat_id,contributor,created);
CREATE INDEX IF NOT EXISTS learning_consent_expiry ON learning_consent(expires);
