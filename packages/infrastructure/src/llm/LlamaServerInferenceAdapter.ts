import { fail, ok } from "@devsecops/core";
import type {
  IInferenceEngine,
  InferenceCompletion,
  InferenceError,
  InferenceRequest,
  Result,
} from "@devsecops/core";

const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_TOKENS = 512;
const DEFAULT_TEMPERATURE = 0.2;

export interface LlamaServerInferenceAdapterOptions {
  /** Base URL of the llama-server instance, for example `http://127.0.0.1:8085`. */
  readonly baseUrl: string;
  /** Model identifier forwarded in the request body. */
  readonly model: string;
  /** Hard limit for the whole exchange; defaults to 60 s (LLM10 control). */
  readonly timeoutMs?: number;
  /** Injectable fetch implementation, mainly for tests and offline wiring. */
  readonly fetchImpl?: typeof fetch;
}

interface ChatCompletionMessage {
  readonly role: "system" | "user";
  readonly content: string;
}

interface ChatCompletionPayload {
  readonly model: string;
  readonly messages: readonly ChatCompletionMessage[];
  readonly max_tokens: number;
  readonly temperature: number;
  readonly stream: false;
}

interface ExtractedCompletion {
  readonly content: string;
  readonly tokensIn: number;
  readonly tokensOut: number;
}

/**
 * Inference engine backed by a local llama-server OpenAI-compatible endpoint.
 *
 * The adapter never logs prompts or completions, never echoes response bodies
 * in errors (they may contain repository text) and bounds every exchange with
 * an AbortController so a stalled server cannot hang the pipeline.
 */
export class LlamaServerInferenceAdapter implements IInferenceEngine {
  readonly #endpoint: string;
  readonly #model: string;
  readonly #timeoutMs: number;
  readonly #fetch: typeof fetch;

  constructor(options: LlamaServerInferenceAdapterOptions) {
    this.#endpoint = `${options.baseUrl.replace(/\/+$/, "")}/v1/chat/completions`;
    this.#model = options.model;
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.#fetch = options.fetchImpl ?? globalThis.fetch;
  }

  async complete(
    request: InferenceRequest,
  ): Promise<Result<InferenceCompletion, InferenceError>> {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, this.#timeoutMs);
    const startedAt = performance.now();

    try {
      const response = await this.#fetch(this.#endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(this.#payload(request)),
        signal: controller.signal,
      });

      if (!response.ok) {
        return fail({
          kind: "http",
          message: `LLM request failed with HTTP ${response.status}`,
          status: response.status,
        });
      }

      const raw = await response.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return fail({
          kind: "parse",
          message: "LLM response was not valid JSON",
        });
      }

      const completion = extractCompletion(parsed);
      if (completion === null) {
        return fail({
          kind: "parse",
          message: "LLM response did not match the chat completion schema",
        });
      }

      if (completion.content.trim().length === 0) {
        return fail({
          kind: "empty",
          message: "LLM response contained no content",
        });
      }

      return ok({
        text: completion.content,
        tokensIn: completion.tokensIn,
        tokensOut: completion.tokensOut,
        latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
      });
    } catch {
      if (controller.signal.aborted) {
        return fail({
          kind: "timeout",
          message: `LLM request timed out after ${this.#timeoutMs} ms`,
        });
      }
      return fail({
        kind: "http",
        message: "LLM request failed before a complete response was received",
      });
    } finally {
      clearTimeout(timer);
    }
  }

  #payload(request: InferenceRequest): ChatCompletionPayload {
    return {
      model: this.#model,
      messages: [
        { role: "system", content: request.system },
        { role: "user", content: request.user },
      ],
      max_tokens: request.maxTokens ?? DEFAULT_MAX_TOKENS,
      temperature: request.temperature ?? DEFAULT_TEMPERATURE,
      stream: false,
    };
  }
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractCompletion(parsed: unknown): ExtractedCompletion | null {
  if (!isRecord(parsed)) {
    return null;
  }
  const choices = parsed["choices"];
  if (!Array.isArray(choices)) {
    return null;
  }
  const first: unknown = choices[0];
  if (!isRecord(first)) {
    return null;
  }
  const message = first["message"];
  if (!isRecord(message)) {
    return null;
  }
  const content = message["content"];
  if (typeof content !== "string") {
    return null;
  }
  return {
    content,
    tokensIn: readTokenCount(parsed["usage"], "prompt_tokens"),
    tokensOut: readTokenCount(parsed["usage"], "completion_tokens"),
  };
}

function readTokenCount(
  usage: unknown,
  key: "prompt_tokens" | "completion_tokens",
): number {
  if (!isRecord(usage)) {
    return 0;
  }
  const value = usage[key];
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.trunc(value);
}
