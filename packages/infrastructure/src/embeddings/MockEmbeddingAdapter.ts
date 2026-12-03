import {
  ok,
  type EmbeddingError,
  type EmbeddingRequest,
  type IEmbeddingEngine,
  type Result,
} from "@devsecops/core";

export interface MockEmbeddingOptions {
  readonly dimensions?: number;
}

export class MockEmbeddingAdapter implements IEmbeddingEngine {
  private readonly dimensions: number;

  constructor(options: MockEmbeddingOptions = {}) {
    this.dimensions = options.dimensions ?? 8;
  }

  async embed(
    request: EmbeddingRequest,
  ): Promise<Result<readonly (readonly number[])[], EmbeddingError>> {
    return ok(request.texts.map((text) => this.vector(text)));
  }

  private vector(text: string): readonly number[] {
    const vector: number[] = [];
    const length = Math.max(text.length, 1);
    for (let index = 0; index < this.dimensions; index += 1) {
      const code = text.charCodeAt(index % length) || 0;
      vector.push(((code + index * 31) % 97) / 97);
    }
    return vector;
  }
}
