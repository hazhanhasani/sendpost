CREATE TABLE IF NOT EXISTS post_metrics (
 post_id INTEGER NOT NULL,
 horizon TEXT NOT NULL CHECK(horizon IN ('latest','24h')),
 posted_at INTEGER NOT NULL,
 observed_at INTEGER NOT NULL,
 views INTEGER NOT NULL CHECK(views>=0),
 reactions INTEGER CHECK(reactions>=0),
 forwards INTEGER CHECK(forwards>=0),
 kind TEXT NOT NULL CHECK(kind IN ('text','photo','music')),
 PRIMARY KEY(post_id,horizon),
 FOREIGN KEY(post_id) REFERENCES posts(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS post_metrics_horizon_date ON post_metrics(horizon,posted_at);
