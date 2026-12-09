-- Opaque record ID for URLs, so links don't expose or depend on the human-facing request number (PA-1061).
ALTER TABLE auth_requests ADD COLUMN record_id TEXT;
UPDATE auth_requests SET record_id = lower(hex(randomblob(16))) WHERE record_id IS NULL;
CREATE UNIQUE INDEX idx_auth_requests_record_id ON auth_requests (record_id);
