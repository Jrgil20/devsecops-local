import type { Finding } from "@devsecops/core";

import type { ExpectedDefect, ExpectedSet } from "./expected.js";
import type { ReviewOutcome } from "./scoring.js";

export type MockMode = "perfect" | "empty";

const MOCK_DURATION_MS = 1_000;

/**
 * Deterministic stand-in for a model run. `perfect` reproduces every expected
 * defect with the correct severity, location and corpus citation; `empty`
 * returns no findings. Used by the CLI self-check and the tests.
 */
export function mockOutcomes(
  expected: ExpectedSet,
  mode: MockMode,
  ruleDocuments: ReadonlyMap<string, string>,
): readonly ReviewOutcome[] {
  return expected.prs.map((pr) => {
    if (mode === "empty") {
      return { prId: pr.id, ok: true, findings: [], durationMs: MOCK_DURATION_MS };
    }

    const findings = pr.defects.map((defect, index) =>
      findingFor(defect, index, ruleDocuments),
    );
    return { prId: pr.id, ok: true, findings, durationMs: MOCK_DURATION_MS };
  });
}

function findingFor(
  defect: ExpectedDefect,
  index: number,
  ruleDocuments: ReadonlyMap<string, string>,
): Finding {
  const document = ruleDocuments.get(defect.rule) ?? "corpus/unknown.md";
  return {
    id: `finding-${index + 1}`,
    severity: defect.severity,
    title: `Seeded defect ${defect.id}`,
    message: defect.description,
    suggestion: `Apply the ${defect.rule} rule.`,
    source: "diff",
    confidence: 0.9,
    evidence: [
      {
        source: "rag",
        ref: `${document}#seeded#0`,
        quote: "seeded citation",
        confidence: 0.9,
      },
    ],
    file: defect.file,
    line: defect.line,
  };
}
