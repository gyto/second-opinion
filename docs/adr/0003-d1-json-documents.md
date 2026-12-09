# 3. Cloudflare D1 with one JSON document per request

Date: 2026-12-08 · Status: accepted

## Context
Requests are FHIR-shaped JSON (patient, coverage, service, clinical facts, and later a draft and decision). A document database such as MongoDB fits that shape. The app runs on Cloudflare Workers, where D1 (SQLite) is built in, free, and works offline in local development.

## Decision
One D1 table, `auth_requests`. The whole request is a JSON document in the `doc` column. Fields the queue sorts or filters on (`status`, `priority`, `submitted_at`) are copied into their own indexed columns. Updates use SQLite's `json_set` and only touch pending requests (`WHERE status = 'pending'`), so two reviewers cannot both close the same request.

## Consequences
- Document-style storage with SQL indexes and transactions, and no separate database service to run.
- The copied columns must be kept in step with the document on every write.
- Moving to MongoDB or Postgres JSONB later only touches `src/lib/db.ts`.
