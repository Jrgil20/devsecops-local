import { fail, ok } from "@devsecops/core";
import type {
  IVisionEngine,
  Result,
  VisionError,
  VisionObservation,
  VisionRequest,
} from "@devsecops/core";

export interface MockVisionOptions {
  readonly text?: string;
  readonly components?: readonly string[];
  readonly relations?: readonly string[];
  readonly tokensOut?: number;
  readonly latencyMs?: number;
  readonly error?: VisionError;
}

const DEFAULT_COMPONENTS: readonly string[] = ["client", "service"];
const DEFAULT_RELATIONS: readonly string[] = ["client -> service"];

/**
 * Deterministic vision engine for offline tests and the -mock flow. It never
 * reads the image bytes, so the same input always produces the same output.
 */
export class MockVisionAdapter implements IVisionEngine {
  private readonly text: string;
  private readonly components: readonly string[];
  private readonly relations: readonly string[];
  private readonly tokensOut: number;
  private readonly latencyMs: number;
  private readonly error: VisionError | undefined;

  constructor(options: MockVisionOptions = {}) {
    this.text =
      options.text ??
      "Mock observation: a two-tier diagram with a client and a service.";
    this.components = options.components ?? DEFAULT_COMPONENTS;
    this.relations = options.relations ?? DEFAULT_RELATIONS;
    this.tokensOut = options.tokensOut ?? 0;
    this.latencyMs = options.latencyMs ?? 0;
    this.error = options.error;
  }

  public async analyze(
    request: VisionRequest,
  ): Promise<Result<VisionObservation, VisionError>> {
    void request;
    if (this.error !== undefined) {
      return fail(this.error);
    }
    return ok({
      text: this.text,
      components: [...this.components],
      relations: [...this.relations],
      tokensOut: this.tokensOut,
      latencyMs: this.latencyMs,
    });
  }
}
