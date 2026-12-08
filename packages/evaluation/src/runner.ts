import type { Result, ReviewReport } from "@devsecops/core";

import type { ExpectedSet } from "./expected.js";
import type { ReviewOutcome } from "./scoring.js";

export interface ReviewFailure {
  readonly kind: string;
  readonly message: string;
}

export interface RunGoldenSetInput {
  readonly expected: ExpectedSet;
  readonly loadDiff: (prId: string) => Promise<string>;
  readonly review: (
    prId: string,
    diff: string,
  ) => Promise<Result<ReviewReport, ReviewFailure>>;
  readonly prIds?: readonly string[];
  readonly now?: () => number;
}

/** Reviews each selected PR and never throws: failures become error outcomes. */
export async function runGoldenSet(
  input: RunGoldenSetInput,
): Promise<readonly ReviewOutcome[]> {
  const now = input.now ?? (() => Date.now());
  const selected =
    input.prIds === undefined
      ? input.expected.prs
      : input.expected.prs.filter((pr) => input.prIds?.includes(pr.id));

  const outcomes: ReviewOutcome[] = [];
  for (const pr of selected) {
    const startedAt = now();
    try {
      const diff = await input.loadDiff(pr.id);
      const result = await input.review(pr.id, diff);
      const durationMs = Math.max(0, now() - startedAt);
      if (result.ok) {
        outcomes.push({ prId: pr.id, ok: true, findings: result.value.findings, durationMs });
      } else {
        outcomes.push({
          prId: pr.id,
          ok: false,
          errorKind: result.error.kind,
          durationMs,
        });
      }
    } catch {
      outcomes.push({
        prId: pr.id,
        ok: false,
        errorKind: "exception",
        durationMs: Math.max(0, now() - startedAt),
      });
    }
  }

  return outcomes;
}
