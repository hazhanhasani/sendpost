ALTER TABLE posts ADD COLUMN audio_scheduled INTEGER NOT NULL DEFAULT 0 CHECK(audio_scheduled IN (0,1));
CREATE INDEX posts_audio_schedule ON posts(audio_scheduled,state,id);
