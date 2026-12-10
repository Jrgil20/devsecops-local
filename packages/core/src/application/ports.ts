import type { Finding } from "../domain/finding.js";
import type { Result } from "../shared/result.js";

export interface InferenceRequest {
  readonly system: string;
  readonly user: string;
  readonly maxTokens?: number;
  readonly temperature?: number;
  /** When false, llama-server disables reasoning for chat templates that support it. */
  readonly enableThinking?: boolean;
  /** Optional JSON Schema forwarded to llama-server as a strict response format. */
  readonly jsonSchema?: Readonly<Record<string, unknown>>;
  /** Streaming callback; when present the adapter requests an SSE stream. */
  readonly onToken?: (token: string) => void;
}

export interface InferenceCompletion {
  readonly text: string;
  readonly tokensIn: number;
  readonly tokensOut: number;
  readonly latencyMs: number;
  /** Time to first non-empty streamed token; absent for buffered responses. */
  readonly ttftMs?: number;
}

export interface InferenceError {
  readonly kind: "timeout" | "http" | "empty" | "parse";
  readonly message: string;
  readonly status?: number;
}

export interface IInferenceEngine {
  complete(request: InferenceRequest): Promise<Result<InferenceCompletion, InferenceError>>;
}

export interface VisionRequest {
  readonly system: string;
  readonly user: string;
  readonly imageBase64: string;
  readonly mimeType: string;
  readonly maxTokens?: number;
}

export interface VisionObservation {
  readonly text: string;
  readonly components: readonly string[];
  readonly relations: readonly string[];
  readonly tokensOut: number;
  readonly latencyMs: number;
}

export interface VisionError {
  readonly kind: "timeout" | "http" | "empty" | "parse";
  readonly message: string;
  readonly status?: number;
}

export interface IVisionEngine {
  analyze(request: VisionRequest): Promise<Result<VisionObservation, VisionError>>;
}

export interface EmbeddingRequest {
  readonly texts: readonly string[];
}

export interface EmbeddingError {
  readonly kind: "timeout" | "http" | "empty";
  readonly message: string;
  readonly status?: number;
}

export interface IEmbeddingEngine {
  embed(request: EmbeddingRequest): Promise<Result<readonly (readonly number[])[], EmbeddingError>>;
}

export interface RetrievedChunk {
  readonly id: string;
  readonly document: string;
  readonly section: string;
  readonly text: string;
  readonly score: number;
}

export interface RetrievalQuery {
  readonly text: string;
  readonly k: number;
}

export interface RetrievalError {
  readonly kind: "empty_index" | "invalid_query" | "store";
  readonly message: string;
}

export interface IRetrievalIndex {
  search(query: RetrievalQuery): Promise<Result<readonly RetrievedChunk[], RetrievalError>>;
}

export interface SecretMatch {
  readonly type: string;
  readonly start: number;
  readonly end: number;
}

export interface ISecretScanner {
  scan(text: string): readonly SecretMatch[];
  redact(text: string): string;
}

export interface CommandRequest {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
}

export type PolicyDecision =
  | { readonly allowed: true; readonly command: string; readonly timeoutMs: number }
  | { readonly allowed: false; readonly reason: string };

export interface ICommandPolicy {
  evaluate(request: CommandRequest): PolicyDecision;
}

export interface InjectionSignal {
  readonly vector: string;
  readonly matched: string;
}

export interface IInjectionGuard {
  wrap(source: string, content: string): string;
  detect(text: string): readonly InjectionSignal[];
}

export interface AuditEntryInput {
  readonly caseId: string;
  readonly tool: string;
  readonly argsRedacted: Readonly<Record<string, unknown>>;
  readonly result: "ok" | "blocked" | "error" | "timeout";
  readonly decision: "allow" | "deny";
}

export interface AuditEntry extends AuditEntryInput {
  readonly seq: number;
  readonly ts: string;
  readonly prevHash: string;
  readonly hash: string;
}

export interface IAuditLog {
  append(input: AuditEntryInput): Promise<AuditEntry>;
  verify(): Promise<boolean>;
}

export interface ReviewReport {
  readonly caseId: string;
  readonly findings: readonly Finding[];
  readonly generatedAt: string;
}
