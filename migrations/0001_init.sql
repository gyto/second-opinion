-- One row per prior-auth request. The FHIR-shaped record lives in `doc` (JSON);
-- the columns beside it are copies used for sorting and filtering the queue.
CREATE TABLE auth_requests (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'pending',
  priority TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  doc TEXT NOT NULL
);
CREATE INDEX idx_auth_requests_status ON auth_requests (status, priority, submitted_at);
