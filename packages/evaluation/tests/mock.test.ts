import { describe, expect, it } from "vitest";

import { mockOutcomes, scoreRun } from "../src/index.js";
import { expectedSet, ruleDocuments } from "./fixtures.js";

describe("mockOutcomes", () => {
  it("produces a perfect, fully cited run", () => {
    const outcomes = mockOutcomes(expectedSet, "perfect", ruleDocuments);
    const run = scoreRun(expectedSet, outcomes, { ruleDocuments });

    expect(run.all.recall).toBe(1);
    expect(run.all.citedRecall).toBe(1);
    expect(run.all.precision).toBe(1);
    expect(run.all.falsePositives).toBe(0);
  });

  it("produces an empty run without findings", () => {
    const outcomes = mockOutcomes(expectedSet, "empty", ruleDocuments);
    const run = scoreRun(expectedSet, outcomes, { ruleDocuments });

    expect(run.all.recall).toBe(0);
    expect(run.all.citedRecall).toBe(0);
    expect(run.all.precision).toBeNull();
    expect(run.all.falsePositives).toBe(0);
  });

  it("is deterministic", () => {
    const first = mockOutcomes(expectedSet, "perfect", ruleDocuments);
    const second = mockOutcomes(expectedSet, "perfect", ruleDocuments);

    expect(second).toEqual(first);
  });
});
