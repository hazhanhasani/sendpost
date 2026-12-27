-- Legacy rows remain unvalidated; never infer certification for old bytes.
ALTER TABLE saas_media_assets ADD COLUMN IF NOT EXISTS validation jsonb;
ALTER TABLE saas_media_assets ADD CONSTRAINT media_validation_shape CHECK (validation IS NULL OR (
 jsonb_typeof(validation)='object' AND validation ?& ARRAY['scanner','scannerVersion','decoder','decoderVersion','definitionsUpdatedAt','validatedAt'] AND
 jsonb_typeof(validation->'scanner')='string' AND jsonb_typeof(validation->'scannerVersion')='string' AND jsonb_typeof(validation->'decoder')='string' AND jsonb_typeof(validation->'decoderVersion')='string' AND
 validation->>'scanner' ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$' AND validation->>'scannerVersion' ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$' AND
 validation->>'decoder' ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$' AND validation->>'decoderVersion' ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$' AND
 jsonb_typeof(validation->'definitionsUpdatedAt')='string' AND jsonb_typeof(validation->'validatedAt')='string' AND
 validation - ARRAY['scanner','scannerVersion','decoder','decoderVersion','definitionsUpdatedAt','validatedAt'] = '{}'::jsonb
));
