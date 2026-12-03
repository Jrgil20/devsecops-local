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

export interface MockInferenceAdapterOptions {
  /** Fixed completion text returned for every request. */
  readonly text?: string;
  /** Fixed latency reported in the completion; defaults to zero. */
  readonly latencyMs?: number;
}

/**
 * Deterministic, offline inference engine for tests and pipelines that must
 * not reach a model server. Token counts are rough estimates derived from the
 * request length so the same input always produces the same output.
 */
export class MockInferenceAdapter implements IInferenceEngine {
  readonly #text: string;
  readonly #latencyMs: number;

  constructor(options: MockInferenceAdapterOptions = {}) {
    this.#text = options.text ?? DEFAULT_TEXT;
    this.#latencyMs = options.latencyMs ?? DEFAULT_LATENCY_MS;
  }

  async complete(
    request: InferenceRequest,
  ): Promise<Result<InferenceCompletion, InferenceError>> {
    return ok({
      text: this.#text,
      tokensIn: estimateTokens(request.system.length + request.user.length),
      tokensOut: estimateTokens(this.#text.length),
      latencyMs: this.#latencyMs,
    });
  }
}

function estimateTokens(characters: number): number {
  return Math.ceil(characters / 4);
}
