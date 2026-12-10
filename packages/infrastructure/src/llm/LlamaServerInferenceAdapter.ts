import { fail, ok } from "@devsecops/core";
import type {
  IInferenceEngine,
  InferenceCompletion,
  InferenceError,
  InferenceRequest,
  Result,
} from "@devsecops/core";

const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_TOKENS = 2048;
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

interface JsonSchemaResponseFormat {
  readonly type: "json_schema";
  readonly json_schema: {
    readonly name: string;
    readonly strict: true;
    readonly schema: Readonly<Record<string, unknown>>;
  };
}

interface ChatCompletionPayload {
  readonly model: string;
  readonly messages: readonly ChatCompletionMessage[];
  readonly max_tokens: number;
  readonly temperature: number;
  readonly stream: boolean;
  readonly stream_options?: { readonly include_usage: boolean };
  readonly response_format?: JsonSchemaResponseFormat;
}

interface ExtractedCompletion {
  readonly content: string;
  readonly tokensIn: number;
  readonly tokensOut: number;
}

interface StreamEvent {
  readonly delta: string;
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

      if (request.onToken !== undefined) {
        return await this.#consumeStream(response, request, startedAt);
      }

      return await this.#consumeBuffered(response, startedAt);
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

  async #consumeBuffered(
    response: Response,
    startedAt: number,
  ): Promise<Result<InferenceCompletion, InferenceError>> {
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
      latencyMs: elapsed(startedAt),
    });
  }

  async #consumeStream(
    response: Response,
    request: InferenceRequest,
    startedAt: number,
  ): Promise<Result<InferenceCompletion, InferenceError>> {
    const onToken = request.onToken;
    if (onToken === undefined) {
      return fail({
        kind: "parse",
        message: "LLM streaming was requested without a token callback",
      });
    }
    if (response.body === null) {
      return fail({
        kind: "parse",
        message: "LLM streaming response had no body",
      });
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let text = "";
    let ttftMs: number | undefined;
    let tokensIn = 0;
    let tokensOut = 0;
    let finished = false;

    const consumeEvent = (event: string): InferenceError | "done" | undefined => {
      const data = extractSseData(event);
      if (data === undefined) {
        return undefined;
      }
      if (data === "[DONE]") {
        return "done";
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(data);
      } catch {
        return {
          kind: "parse",
          message: "LLM stream contained an invalid JSON event",
        };
      }

      const streamEvent = extractStreamEvent(parsed);
      if (streamEvent === null) {
        return {
          kind: "parse",
          message: "LLM stream event did not match the chat completion schema",
        };
      }

      if (streamEvent.tokensIn > 0) {
        tokensIn = streamEvent.tokensIn;
      }
      if (streamEvent.tokensOut > 0) {
        tokensOut = streamEvent.tokensOut;
      }
      if (streamEvent.delta.length > 0) {
        if (ttftMs === undefined) {
          ttftMs = elapsed(startedAt);
        }
        text += streamEvent.delta;
        onToken(streamEvent.delta);
      }

      return undefined;
    };

    while (!finished) {
      const chunk = await reader.read();
      if (chunk.done) {
        buffer += decoder.decode();
        break;
      }

      buffer += decoder.decode(chunk.value, { stream: true });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() ?? "";

      for (const event of events) {
        const outcome = consumeEvent(event);
        if (outcome === "done") {
          finished = true;
          break;
        }
        if (outcome !== undefined) {
          await cancelReader(reader);
          return fail(outcome);
        }
      }
    }

    if (!finished && buffer.trim().length > 0) {
      const outcome = consumeEvent(buffer);
      if (outcome !== undefined && outcome !== "done") {
        await cancelReader(reader);
        return fail(outcome);
      }
    }

    await cancelReader(reader);

    if (text.trim().length === 0) {
      return fail({
        kind: "empty",
        message: "LLM response contained no content",
      });
    }

    return ok({
      text,
      tokensIn: tokensIn > 0 ? tokensIn : estimateTokens(request.system.length + request.user.length),
      tokensOut: tokensOut > 0 ? tokensOut : estimateTokens(text.length),
      latencyMs: elapsed(startedAt),
      ...(ttftMs === undefined ? {} : { ttftMs }),
    });
  }

  #payload(request: InferenceRequest): ChatCompletionPayload {
    const streaming = request.onToken !== undefined;

    return {
      model: this.#model,
      messages: [
        { role: "system", content: request.system },
        { role: "user", content: request.user },
      ],
      max_tokens: normalizePositiveInteger(request.maxTokens, DEFAULT_MAX_TOKENS),
      temperature: normalizeTemperature(request.temperature),
      stream: streaming,
      ...(streaming ? { stream_options: { include_usage: true } } : {}),
      ...(request.enableThinking === undefined
        ? {}
        : { chat_template_kwargs: { enable_thinking: request.enableThinking } }),
      ...(request.jsonSchema === undefined
        ? {}
        : {
            response_format: {
              type: "json_schema",
              json_schema: {
                name: "review_output",
                strict: true,
                schema: request.jsonSchema,
              },
            },
          }),
    };
  }
}

function elapsed(startedAt: number): number {
  return Math.max(0, Math.round(performance.now() - startedAt));
}

async function cancelReader(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
  try {
    await reader.cancel();
  } catch {
    // The stream may already be closed or aborted; nothing else to release.
  }
}

function estimateTokens(characters: number): number {
  return Math.ceil(characters / 4);
}

function normalizePositiveInteger(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return Math.trunc(value);
}

function normalizeTemperature(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value) || value < 0) {
    return DEFAULT_TEMPERATURE;
  }
  return value;
}

function extractSseData(event: string): string | undefined {
  const dataLines: string[] = [];
  for (const line of event.split(/\r?\n/)) {
    if (line.startsWith("data:")) {
      const value = line.slice(5);
      dataLines.push(value.startsWith(" ") ? value.slice(1) : value);
    }
  }
  return dataLines.length > 0 ? dataLines.join("\n") : undefined;
}

function extractStreamEvent(parsed: unknown): StreamEvent | null {
  if (!isRecord(parsed)) {
    return null;
  }
  const choices = parsed["choices"];
  if (!Array.isArray(choices)) {
    return null;
  }

  let delta = "";
  if (choices.length > 0) {
    const first: unknown = choices[0];
    if (!isRecord(first)) {
      return null;
    }
    const rawDelta = first["delta"];
    if (rawDelta !== undefined) {
      if (!isRecord(rawDelta)) {
        return null;
      }
      const content = rawDelta["content"];
      if (content !== undefined && content !== null) {
        if (typeof content !== "string") {
          return null;
        }
        delta = content;
      }
    }
  }

  return {
    delta,
    tokensIn: readTokenCount(parsed["usage"], "prompt_tokens"),
    tokensOut: readTokenCount(parsed["usage"], "completion_tokens"),
  };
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
