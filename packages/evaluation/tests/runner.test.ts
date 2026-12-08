import { describe, expect, it } from "vitest";
import { fail, ok } from "@devsecops/core";

import { runGoldenSet } from "../src/index.js";
import { expectedSet, finding } from "./fixtures.js";

function clock(values: readonly number[]): () => number {
  let index = 0;
  return () => {
    const value = values[index] ?? values[values.length - 1] ?? 0;
    index += 1;
    return value;
  };
}

describe("runGoldenSet", () => {
  it("reviews every PR in order and measures the wall time of each review", async () => {
    const reviewed: string[] = [];
    const outcomes = await runGoldenSet({
      expected: expectedSet,
      loadDiff: async (prId) => `diff for ${prId}`,
      review: async (prId) => {
        reviewed.push(prId);
        return ok({
          caseId: prId,
          findings: [finding({ file: "src/domain/user.ts", line: 10 })],
          generatedAt: "2026-12-08T12:00:00.000Z",
        });
      },
      now: clock([0, 5, 40, 100]),
    });

    expect(reviewed).toEqual(["PR-001", "PR-002"]);
    expect(outcomes).toHaveLength(2);
    expect(outcomes[0]).toMatchObject({ prId: "PR-001", ok: true, durationMs: 5 });
    expect(outcomes[1]).toMatchObject({ prId: "PR-002", ok: true, durationMs: 60 });
  });

  it("records a failed review without throwing and continues", async () => {
    const outcomes = await runGoldenSet({
      expected: expectedSet,
      loadDiff: async (prId) => {
        if (prId === "PR-001") {
          throw new Error("diff missing");
        }
        return "diff";
      },
      review: async (prId) => fail({ kind: "parse", message: "bad json" }),
      now: clock([0, 1, 2, 3]),
    });

    expect(outcomes[0]).toMatchObject({
      prId: "PR-001",
      ok: false,
      errorKind: "exception",
    });
    expect(outcomes[1]).toMatchObject({ prId: "PR-002", ok: false, errorKind: "parse" });
  });

  it("can be limited to the hold-out PRs", async () => {
    const reviewed: string[] = [];
    await runGoldenSet({
      expected: expectedSet,
      prIds: ["PR-002"],
      loadDiff: async () => "diff",
      review: async (prId) => {
        reviewed.push(prId);
        return ok({ caseId: prId, findings: [], generatedAt: "2026-12-08T12:00:00.000Z" });
      },
      now: clock([0, 1, 2, 3]),
    });

    expect(reviewed).toEqual(["PR-002"]);
  });
});
