import type { Evidence } from "./evidence.js";
import type { Severity } from "./severity.js";

export const FINDING_SOURCES = ["diff", "diagram", "screenshot"] as const;

export type FindingSource = (typeof FINDING_SOURCES)[number];

export interface Finding {
  readonly id: string;
  readonly severity: Severity;
  readonly title: string;
  readonly message: string;
  readonly suggestion: string;
  readonly source: FindingSource;
  readonly confidence: number;
  readonly evidence: readonly Evidence[];
  readonly file?: string;
  readonly line?: number;
}
