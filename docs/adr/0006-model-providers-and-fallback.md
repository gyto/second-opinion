# 6. The model is swappable, and the app works without one

Date: 2026-12-09 · Status: accepted

## Context
Locally, the model should run on the developer's machine for free (Ollama). Deployed, Cloudflare Workers AI is built in. Demos and tests must work with no model at all, and a model being down must not block a review.

## Decision
A `Writer` is anything that turns a prompt into streamed text (`src/lib/llm.ts`). `LLM_PROVIDER` picks Ollama (`qwen3:8b`), Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`) or a scripted writer. The model only writes the rationale and letters; outcomes come from code (ADR 1). If the model fails before writing anything, the run finishes with a template rationale and the card says "Scripted (model unavailable)".

## Consequences
- No vendor lock-in: a new provider is one function.
- Hosted model IDs get retired (llama-3.1-8b was, in December 2026), so the fallback label is the signal to update the ID.
