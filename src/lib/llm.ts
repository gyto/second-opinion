import { getCloudflareContext } from "@opennextjs/cloudflare";
import { decodeChunks } from "./events";

/** Something that turns a prompt into streamed text. */
export type Writer = { model: string; write(system: string, user: string): AsyncIterable<string> };

const WORKERS_AI_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast"; // llama-3.1-8b was retired from Workers AI

/** Local model on the developer's machine (https://ollama.com). Streams newline-delimited JSON. */
function ollama(): Writer {
  const url = process.env.OLLAMA_URL ?? "http://localhost:11434";
  const model = process.env.OLLAMA_MODEL ?? "qwen3:8b";
  return {
    model: `${model} (Ollama)`,
    async *write(system, user) {
      const res = await fetch(`${url}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model,
          stream: true,
          think: false, // qwen3 would otherwise stream its hidden reasoning first
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
        }),
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok || !res.body) throw new Error(`Ollama returned ${res.status}`);
      let buffer = "";
      for await (const chunk of decodeChunks(res.body)) {
        buffer += chunk;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const msg = JSON.parse(line) as { message?: { content?: string } };
          if (msg.message?.content) yield msg.message.content;
        }
      }
    },
  };
}

/** Cloudflare Workers AI, used when the app runs on Cloudflare. Streams SSE frames of {response}. */
function workersAi(): Writer {
  return {
    model: `${WORKERS_AI_MODEL} (Workers AI)`,
    async *write(system, user) {
      const { env } = await getCloudflareContext({ async: true });
      const stream = (await env.AI.run(WORKERS_AI_MODEL, {
        stream: true,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      })) as unknown as ReadableStream<Uint8Array>;
      let buffer = "";
      for await (const chunk of decodeChunks(stream)) {
        buffer += chunk;
        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";
        for (const f of frames) {
          const data = f.replace(/^data: ?/, "");
          if (!data || data === "[DONE]") continue;
          const { response } = JSON.parse(data) as { response?: string };
          if (response) yield response;
        }
      }
    },
  };
}

/** No model: replays a prepared text word by word, so the demo works offline and in tests. */
export function scripted(text: string, delayMs = 30): Writer {
  return {
    model: "Scripted (no model)",
    async *write() {
      for (const word of text.split(/(?<= )/)) {
        if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
        yield word;
      }
    },
  };
}

/** LLM_PROVIDER picks the model: "ollama" locally, "workers-ai" on Cloudflare, anything else = scripted. */
export function configuredWriter(): Writer | null {
  switch (process.env.LLM_PROVIDER as string | undefined) {
    case "ollama":
      return ollama();
    case "workers-ai":
      return workersAi();
    default:
      return null;
  }
}
