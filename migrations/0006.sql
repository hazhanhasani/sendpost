CREATE TABLE audio_repairs (
 post_id INTEGER PRIMARY KEY,
 body TEXT NOT NULL,
 audio_json TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('pending','sending','done','uncertain')),
 updated INTEGER NOT NULL
);
