export { SEVERITIES, compareSeverity, isSeverity, severityRank } from "./domain/severity.js";
export type { Severity } from "./domain/severity.js";

export { EVIDENCE_SOURCES } from "./domain/evidence.js";
export type { Evidence, EvidenceSource } from "./domain/evidence.js";

export { FINDING_SOURCES } from "./domain/finding.js";
export type { Finding, FindingSource } from "./domain/finding.js";

export { fail, ok } from "./shared/result.js";
export type { Result } from "./shared/result.js";

export { SecretScanner } from "./security/SecretScanner.js";
export type { SecretEntropyConfig, SecretPattern } from "./security/SecretScanner.js";
export { InjectionGuard } from "./security/InjectionGuard.js";
export { AuditChain } from "./security/AuditChain.js";
export type { AuditChainOptions } from "./security/AuditChain.js";

export type {
  AuditEntry,
  AuditEntryInput,
  CommandRequest,
  EmbeddingError,
  EmbeddingRequest,
  IAuditLog,
  ICommandPolicy,
  IEmbeddingEngine,
  IInferenceEngine,
  IInjectionGuard,
  IRetrievalIndex,
  ISecretScanner,
  IVisionEngine,
  InferenceCompletion,
  InferenceError,
  InferenceRequest,
  InjectionSignal,
  PolicyDecision,
  RetrievalError,
  RetrievalQuery,
  RetrievedChunk,
  ReviewReport,
  SecretMatch,
  VisionError,
  VisionObservation,
  VisionRequest,
} from "./application/ports.js";
