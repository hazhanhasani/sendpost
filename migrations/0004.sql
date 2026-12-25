ALTER TABLE settings ADD COLUMN auto_image INTEGER NOT NULL DEFAULT 0 CHECK(auto_image IN (0,1));
CREATE TABLE image_generation (
 slot TEXT PRIMARY KEY, local_day TEXT NOT NULL, post_id INTEGER NOT NULL UNIQUE,
 state TEXT NOT NULL CHECK(state IN ('reserved','generated','sent','failed','uncertain','unused')),
 created INTEGER NOT NULL, cost_microusd INTEGER
);
CREATE INDEX image_generation_day ON image_generation(local_day);
