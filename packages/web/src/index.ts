export { LocalCveStore } from "./cve/LocalCveStore.js";

export { MeteredInferenceAdapter } from "./llm/MeteredInferenceAdapter.js";
export type {
  InferenceMetrics,
  MeteredInferenceAdapterOptions,
} from "./llm/MeteredInferenceAdapter.js";

export {
  exportReportJson,
  exportReportMarkdown,
  minimizeRecord,
  minimizeReport,
  minimizeText,
  sha256,
} from "./minimizer/OutputMinimizer.js";
export type { MinimizeOptions } from "./minimizer/OutputMinimizer.js";

export {
  ReviewWorkspaceService,
  createDeterministicPng16x16,
  extractPackageDependenciesFromDiff,
} from "./service/ReviewWorkspaceService.js";
export type {
  AuditLogSnapshot,
  CaseValidationError,
  CreateCaseInput,
  ReindexResult,
  ReviewWorkspaceServiceOptions,
  ToolExecutionSummary,
} from "./service/ReviewWorkspaceService.js";

export {
  DEFAULT_HOST,
  DEFAULT_PORT,
  MAX_BODY_BYTES,
  assertLoopbackHost,
  createWebServer,
  startWebServer,
} from "./server.js";
export type { RunningWebServer, WebServerOptions } from "./server.js";

export type {
  ConsolidatedFinding,
  ConsolidatedFindingSource,
  ConsolidatedReport,
  DiagramSummary,
  McpCommandMeta,
  McpMetadata,
  McpToolMeta,
  PresetScenario,
  PresetSuggestedTool,
  ReviewProgressEvent,
  ScreenshotHypothesis,
  StoredCase,
  ToolTraceEntry,
  VisionSummary,
} from "./types.js";

export {
  cloneGithubRepo,
  fetchGithubPrDiff,
  parseGithubPrUrl,
  parseGithubRepoUrl,
} from "./source/GithubSourceHelper.js";
export type {
  ClonedGithubRepo,
  FetchedGithubPrDiff,
  GithubSourceError,
  ParsedGithubPrUrl,
  ParsedGithubRepoUrl,
} from "./source/GithubSourceHelper.js";

export { buildDsoError } from "./errors.js";
export type { DsoErrorPayload } from "./errors.js";

export {
  computeLocalGitDiff,
  getWorkspaceGitInfo,
  isValidGitRef,
  listWorkspaceDirectories,
} from "./source/LocalRepoService.js";
export type {
  LocalGitDiffMode,
  LocalGitDiffRequest,
  LocalGitDiffResult,
  LocalRepoError,
  WorkspaceDirEntry,
  WorkspaceDirListing,
  WorkspaceGitInfo,
} from "./source/LocalRepoService.js";
