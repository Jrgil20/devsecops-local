export {
  EXPECTED_SCHEMA_VERSION,
  documentOfRef,
  parseExpected,
  prPartition,
  totalDefects,
  unresolvedRuleIds,
} from "./expected.js";
export type {
  ExpectedDefect,
  ExpectedPr,
  ExpectedSet,
  Partition,
} from "./expected.js";

export { DEFAULT_LINE_TOLERANCE, scoreRun } from "./scoring.js";
export type {
  DefectScore,
  FalsePositive,
  PartitionScore,
  PrScore,
  ReviewOutcome,
  RunScore,
  ScoreOptions,
} from "./scoring.js";

export { renderComparisonMarkdown, renderRunMarkdown } from "./report.js";
export type { ComparisonInput, RunDocument } from "./report.js";

export { mockOutcomes } from "./mock.js";
export type { MockMode } from "./mock.js";

export { runGoldenSet } from "./runner.js";
export type { ReviewFailure, RunGoldenSetInput } from "./runner.js";
