import type { Evidence, Finding, Severity } from "@devsecops/core";

import type { ExpectedSet, ReviewOutcome } from "../src/index.js";

export const expectedSet: ExpectedSet = {
  version: 2,
  lineNumbering: "new-file",
  holdout: ["PR-002"],
  prs: [
    {
      id: "PR-001",
      file: "PR-001.diff",
      defects: [
        {
          id: "PR-001-D1",
          file: "src/domain/user.ts",
          line: 10,
          severity: "major",
          rule: "ARCH-001",
          description: "The domain imports the infrastructure adapter.",
        },
        {
          id: "PR-001-D2",
          file: "src/domain/user.ts",
          line: 20,
          severity: "blocker",
          rule: "OWASP-LLM-02",
          description: "An access key is committed in source.",
        },
      ],
    },
    {
      id: "PR-002",
      file: "PR-002.diff",
      defects: [
        {
          id: "PR-002-D1",
          file: "src/app.ts",
          line: 5,
          severity: "major",
          rule: "API-001",
          description: "The route trusts the request body without validation.",
        },
      ],
    },
  ],
};

export const ruleDocuments = new Map([
  ["ARCH-001", "adr/ADR-001.md"],
  ["OWASP-LLM-02", "owasp/OWASP-LLM-02.md"],
  ["API-001", "api/API-001.md"],
]);

let evidenceCounter = 0;

export function evidenceFor(document: string): Evidence {
  evidenceCounter += 1;
  return {
    source: "rag",
    ref: `${document}#section#${evidenceCounter}`,
    quote: "cited document text",
    confidence: 0.9,
  };
}

export function finding(
  overrides: Partial<Finding> & {
    readonly severity?: Severity;
    readonly document?: string;
  } = {},
): Finding {
  const { document, ...rest } = overrides;
  const evidence = rest.evidence ?? (document ? [evidenceFor(document)] : []);
  return {
    id: "finding-1",
    severity: "major",
    title: "Finding",
    message: "Message",
    suggestion: "Suggestion",
    source: "diff",
    confidence: 0.8,
    evidence,
    ...rest,
  };
}

export function okOutcome(
  prId: string,
  findings: readonly Finding[],
  durationMs = 100,
): ReviewOutcome {
  return { prId, ok: true, findings, durationMs };
}

export function errorOutcome(
  prId: string,
  errorKind = "parse",
  durationMs = 100,
): ReviewOutcome {
  return { prId, ok: false, errorKind, durationMs };
}
