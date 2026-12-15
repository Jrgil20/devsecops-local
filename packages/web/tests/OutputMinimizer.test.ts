import { describe, expect, it } from "vitest";

import { SecretScanner } from "@devsecops/core";

import {
  exportReportJson,
  exportReportMarkdown,
  minimizeReport,
  minimizeText,
  sha256,
} from "../src/minimizer/OutputMinimizer.js";
import type { ConsolidatedReport } from "../src/types.js";

const scanner = new SecretScanner(
  [
    { type: "aws_access_key", regex: "AKIA[0-9A-Z]{16}" },
    { type: "github_pat", regex: "ghp_[A-Za-z0-9]{36}" },
  ],
  { enabled: false, minLength: 32, minEntropyBitsPerChar: 3.5 },
);

const options = {
  workspaceRoot: "/home/alice/projects/devsecops",
  secrets: scanner,
  envDenyPrefixes: ["AWS_", "GITHUB_", "OPENAI_"],
};

describe("OutputMinimizer", () => {
  it("redacts secrets, workspace paths, home directories, and denied env values", () => {
    const raw = [
      "Key: AKIAIOSFODNN7EXAMPLE",
      "Path: /home/alice/projects/devsecops/src/index.ts",
      "Other: /home/bob/secrets.txt",
      "Env: AWS_SECRET_ACCESS_KEY=supersecretvalue GITHUB_TOKEN=gh_tok_123",
    ].join("\n");

    const minimized = minimizeText(raw, options);

    expect(minimized).not.toContain("AKIAIOSFODNN7EXAMPLE");
    expect(minimized).toContain("[REDACTED:aws_access_key]");
    expect(minimized).not.toContain("/home/alice/projects/devsecops");
    expect(minimized).toContain("<workspace>/src/index.ts");
    expect(minimized).not.toContain("/home/bob");
    expect(minimized).toContain("~/secrets.txt");
    expect(minimized).toContain("AWS_SECRET_ACCESS_KEY=[REDACTED:env]");
    expect(minimized).toContain("GITHUB_TOKEN=[REDACTED:env]");
    expect(minimized).not.toContain("supersecretvalue");
    expect(minimized).not.toContain("gh_tok_123");
  });

  it("computes deterministic sha256 digests", () => {
    const hash = sha256("hello-devsecops");
    expect(hash).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(sha256("hello-devsecops")).toBe(hash);
  });

  it("minimizes consolidated reports and exports JSON and neutral Spanish Markdown", () => {
    const report: ConsolidatedReport = {
      schemaVersion: 1,
      network: "disabled",
      caseId: "case-001",
      generatedAt: "2026-12-15T12:00:00.000Z",
      reproducibility: {
        diffSha256: sha256("diff"),
        corpusSha256: sha256("corpus"),
        modelConfig: { mode: "mock", path: "/home/alice/projects/devsecops" },
      },
      metrics: { latencyMs: 42, ttftMs: 5 },
      findings: [
        {
          id: "f-1",
          severity: "blocker",
          title: "Credencial expuesta en /home/alice/projects/devsecops/src/app.ts",
          message: "Detectada clave AKIAIOSFODNN7EXAMPLE con AWS_SESSION_TOKEN=xyz123",
          suggestion: "Rotar credencial y usar variables seguras.",
          source: "diff",
          confidence: 0.95,
          file: "/home/alice/projects/devsecops/src/app.ts",
          line: 12,
          evidence: [
            {
              source: "rag",
              ref: "security/SEC-001.md",
              quote: "Nunca almacenar AKIAIOSFODNN7EXAMPLE en el repositorio.",
              confidence: 0.95,
            },
          ],
        },
      ],
      abstention: { triggered: false, reason: null },
      diagram: null,
      vision: [],
      toolTrace: [],
      auditChainValid: true,
    };

    const minimized = minimizeReport(report, options);
    const exportedJson = exportReportJson(minimized);

    expect(exportedJson.schemaVersion).toBe(1);
    expect(exportedJson.network).toBe("disabled");
    expect(exportedJson.findings[0]?.message).not.toContain("AKIAIOSFODNN7EXAMPLE");
    expect(exportedJson.findings[0]?.message).not.toContain("xyz123");
    expect(exportedJson.findings[0]?.file).toBe("<workspace>/src/app.ts");

    const markdown = exportReportMarkdown(minimized);
    expect(markdown).toContain("# Reporte de Revisión DevSecOps Local");
    expect(markdown).toContain("## Metadatos y Reproducibilidad");
    expect(markdown).toContain("## Hallazgos");
    expect(markdown).toContain("`security/SEC-001.md`");
    expect(markdown).not.toContain("AKIAIOSFODNN7EXAMPLE");
  });
});
