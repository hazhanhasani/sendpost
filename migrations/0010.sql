ALTER TABLE posts ADD COLUMN manual_image INTEGER NOT NULL DEFAULT 0 CHECK(manual_image IN (0,1));
ALTER TABLE posts ADD COLUMN photo_branded INTEGER NOT NULL DEFAULT 0 CHECK(photo_branded IN (0,1));
