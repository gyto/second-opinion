# 7. Opaque record IDs in links, and filters in the URL

Date: 2026-12-09 · Status: accepted

## Context
Request numbers (PA-1061) are sequential: anyone could guess the next one and walk through records. Reviewers also share links to a filtered queue, and the back button should restore what they saw.

## Decision
Each request has a random UUID record ID in its own indexed column; review pages are `/reviews/<record ID>`, and request numbers stay for people to read and type. The queue keeps its status filter and search text in the URL (`?status=decided&q=knee`) through `useSearchParams` and `router.replace`, with the default (pending) left out.

## Consequences
- Links do not reveal how many requests exist, and cannot be guessed. Access is still checked on every page; an unguessable ID is not a permission.
- Filters survive reloads, sharing and the back button, with no client state to sync.
