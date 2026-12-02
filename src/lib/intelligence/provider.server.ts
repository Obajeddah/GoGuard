/**
 * The only place GoGuard talks to an AI provider.
 *
 * Guards:
 * - the key comes from one environment variable and never leaves the server;
 * - no fallback to a different vendor or a second key: an unset key simply means
 *   Guard is not configured, and the caller says so;
 * - provider errors are logged by status and code only, never by body, because
 *   bodies can carry account fragments;
 * - the stream parser tolerates unknown event types, as the provider requires.
 *
 * Adding a provider means adding one function to this file, not touching the
 * chat route, the database or the interface.
 */
import { DEFAULT_MODEL, DEFAULT_PROVIDER, providerFailureMessage } from "./config";

export type ChatTurn = { role: "user" | "assistant"; content: string };

export type ProviderUsage = { inputTokens: number; outputTokens: number };

export type ProviderChunk =
  { type: "text"; text: string } | { type: "usage"; usage: ProviderUsage };

export class ProviderError extends Error {
  status: number | undefined;
  code: string;
  constructor(code: string, status?: number) {
    super(providerFailureMessage(status));
    this.name = "ProviderError";
    this.code = code;
    this.status = status;
  }
}

export function providerId(): string {
  return (process.env["INTELLIGENCE_PROVIDER"] || DEFAULT_PROVIDER).trim().toLowerCase();
}

export function modelId(): string {
  return (process.env["INTELLIGENCE_MODEL"] || DEFAULT_MODEL).trim();
}

export function providerConfigured(): boolean {
  if (providerId() !== "gemini") return false;
  return Boolean(process.env["GEMINI_API_KEY"]);
}

/** Parsed SSE frame: the event name plus its JSON payload. */
export type SseFrame = { event: string; data: unknown };

/**
 * Splits an SSE byte stream into frames. Exported for tests: the parser must
 * cope with a chunk boundary in the middle of a JSON line.
 */
export function parseSseChunk(buffer: string): { frames: SseFrame[]; rest: string } {
  const frames: SseFrame[] = [];
  const normalised = buffer.replace(/\r\n/g, "\n");
  const parts = normalised.split("\n\n");
  const rest = parts.pop() ?? "";
  for (const block of parts) {
    if (!block.trim() || block.trimStart().startsWith(":")) continue;
    let event = "message";
    const dataLines: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
    }
    if (dataLines.length === 0) continue;
    const raw = dataLines.join("\n");
    if (raw === "[DONE]") {
      frames.push({ event: "done", data: null });
      continue;
    }
    try {
      frames.push({ event, data: JSON.parse(raw) });
    } catch {
      // A malformed frame is skipped, not fatal: the next one may be fine.
    }
  }
  return { frames, rest };
}

type GeminiEvent = {
  event_type?: string;
  index?: number;
  delta?: { type?: string; text?: string };
  interaction?: {
    status?: string;
    usage?: {
      total_input_tokens?: number;
      total_output_tokens?: number;
      total_thought_tokens?: number;
    };
  };
  error?: { message?: string; code?: string };
};

/**
 * Gemini Interactions API, stateless mode.
 *
 * `store: false` keeps the conversation in GoGuard's database instead of the
 * provider's, which is the privacy position in the audit. History is resent as
 * user_input / model_output steps.
 */
async function* streamGemini(input: {
  system: string;
  messages: ChatTurn[];
  signal: AbortSignal;
  maxOutputTokens: number;
}): AsyncGenerator<ProviderChunk> {
  const key = process.env["GEMINI_API_KEY"];
  if (!key) throw new ProviderError("not_configured");

  const model = modelId();
  const response = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/interactions?alt=sse",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": key,
        "Api-Revision": "2026-05-20",
      },
      body: JSON.stringify({
        model,
        store: false,
        stream: true,
        system_instruction: input.system,
        input: input.messages.map((turn) => ({
          type: turn.role === "user" ? "user_input" : "model_output",
          content: [{ type: "text", text: turn.content }],
        })),
        generation_config: {
          max_output_tokens: input.maxOutputTokens,
          thinking_level: "low",
        },
      }),
      signal: input.signal,
    },
  );

  if (!response.ok) {
    // Status only. The response body is not logged.
    console.error(`[intelligence] provider returned ${response.status}`);
    throw new ProviderError(`http_${response.status}`, response.status);
  }
  if (!response.body) throw new ProviderError("no_stream");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let usage: ProviderUsage = { inputTokens: 0, outputTokens: 0 };
  let emitted = 0;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parsed = parseSseChunk(buffer);
      buffer = parsed.rest;
      for (const frame of parsed.frames) {
        if (frame.event === "done") continue;
        const payload = frame.data as GeminiEvent | null;
        if (!payload) continue;
        const kind = payload.event_type ?? frame.event;
        if (kind === "step.delta") {
          const delta = payload.delta;
          if (delta?.type === "text" && typeof delta.text === "string" && delta.text) {
            emitted += delta.text.length;
            yield { type: "text", text: delta.text };
          }
          continue;
        }
        if (kind === "interaction.completed") {
          const used = payload.interaction?.usage;
          const thoughts = used?.total_thought_tokens ?? 0;
          usage = {
            inputTokens: Math.max(0, used?.total_input_tokens ?? 0),
            // Output price includes thinking tokens.
            outputTokens: Math.max(0, used?.total_output_tokens ?? 0) + Math.max(0, thoughts),
          };
          continue;
        }
        if (kind === "error") {
          console.error(`[intelligence] provider stream error ${payload.error?.code ?? "unknown"}`);
          throw new ProviderError(payload.error?.code ?? "stream_error");
        }
      }
    }
  } finally {
    reader.releaseLock();
    // If the client went away, stop reading the provider promptly.
    if (input.signal.aborted) await response.body?.cancel().catch(() => {});
  }

  if (emitted === 0) throw new ProviderError("empty_reply");
  yield { type: "usage", usage };
}

export interface IntelligenceProvider {
  id: string;
  stream(input: {
    system: string;
    messages: ChatTurn[];
    signal: AbortSignal;
    maxOutputTokens: number;
  }): AsyncGenerator<ProviderChunk>;
}

/** One active provider. Open the switch here, never in a component. */
export function activeProvider(): IntelligenceProvider {
  const id = providerId();
  if (id === "gemini") return { id, stream: streamGemini };
  throw new ProviderError("unsupported_provider");
}
