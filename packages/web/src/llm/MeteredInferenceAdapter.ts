import type {
  IInferenceEngine,
  InferenceCompletion,
  InferenceError,
  InferenceRequest,
  Result,
} from "@devsecops/core";

export interface InferenceMetrics {
  readonly latencyMs: number;
  readonly ttftMs: number | null;
  readonly tokensIn: number;
  readonly tokensOut: number;
}

export interface MeteredInferenceAdapterOptions {
  /**
   * When true, injects a lightweight no-op `onToken` callback whenever the
   * caller did not supply one so streaming adapters record real `ttftMs`
   * alongside strict `jsonSchema` constraints.
   */
  readonly enableStreamingTtft?: boolean;
}

/**
 * Decorator around any `IInferenceEngine` that records latency, TTFT, and token
 * counts from the most recent successful completion.
 */
export class MeteredInferenceAdapter implements IInferenceEngine {
  readonly #inner: IInferenceEngine;
  readonly #enableStreamingTtft: boolean;
  #lastMetrics: InferenceMetrics | null = null;

  constructor(inner: IInferenceEngine, options: MeteredInferenceAdapterOptions = {}) {
    this.#inner = inner;
    this.#enableStreamingTtft = options.enableStreamingTtft ?? true;
  }

  get lastMetrics(): InferenceMetrics | null {
    return this.#lastMetrics;
  }

  resetMetrics(): void {
    this.#lastMetrics = null;
  }

  async complete(
    request: InferenceRequest,
  ): Promise<Result<InferenceCompletion, InferenceError>> {
    const effectiveRequest: InferenceRequest =
      this.#enableStreamingTtft && request.onToken === undefined
        ? {
            ...request,
            onToken: (): void => {
              // Lightweight sink to activate SSE TTFT measurement in llama-server.
            },
          }
        : request;

    const result = await this.#inner.complete(effectiveRequest);
    if (result.ok) {
      this.#lastMetrics = {
        latencyMs: result.value.latencyMs,
        ttftMs: result.value.ttftMs ?? null,
        tokensIn: result.value.tokensIn,
        tokensOut: result.value.tokensOut,
      };
    }

    return result;
  }
}
