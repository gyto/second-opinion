# Second Opinion

An AI-assisted review queue for prior-authorization requests, where **nothing is decided without a human signature**.

A reviewer opens a request from the queue. An agent streams its work live: it reads the request, finds the coverage policy, checks each criterion (met, not met, or missing information), and drafts a decision with a written rationale. Then it stops. The reviewer signs the draft as written, edits it first, or rejects it and reviews the case by hand. Every decision records who signed, which model drafted it, and whether the draft was changed.

All patients and requests are generated test data.

## Features

- **Live agent stream.** The server streams [AG-UI](https://docs.ag-ui.com) events over Server-Sent Events; each tool call appears as a step card as it happens, and the rationale types itself out.
- **Human in the loop.** The run always ends with a sign-off form (React Hook Form + Zod, validated again on the server).
- **Repeatable outcomes.** Criteria are checked by code; the language model only writes the explanation (see [ADR 1](docs/adr/0001-fixed-plan-agent.md)).
- **Any model.** A local model through [Ollama](https://ollama.com), Cloudflare Workers AI when deployed, or a scripted agent with no model at all.
- **Microsoft Entra ID sign-in**, written by hand as a backend-for-frontend: tokens never reach the browser ([ADR 2](docs/adr/0002-oidc-in-the-bff.md)). Without Entra settings it runs in demo mode.
- **Accessible.** Keyboard-only use, labelled controls, live-region progress for screen readers, skip link.
- **Runs on Cloudflare**: Next.js on Workers via OpenNext, data in D1 ([ADR 3](docs/adr/0003-d1-json-documents.md)).

## How it works

```mermaid
sequenceDiagram
  participant B as Browser
  participant N as Next.js (BFF on Workers)
  participant D as D1
  participant M as Model (Ollama / Workers AI)
  B->>N: POST /api/reviews/PA-1001/run
  N->>D: load request
  loop four tools
    N-->>B: TOOL_CALL_START / ARGS / END / RESULT
  end
  N->>M: write rationale
  M-->>N: tokens
  N-->>B: TEXT_MESSAGE_CONTENT (streamed)
  N->>D: save draft
  N-->>B: CUSTOM approval_required, RUN_FINISHED
  B->>N: Server Action signDecision
  N->>D: close request with the signed decision
```

## Run it locally

Needs Node.js 22+.

```bash
npm install
cp .env.example .env.local      # then edit it, see below
npm run db:migrate              # creates the local D1 database (a SQLite file in .wrangler/)
npm run db:seed                 # loads 120 generated requests (run again any time to reset)
npm run dev                     # http://localhost:3000
```

### Local model (optional)

1. Install Ollama from [ollama.com](https://ollama.com) and start it.
2. `ollama pull qwen3:8b` (about 5 GB; needs roughly 8 GB of free memory).
3. In `.env.local` set `LLM_PROVIDER=ollama`.

Leave `LLM_PROVIDER` empty to use the scripted agent. If the model is unreachable during a run, the agent falls back to the scripted rationale and says so.

### Microsoft Entra ID sign-in (optional)

1. [Entra admin center](https://entra.microsoft.com) → App registrations → New registration. Supported accounts: this directory only. Redirect URI: **Web**, `http://localhost:3000/api/auth/callback`.
2. Certificates & secrets → New client secret.
3. In `.env.local` set `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, and `SESSION_SECRET` (`openssl rand -base64 32`).

With those empty, the app runs as "Demo Reviewer" without sign-in.

## Deploy to Cloudflare

```bash
npx wrangler login
npx wrangler d1 create second-opinion          # copy the database_id into wrangler.jsonc
npx wrangler d1 migrations apply second-opinion --remote
node scripts/seed.ts && npx wrangler d1 execute second-opinion --remote --file seed.sql
npx wrangler secret put ENTRA_TENANT_ID        # and ENTRA_CLIENT_ID, ENTRA_CLIENT_SECRET, SESSION_SECRET
npm run deploy
```

Deployed, the app uses Workers AI (`LLM_PROVIDER=workers-ai` in `wrangler.jsonc`). Add `https://<your-domain>/api/auth/callback` as a second redirect URI in the Entra app. `npm run preview` runs the production build locally in the Workers runtime.

## Tests

```bash
npm test          # Vitest + React Testing Library: agent, SSE parser, reducer, sign-off form
npm run e2e       # Playwright: queue → run the agent → sign (demo mode, scripted agent)
```

## Where things are

| Path | What |
| --- | --- |
| `src/app/page.tsx` | Queue page (Server Component, streams the table in with Suspense) |
| `src/components/queue-table.tsx` | Filter and search (Client Component) |
| `src/app/reviews/[id]/page.tsx` | Review page; `loading.tsx` skeleton, `actions.ts` Server Actions |
| `src/components/review-panel.tsx` | Reads the event stream, renders steps (generative UI) |
| `src/components/approval-form.tsx` | Sign, edit or reject (React Hook Form + Zod) |
| `src/app/api/reviews/[id]/run/route.ts` | SSE endpoint (Route Handler) |
| `src/lib/agent.ts` | The agent: four tools, then a draft |
| `src/lib/events.ts` | AG-UI event types (discriminated union), SSE encode and parse |
| `src/lib/review-state.ts` | Reducer from events to screen state |
| `src/lib/llm.ts` | Ollama, Workers AI and scripted writers |
| `src/lib/policies.ts` | Coverage policies and criteria checks |
| `src/lib/domain.ts` | FHIR-shaped types |
| `src/lib/oidc.ts`, `src/lib/session.ts`, `src/app/api/auth/*` | Entra ID sign-in and session cookie |
| `src/proxy.ts` | Redirects signed-out visitors to sign-in |
| `src/lib/db.ts`, `migrations/`, `scripts/seed.ts` | D1 access, schema, test data |
| `CONTEXT.md`, `docs/adr/` | Glossary and design decisions |

UI components in `src/components/ui` follow [shadcn/ui](https://ui.shadcn.com) (Radix primitives + Tailwind).
