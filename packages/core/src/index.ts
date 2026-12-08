export { SEVERITIES, compareSeverity, isSeverity, severityRank } from "./domain/severity.js";
export type { Severity } from "./domain/severity.js";

export { EVIDENCE_SOURCES } from "./domain/evidence.js";
export type { Evidence, EvidenceSource } from "./domain/evidence.js";

export { FINDING_SOURCES } from "./domain/finding.js";
export type { Finding, FindingSource } from "./domain/finding.js";

export { REVIEW_IMAGE_KINDS } from "./domain/review-case.js";
export type { ReviewCase, ReviewImage, ReviewImageKind } from "./domain/review-case.js";

export { fail, ok } from "./shared/result.js";
export type { Result } from "./shared/result.js";

export { SecretScanner } from "./security/SecretScanner.js";
export type { SecretEntropyConfig, SecretPattern } from "./security/SecretScanner.js";
export { InjectionGuard } from "./security/InjectionGuard.js";
export {
  AUDIT_GENESIS,
  AuditChain,
  auditPayloadOf,
  createAuditEntry,
  hashAuditPayload,
  verifyAuditEntries,
} from "./security/AuditChain.js";
export type { AuditChainOptions, AuditPayload } from "./security/AuditChain.js";

export {
  ORCHESTRATOR_TOOL,
  ReviewOrchestrator,
  SYSTEM_PROMPT,
} from "./application/orchestrator/ReviewOrchestrator.js";
export type {
  OrchestratorError,
  ReviewOptions,
  ReviewOrchestratorDeps,
} from "./application/orchestrator/ReviewOrchestrator.js";

export {
  MERMAID_DIRECTIONS,
  MERMAID_NODE_SHAPES,
  parseMermaid,
  validateLayering,
} from "./diagram/MermaidParser.js";
export type {
  LayerRule,
  LayerViolation,
  MermaidDiagram,
  MermaidDirection,
  MermaidEdge,
  MermaidEdgeStyle,
  MermaidError,
  MermaidErrorKind,
  MermaidNode,
  MermaidNodeShape,
  MermaidSubgraph,
} from "./diagram/MermaidParser.js";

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
