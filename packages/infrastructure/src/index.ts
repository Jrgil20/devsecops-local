export { FileAuditLog, FileAuditLogError } from "./audit/FileAuditLog.js";
export type { FileAuditLogErrorCode, FileAuditLogOptions } from "./audit/FileAuditLog.js";

export { LlamaServerInferenceAdapter } from "./llm/LlamaServerInferenceAdapter.js";
export type { LlamaServerInferenceAdapterOptions } from "./llm/LlamaServerInferenceAdapter.js";
export { MockInferenceAdapter } from "./llm/MockInferenceAdapter.js";
export type { MockInferenceAdapterOptions } from "./llm/MockInferenceAdapter.js";

export {
  LlamaServerVisionAdapter,
  PASSIVE_DATA_DIRECTIVE,
} from "./vision/LlamaServerVisionAdapter.js";
export type { LlamaServerVisionConfig } from "./vision/LlamaServerVisionAdapter.js";
export { MockVisionAdapter } from "./vision/MockVisionAdapter.js";
export type { MockVisionOptions } from "./vision/MockVisionAdapter.js";
export {
  DEFAULT_MAX_IMAGE_BYTES,
  sanitizeImageBase64,
} from "./vision/imageSanitizer.js";

export { LlamaServerEmbeddingAdapter } from "./embeddings/LlamaServerEmbeddingAdapter.js";
export type { LlamaServerEmbeddingOptions } from "./embeddings/LlamaServerEmbeddingAdapter.js";
export { MockEmbeddingAdapter } from "./embeddings/MockEmbeddingAdapter.js";
export type { MockEmbeddingOptions } from "./embeddings/MockEmbeddingAdapter.js";
