import { describe, expect, it } from "vitest";

import {
  mockOutcomes,
  renderComparisonMarkdown,
  renderRunMarkdown,
  scoreRun,
} from "../src/index.js";
import type { RunDocument } from "../src/index.js";
import { expectedSet, ruleDocuments } from "./fixtures.js";

function documentWith(
  label: string,
  mode: "perfect" | "empty",
): RunDocument {
  const score = scoreRun(expectedSet, mockOutcomes(expectedSet, mode, ruleDocuments), {
    ruleDocuments,
  });
  return {
    label,
    model: `${label}-model`,
    endpoint: "http://127.0.0.1:8087",
    generatedAt: "2026-12-08T12:00:00.000Z",
    score,
  };
}

describe("renderRunMarkdown", () => {
  it("renders the aggregate and per-PR tables plus the run metadata", () => {
    const markdown = renderRunMarkdown(documentWith("base-7b", "perfect"));

    expect(markdown).toContain("base-7b");
    expect(markdown).toContain("base-7b-model");
    expect(markdown).toContain("| partition |");
    expect(markdown).toContain("| holdout |");
    expect(markdown).toContain("PR-001");
    expect(markdown).toContain("p50");
  });

  it("lists missed defects and false positives separately", () => {
    const markdown = renderRunMarkdown(documentWith("lora", "empty"));

    expect(markdown).toContain("Missed defects");
    expect(markdown).toMatch(/PR-001-D1/);
    expect(markdown).toContain("False positives");
  });
});

describe("renderComparisonMarkdown", () => {
  it("renders both runs with deltas", () => {
    const result = renderComparisonMarkdown({
      baseline: documentWith("base-7b", "empty"),
      candidate: documentWith("lora", "perfect"),
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toContain("base-7b");
      expect(result.value).toContain("lora");
      expect(result.value).toContain("Δ");
      expect(result.value).toContain("+1.00");
    }
  });

  it("refuses to compare runs scored on different expected sets", () => {
    const baseline = documentWith("base-7b", "empty");
    const candidate = documentWith("lora", "perfect");
    const modified: RunDocument = {
      ...candidate,
      score: { ...candidate.score, expectedDefects: 99 },
    };

    const result = renderComparisonMarkdown({ baseline, candidate: modified });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("expected");
    }
  });
});
