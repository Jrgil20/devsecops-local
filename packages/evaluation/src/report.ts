import { fail, ok } from "@devsecops/core";
import type { Result } from "@devsecops/core";

import type { PartitionScore, PrScore, RunScore } from "./scoring.js";

export interface RunDocument {
  readonly label: string;
  readonly model: string;
  readonly endpoint: string;
  readonly generatedAt: string;
  readonly score: RunScore;
}

export interface ComparisonInput {
  readonly baseline: RunDocument;
  readonly candidate: RunDocument;
}

export function renderRunMarkdown(document: RunDocument): string {
  const { score } = document;
  const lines: string[] = [];

  lines.push(`# Golden-set run — ${document.label}`, "");
  lines.push("| field | value |", "| --- | --- |");
  lines.push(`| model | ${document.model} |`);
  lines.push(`| endpoint | ${document.endpoint} |`);
  lines.push(`| generated at | ${document.generatedAt} |`);
  lines.push(`| expected defects | ${score.expectedDefects} |`);
  lines.push(
    `| unresolved rules | ${score.unresolvedRules.length === 0 ? "none" : score.unresolvedRules.join(", ")} |`,
  );
  lines.push("");

  lines.push("## Aggregate", "");
  lines.push(
    "| partition | defects | matched | recall | cited | cited recall | citation rate | findings | false positives | precision | FP/PR |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  );
  lines.push(partitionRow("all", score.all));
  lines.push(partitionRow("train", score.train));
  lines.push(partitionRow("holdout", score.holdout));
  lines.push("");
  lines.push(
    `Latency: p50 = ${score.latency.p50Ms} ms, p95 = ${score.latency.p95Ms} ms, total = ${score.latency.totalMs} ms.`,
  );
  lines.push("");

  lines.push("## Per PR", "");
  lines.push(
    "| PR | partition | error | defects | matched | cited | findings | false positives | ms |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  );
  for (const pr of score.prs) {
    lines.push(prRow(pr));
  }
  lines.push("");

  const missed = score.prs.flatMap((pr) =>
    pr.defects
      .filter((defect) => !defect.matched)
      .map(
        (defect) =>
          `- ${defect.defectId} — ${defect.file}:${defect.line} [${defect.severity}] ${defect.rule}`,
      ),
  );
  lines.push("## Missed defects", "");
  lines.push(missed.length === 0 ? "None." : missed.join("\n"));
  lines.push("");

  const falsePositives = score.prs.flatMap((pr) =>
    pr.falsePositives.map(
      (finding) =>
        `- ${pr.prId}: ${finding.findingId} "${finding.title}" (${finding.file ?? "no file"}:${finding.line ?? "-"})`,
    ),
  );
  lines.push("## False positives", "");
  lines.push(falsePositives.length === 0 ? "None." : falsePositives.join("\n"));
  lines.push("");

  return `${lines.join("\n").trimEnd()}\n`;
}

export function renderComparisonMarkdown(
  input: ComparisonInput,
): Result<string, string> {
  const baseline = input.baseline.score;
  const candidate = input.candidate.score;

  if (baseline.expectedDefects !== candidate.expectedDefects) {
    return fail(
      `runs were scored on different expected sets: ${baseline.expectedDefects} vs ${candidate.expectedDefects} expected defects`,
    );
  }

  const lines: string[] = [];
  lines.push(
    `# Golden-set comparison — ${input.baseline.label} vs ${input.candidate.label}`,
    "",
  );
  lines.push("| run | model | endpoint | generated at |", "| --- | --- | --- | --- |");
  lines.push(
    `| ${input.baseline.label} | ${input.baseline.model} | ${input.baseline.endpoint} | ${input.baseline.generatedAt} |`,
  );
  lines.push(
    `| ${input.candidate.label} | ${input.candidate.model} | ${input.candidate.endpoint} | ${input.candidate.generatedAt} |`,
  );
  lines.push("");

  lines.push("## All PRs", "");
  lines.push(comparisonTable(baseline.all, candidate.all));
  lines.push("");
  lines.push("## Hold-out", "");
  lines.push(comparisonTable(baseline.holdout, candidate.holdout));
  lines.push("");

  lines.push("| latency | baseline | candidate | Δ |", "| --- | --- | --- | --- |");
  lines.push(
    `| p50 ms | ${baseline.latency.p50Ms} | ${candidate.latency.p50Ms} | ${signed(baseline.latency.p50Ms, candidate.latency.p50Ms)} |`,
  );
  lines.push(
    `| p95 ms | ${baseline.latency.p95Ms} | ${candidate.latency.p95Ms} | ${signed(baseline.latency.p95Ms, candidate.latency.p95Ms)} |`,
  );
  lines.push("");

  return ok(`${lines.join("\n").trimEnd()}\n`);
}

function comparisonTable(
  baseline: PartitionScore,
  candidate: PartitionScore,
): string {
  const lines: string[] = [];
  lines.push("| metric | baseline | candidate | Δ |", "| --- | --- | --- | --- |");
  const metrics: ReadonlyArray<{
    readonly label: string;
    readonly pick: (score: PartitionScore) => number | null;
    readonly digits: number;
  }> = [
    { label: "defects", pick: (score) => score.defects, digits: 0 },
    { label: "matched", pick: (score) => score.matched, digits: 0 },
    { label: "recall", pick: (score) => score.recall, digits: 2 },
    { label: "cited", pick: (score) => score.cited, digits: 0 },
    { label: "cited recall", pick: (score) => score.citedRecall, digits: 2 },
    { label: "citation rate", pick: (score) => score.citationRate, digits: 2 },
    { label: "findings", pick: (score) => score.findings, digits: 0 },
    { label: "false positives", pick: (score) => score.falsePositives, digits: 0 },
    { label: "precision", pick: (score) => score.precision, digits: 2 },
    { label: "FP/PR", pick: (score) => score.fpPerPr, digits: 2 },
  ];

  for (const metric of metrics) {
    const before = metric.pick(baseline);
    const after = metric.pick(candidate);
    lines.push(
      `| ${metric.label} | ${format(before, metric.digits)} | ${format(after, metric.digits)} | ${delta(before, after, metric.digits)} |`,
    );
  }

  return lines.join("\n");
}

function partitionRow(label: string, score: PartitionScore): string {
  return `| ${label} | ${score.defects} | ${score.matched} | ${format(score.recall, 2)} | ${score.cited} | ${format(score.citedRecall, 2)} | ${format(score.citationRate, 2)} | ${score.findings} | ${score.falsePositives} | ${format(score.precision, 2)} | ${format(score.fpPerPr, 2)} |`;
}

function prRow(pr: PrScore): string {
  return `| ${pr.prId} | ${pr.partition} | ${pr.error ?? "-"} | ${pr.defects.length} | ${pr.matched} | ${pr.cited} | ${pr.findings} | ${pr.falsePositives.length} | ${pr.durationMs} |`;
}

function format(value: number | null, digits: number): string {
  return value === null ? "n/a" : value.toFixed(digits);
}

function delta(before: number | null, after: number | null, digits: number): string {
  if (before === null || after === null) {
    return "n/a";
  }
  const difference = after - before;
  const text = difference.toFixed(digits);
  return difference >= 0 ? `+${text}` : text;
}

function signed(before: number, after: number): string {
  return delta(before, after, 0) === "n/a" ? "n/a" : delta(before, after, 0);
}
