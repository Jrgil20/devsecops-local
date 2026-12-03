import { ok } from "@devsecops/core";
import type {
  IInferenceEngine,
  InferenceCompletion,
  InferenceError,
  InferenceRequest,
  Result,
} from "@devsecops/core";

const DEFAULT_TEXT = "Mock inference completion.";
const DEFAULT_LATENCY_MS = 0;
const DEFAULT_TTFT_MS = 0;
const DEFAULT_TOKEN_CHUNK_SIZE = 4;

export interface MockInferenceAdapterOptions {
  /** Fixed completion text returned for every request. */
  readonly text?: string;
  /** Fixed latency reported in the completion; defaults to zero. */
  readonly latencyMs?: number;
  /** Time to first token reported for streamed requests; defaults to zero. */
  readonly ttftMs?: number;
}

/**
 * Deterministic, offline inference engine for tests and pipelines that must
 * not reach a model server. Token counts are rough estimates derived from the
 * request length so the same input always produces the same output.
 */
export class MockInferenceAdapter implements IInferenceEngine {
  readonly #text: string;
  readonly #latencyMs: number;
  readonly #ttftMs: number;

  constructor(options: MockInferenceAdapterOptions = {}) {
    this.#text = options.text ?? DEFAULT_TEXT;
    this.#latencyMs = options.latencyMs ?? DEFAULT_LATENCY_MS;
    this.#ttftMs = options.ttftMs ?? DEFAULT_TTFT_MS;
  }

  async complete(
    request: InferenceRequest,
  ): Promise<Result<InferenceCompletion, InferenceError>> {
    const completion: InferenceCompletion = {
      text: this.#text,
      tokensIn: estimateTokens(request.system.length + request.user.length),
      tokensOut: estimateTokens(this.#text.length),
      latencyMs: this.#latencyMs,
    };

    if (request.onToken === undefined) {
      return ok(completion);
    }

    for (const token of splitTokens(this.#text, DEFAULT_TOKEN_CHUNK_SIZE)) {
      request.onToken(token);
    }

    return ok({ ...completion, ttftMs: this.#ttftMs });
  }
}

function splitTokens(text: string, size: number): readonly string[] {
  const tokens: string[] = [];
  for (let index = 0; index < text.length; index += size) {
    tokens.push(text.slice(index, index + size));
  }
  return tokens;
}

function estimateTokens(characters: number): number {
  return Math.ceil(characters / 4);
}
