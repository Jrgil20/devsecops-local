import {
  fail,
  ok,
  type EmbeddingError,
  type EmbeddingRequest,
  type IEmbeddingEngine,
  type Result,
} from "@devsecops/core";

export interface LlamaServerEmbeddingOptions {
  readonly baseUrl: string;
  readonly model: string;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
}

interface EmbeddingResponse {
  readonly data?: readonly { readonly embedding?: readonly number[] }[];
}

export class LlamaServerEmbeddingAdapter implements IEmbeddingEngine {
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: LlamaServerEmbeddingOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.model = options.model;
    this.timeoutMs = options.timeoutMs ?? 30000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async embed(
    request: EmbeddingRequest,
  ): Promise<Result<readonly (readonly number[])[], EmbeddingError>> {
    if (request.texts.length === 0) {
      return ok([]);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(`${this.baseUrl}/v1/embeddings`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: this.model, input: request.texts }),
        signal: controller.signal,
      });

      if (!response.ok) {
        return fail({
          kind: "http",
          message: `HTTP ${response.status}`,
          status: response.status,
        });
      }

      const text = await response.text();
      let payload: EmbeddingResponse;
      try {
        payload = JSON.parse(text) as EmbeddingResponse;
      } catch {
        return fail({ kind: "empty", message: "invalid embeddings payload" });
      }

      const vectors = payload.data
        ?.map((row) => row.embedding)
        .filter((vector): vector is readonly number[] => Array.isArray(vector));

      if (vectors === undefined || vectors.length !== request.texts.length) {
        return fail({ kind: "empty", message: "embedding count mismatch" });
      }

      return ok(vectors);
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        return fail({ kind: "timeout", message: `timed out after ${this.timeoutMs} ms` });
      }
      return fail({
        kind: "http",
        message: error instanceof Error ? error.message : "network error",
      });
    } finally {
      clearTimeout(timer);
    }
  }
}
