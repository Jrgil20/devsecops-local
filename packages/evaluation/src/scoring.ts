import type { Finding, Severity } from "@devsecops/core";

import type { ExpectedPr, ExpectedSet, Partition } from "./expected.js";
import {
  documentOfRef,
  prPartition,
  totalDefects,
  unresolvedRuleIds,
} from "./expected.js";

export const DEFAULT_LINE_TOLERANCE = 2;

export type ReviewOutcome =
  | {
      readonly prId: string;
      readonly ok: true;
      readonly findings: readonly Finding[];
      readonly durationMs: number;
    }
  | {
      readonly prId: string;
      readonly ok: false;
      readonly errorKind: string;
      readonly durationMs: number;
    };

export interface FalsePositive {
  readonly findingId: string;
  readonly title: string;
  readonly file: string | null;
  readonly line: number | null;
}

export interface DefectScore {
  readonly defectId: string;
  readonly file: string;
  readonly line: number;
  readonly severity: Severity;
  readonly rule: string;
  readonly matched: boolean;
  readonly cited: boolean;
  readonly severityAgrees: boolean;
  readonly findingId: string | null;
  readonly findingLine: number | null;
}

export interface PrScore {
  readonly prId: string;
  readonly partition: Partition;
  readonly error: string | null;
  readonly durationMs: number;
  readonly defects: readonly DefectScore[];
  readonly findings: number;
  readonly matched: number;
  readonly cited: number;
  readonly severityAgrees: number;
  readonly falsePositives: readonly FalsePositive[];
}

export interface PartitionScore {
  readonly defects: number;
  readonly matched: number;
  readonly cited: number;
  readonly severityAgrees: number;
  readonly findings: number;
  readonly falsePositives: number;
  readonly recall: number;
  readonly citedRecall: number;
  readonly citationRate: number | null;
  readonly precision: number | null;
  readonly fpPerPr: number;
}

export interface RunScore {
  readonly expectedDefects: number;
  readonly prs: readonly PrScore[];
  readonly all: PartitionScore;
  readonly train: PartitionScore;
  readonly holdout: PartitionScore;
  readonly latency: {
    readonly p50Ms: number;
    readonly p95Ms: number;
    readonly totalMs: number;
  };
  readonly unresolvedRules: readonly string[];
}

export interface ScoreOptions {
  readonly ruleDocuments: ReadonlyMap<string, string>;
  readonly lineTolerance?: number;
}

/**
 * Scores one golden-set run.
 *
 * Policy (documented in `evaluation/README.md`):
 * - a finding matches a defect when the PR and file are equal and the line is
 *   within `lineTolerance`; each finding matches at most one defect and each
 *   defect at most one finding, nearest first;
 * - a match is cited when one resolved evidence ref names the corpus document
 *   whose frontmatter id is the expected rule;
 * - unmatched findings are false positives; findings without file and line can
 *   never match.
 */
export function scoreRun(
  expected: ExpectedSet,
  outcomes: readonly ReviewOutcome[],
  options: ScoreOptions,
): RunScore {
  const tolerance = options.lineTolerance ?? DEFAULT_LINE_TOLERANCE;
  const outcomeByPr = new Map(outcomes.map((outcome) => [outcome.prId, outcome]));

  const prs = expected.prs.map((pr) =>
    scorePr(
      pr,
      prPartition(expected, pr.id),
      outcomeByPr.get(pr.id),
      tolerance,
      options.ruleDocuments,
    ),
  );

  const durations = prs.map((pr) => pr.durationMs);
  const totalMs = durations.reduce((total, value) => total + value, 0);

  return {
    expectedDefects: totalDefects(expected),
    prs,
    all: aggregate(prs),
    train: aggregate(prs.filter((pr) => pr.partition === "train")),
    holdout: aggregate(prs.filter((pr) => pr.partition === "holdout")),
    latency: {
      p50Ms: nearestRankPercentile(durations, 0.5),
      p95Ms: nearestRankPercentile(durations, 0.95),
      totalMs,
    },
    unresolvedRules: unresolvedRuleIds(expected, options.ruleDocuments),
  };
}

function scorePr(
  pr: ExpectedPr,
  partition: Partition,
  outcome: ReviewOutcome | undefined,
  tolerance: number,
  ruleDocuments: ReadonlyMap<string, string>,
): PrScore {
  const findings = outcome !== undefined && outcome.ok ? outcome.findings : [];
  const used = new Set<number>();

  const defects = pr.defects.map((defect): DefectScore => {
    let bestIndex = -1;
    let bestDelta = Number.POSITIVE_INFINITY;

    for (let index = 0; index < findings.length; index += 1) {
      if (used.has(index)) {
        continue;
      }
      const finding = findings[index];
      if (finding === undefined || finding.file !== defect.file || finding.line === undefined) {
        continue;
      }
      const delta = Math.abs(finding.line - defect.line);
      if (delta <= tolerance && delta < bestDelta) {
        bestIndex = index;
        bestDelta = delta;
      }
    }

    if (bestIndex === -1) {
      return {
        defectId: defect.id,
        file: defect.file,
        line: defect.line,
        severity: defect.severity,
        rule: defect.rule,
        matched: false,
        cited: false,
        severityAgrees: false,
        findingId: null,
        findingLine: null,
      };
    }

    used.add(bestIndex);
    const finding = findings[bestIndex]!;
    const expectedDocument = ruleDocuments.get(defect.rule);
    const cited =
      expectedDocument !== undefined &&
      finding.evidence.some(
        (evidence) => documentOfRef(evidence.ref) === expectedDocument,
      );

    return {
      defectId: defect.id,
      file: defect.file,
      line: defect.line,
      severity: defect.severity,
      rule: defect.rule,
      matched: true,
      cited,
      severityAgrees: finding.severity === defect.severity,
      findingId: finding.id,
      findingLine: finding.line ?? null,
    };
  });

  const falsePositives = findings
    .map((finding, index): FalsePositive | null =>
      used.has(index)
        ? null
        : {
            findingId: finding.id,
            title: finding.title,
            file: finding.file ?? null,
            line: finding.line ?? null,
          },
    )
    .filter((entry): entry is FalsePositive => entry !== null);

  return {
    prId: pr.id,
    partition,
    error:
      outcome === undefined ? "missing" : outcome.ok ? null : outcome.errorKind,
    durationMs: outcome?.durationMs ?? 0,
    defects,
    findings: findings.length,
    matched: defects.filter((defect) => defect.matched).length,
    cited: defects.filter((defect) => defect.cited).length,
    severityAgrees: defects.filter((defect) => defect.severityAgrees).length,
    falsePositives,
  };
}

function aggregate(prs: readonly PrScore[]): PartitionScore {
  const defects = sum(prs.map((pr) => pr.defects.length));
  const matched = sum(prs.map((pr) => pr.matched));
  const cited = sum(prs.map((pr) => pr.cited));
  const severityAgrees = sum(prs.map((pr) => pr.severityAgrees));
  const findings = sum(prs.map((pr) => pr.findings));
  const falsePositives = sum(prs.map((pr) => pr.falsePositives.length));

  return {
    defects,
    matched,
    cited,
    severityAgrees,
    findings,
    falsePositives,
    recall: defects === 0 ? 0 : matched / defects,
    citedRecall: defects === 0 ? 0 : cited / defects,
    citationRate: matched === 0 ? null : cited / matched,
    precision: findings === 0 ? null : matched / findings,
    fpPerPr: prs.length === 0 ? 0 : falsePositives / prs.length,
  };
}

function nearestRankPercentile(
  values: readonly number[],
  percentile: number,
): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const rank = Math.ceil(percentile * sorted.length);
  const index = Math.min(sorted.length, Math.max(1, rank)) - 1;
  return sorted[index] ?? 0;
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
