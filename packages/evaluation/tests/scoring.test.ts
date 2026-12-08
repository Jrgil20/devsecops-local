import { describe, expect, it } from "vitest";

import { scoreRun } from "../src/index.js";
import {
  errorOutcome,
  expectedSet,
  finding,
  okOutcome,
  ruleDocuments,
} from "./fixtures.js";

const options = { ruleDocuments, lineTolerance: 2 };

function score(outcomes: Parameters<typeof scoreRun>[1]) {
  return scoreRun(expectedSet, outcomes, options);
}

describe("scoreRun", () => {
  it("scores a perfect, fully cited run at one", () => {
    const run = score([
      okOutcome("PR-001", [
        finding({
          file: "src/domain/user.ts",
          line: 10,
          document: "adr/ADR-001.md",
        }),
        finding({
          id: "finding-2",
          severity: "blocker",
          file: "src/domain/user.ts",
          line: 20,
          document: "owasp/OWASP-LLM-02.md",
        }),
      ]),
      okOutcome("PR-002", [
        finding({
          file: "src/app.ts",
          line: 5,
          document: "api/API-001.md",
        }),
      ]),
    ]);

    expect(run.all.recall).toBe(1);
    expect(run.all.citedRecall).toBe(1);
    expect(run.all.citationRate).toBe(1);
    expect(run.all.precision).toBe(1);
    expect(run.all.falsePositives).toBe(0);
    expect(run.all.severityAgrees).toBe(3);
    expect(run.unresolvedRules).toEqual([]);
  });

  it("accepts a line within two lines of the defect and rejects three", () => {
    const run = score([
      okOutcome("PR-001", [
        finding({ file: "src/domain/user.ts", line: 12 }),
        finding({ id: "finding-2", file: "src/domain/user.ts", line: 3 }),
      ]),
      okOutcome("PR-002", []),
    ]);

    expect(run.all.matched).toBe(1);
    expect(run.all.recall).toBeCloseTo(1 / 3, 5);
  });

  it("matches a located finding even when the severity is wrong", () => {
    const run = score([
      okOutcome("PR-001", [
        finding({ severity: "minor", file: "src/domain/user.ts", line: 10 }),
      ]),
      okOutcome("PR-002", []),
    ]);

    expect(run.all.matched).toBe(1);
    expect(run.all.severityAgrees).toBe(0);
  });

  it("requires the citation to name the document of the expected rule", () => {
    const run = score([
      okOutcome("PR-001", [
        finding({
          file: "src/domain/user.ts",
          line: 10,
          document: "style/STYLE-001.md",
        }),
        finding({
          id: "finding-2",
          file: "src/domain/user.ts",
          line: 20,
          document: "adr/ADR-001.md",
        }),
      ]),
      okOutcome("PR-002", []),
    ]);

    expect(run.all.matched).toBe(2);
    expect(run.all.cited).toBe(0);
    expect(run.all.citationRate).toBe(0);
  });

  it("counts unmatched, unlocated and duplicate findings as false positives", () => {
    const run = score([
      okOutcome("PR-001", [
        finding({ file: "src/domain/user.ts", line: 10 }),
        finding({ id: "finding-2", file: "src/domain/user.ts", line: 11 }),
        finding({ id: "finding-3", file: "src/elsewhere.ts", line: 99 }),
        finding({ id: "finding-4", title: "No location" }),
      ]),
      okOutcome("PR-002", []),
    ]);

    expect(run.all.matched).toBe(1);
    expect(run.prs[0]!.falsePositives).toHaveLength(3);
    expect(run.all.precision).toBeCloseTo(1 / 4, 5);
    expect(run.all.fpPerPr).toBeCloseTo(3 / 2, 5);
  });

  it("keeps hold-out and training partitions separate", () => {
    const run = score([
      okOutcome("PR-001", [
        finding({ file: "src/domain/user.ts", line: 10 }),
      ]),
      okOutcome("PR-002", []),
    ]);

    expect(run.train.defects).toBe(2);
    expect(run.train.matched).toBe(1);
    expect(run.train.recall).toBe(0.5);
    expect(run.holdout.defects).toBe(1);
    expect(run.holdout.recall).toBe(0);
  });

  it("records failed reviews and fills missing outcomes as errors", () => {
    const run = score([errorOutcome("PR-001")]);

    expect(run.prs[0]!.error).toBe("parse");
    expect(run.prs[1]!.error).toBe("missing");
    expect(run.all.matched).toBe(0);
    expect(run.all.recall).toBe(0);
    expect(run.all.precision).toBeNull();
  });

  it("reports nearest-rank p50 and p95 latency over every PR", () => {
    const run = score([
      okOutcome("PR-001", [], 10),
      okOutcome("PR-002", [], 20),
    ]);

    expect(run.latency.p50Ms).toBe(10);
    expect(run.latency.p95Ms).toBe(20);
    expect(run.latency.totalMs).toBe(30);
  });

  it("lists rule ids that have no corpus document", () => {
    const run = scoreRun(
      expectedSet,
      [okOutcome("PR-001", []), okOutcome("PR-002", [])],
      { ruleDocuments: new Map([["ARCH-001", "adr/ADR-001.md"]]), lineTolerance: 2 },
    );

    expect(run.unresolvedRules).toEqual(["API-001", "OWASP-LLM-02"]);
  });
});
