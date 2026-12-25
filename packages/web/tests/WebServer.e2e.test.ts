import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve as resolvePath } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  assertLoopbackHost,
  createDeterministicPng16x16,
  createWebServer,
  startWebServer,
  type RunningWebServer,
} from "../src/index.js";
import { ReviewWorkspaceService } from "../src/service/ReviewWorkspaceService.js";

const REPO_ROOT = resolvePath(process.cwd());

describe("DevSecOps Local WebServer E2E (--mock)", () => {
  let tempWorkspace: string;
  let running: RunningWebServer;
  let service: ReviewWorkspaceService;

  beforeAll(async () => {
    tempWorkspace = await mkdtemp(join(tmpdir(), "devsecops-web-e2e-"));
    service = new ReviewWorkspaceService({
      workspaceRoot: tempWorkspace,
      corpusDir: join(REPO_ROOT, "corpus"),
      securityDir: join(REPO_ROOT, "security"),
      fixturesDir: join(REPO_ROOT, "fixtures"),
      auditFilePath: join(tempWorkspace, "audit.jsonl"),
      mock: true,
    });
    running = await startWebServer({
      service,
      host: "127.0.0.1",
      port: 0,
    });
  });

  afterAll(async () => {
    await running.close();
    await rm(tempWorkspace, { recursive: true, force: true });
  });

  it("rejects non-loopback host bindings such as 0.0.0.0", () => {
    expect(() => assertLoopbackHost("0.0.0.0")).toThrow(/127\.0\.0\.1/);
    expect(() =>
      createWebServer({
        service,
        host: "0.0.0.0",
        port: 0,
      }),
    ).toThrow(/127\.0\.0\.1/);
  });

  it("serves static UI with strict CSP and zero unsafe DOM sinks in app.js", async () => {
    const htmlRes = await fetch(`${running.url}/`);
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get("content-security-policy")).toContain("default-src 'self'");
    expect(htmlRes.headers.get("x-content-type-options")).toBe("nosniff");
    const htmlText = await htmlRes.text();
    expect(htmlText).not.toMatch(/\sstyle\s*=/i);

    const faviconRes = await fetch(`${running.url}/favicon.svg`);
    expect(faviconRes.status).toBe(200);
    expect(faviconRes.headers.get("content-type")).toContain("image/svg+xml");

    const jsRes = await fetch(`${running.url}/app.js`);
    expect(jsRes.status).toBe(200);
    const jsText = await jsRes.text();
    // Ensure app.js contains zero unsafe DOM sinks (excluding comment lines).
    const codeLines = jsText
      .split("\n")
      .filter((line) => !line.trim().startsWith("*") && !line.trim().startsWith("//"))
      .join("\n");
    expect(codeLines).not.toMatch(/\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b|document\.write|\beval\s*\(/);
  });

  it("returns MCP metadata with tools, allowlist commands, sandbox config, and offline CVE snapshot summary", async () => {
    const res = await fetch(`${running.url}/api/mcp/meta`);
    expect(res.status).toBe(200);
    const meta = (await res.json()) as {
      sandbox: { network: string; readOnly: boolean; user: string };
      tools: { name: string; access: string }[];
      allowedCommands: { name: string; bin: string }[];
      cveSnapshot: { advisoryCount: number; packages: { name: string }[] };
    };
    expect(meta.sandbox.network).toBe("none");
    expect(meta.sandbox.readOnly).toBe(true);
    expect(meta.tools.map((t) => t.name)).toEqual([
      "repo.list",
      "repo.read",
      "checks.run",
      "cve.lookup",
      "report.create",
    ]);
    expect(meta.allowedCommands.length).toBeGreaterThanOrEqual(4);
    expect(meta.cveSnapshot.advisoryCount).toBeGreaterThan(0);
    expect(meta.cveSnapshot.packages.some((p) => p.name === "lodash")).toBe(true);
  });

  it("returns health, presets, and idempotent corpus reindex", async () => {
    const healthRes = await fetch(`${running.url}/api/health`);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as {
      status: string;
      network: string;
      mode: string;
      corpus: { documents: number; chunks: number };
    };
    expect(health.status).toBe("ok");
    expect(health.network).toBe("disabled");
    expect(health.mode).toBe("mock");
    expect(health.corpus.documents).toBeGreaterThan(0);

    const presetsRes = await fetch(`${running.url}/api/presets`);
    expect(presetsRes.status).toBe(200);
    const presetsPayload = (await presetsRes.json()) as {
      presets: { id: string; images: { base64: string }[] }[];
    };
    expect(presetsPayload.presets.map((p) => p.id)).toEqual([
      "pr-review",
      "architecture-vlm",
      "adversarial-security",
      "real-arrowmaze",
    ]);
    expect(presetsPayload.presets[1]?.images.length).toBe(1);
    expect(presetsPayload.presets[3]?.images.length).toBe(1);

    const reindex1 = (await (
      await fetch(`${running.url}/api/corpus/reindex`, { method: "POST" })
    ).json()) as { documents: number; chunks: number; corpusSha256: string };
    const reindex2 = (await (
      await fetch(`${running.url}/api/corpus/reindex`, { method: "POST" })
    ).json()) as { documents: number; chunks: number; corpusSha256: string };

    expect(reindex2).toEqual(reindex1);
  });

  it("enforces case validation: >4 images, corrupt image, and workspace path escape", async () => {
    const validPng = createDeterministicPng16x16().toString("base64");

    const tooManyRes = await fetch(`${running.url}/api/cases`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        repositoryPath: ".",
        images: Array.from({ length: 5 }, () => ({
          kind: "diagram",
          mimeType: "image/png",
          base64: validPng,
        })),
      }),
    });
    expect(tooManyRes.status).toBe(400);
    const tooManyJson = (await tooManyRes.json()) as { error: string };
    expect(tooManyJson.error).toBe("too_many_images");

    const corruptRes = await fetch(`${running.url}/api/cases`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        repositoryPath: ".",
        images: [
          {
            kind: "diagram",
            mimeType: "image/png",
            base64: Buffer.from("not-a-valid-png").toString("base64"),
          },
        ],
      }),
    });
    expect(corruptRes.status).toBe(400);
    const corruptJson = (await corruptRes.json()) as { error: string };
    expect(corruptJson.error).toBe("invalid_image");

    const escapeRes = await fetch(`${running.url}/api/cases`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        repositoryPath: "../../etc",
      }),
    });
    expect(escapeRes.status).toBe(400);
    const escapeJson = (await escapeRes.json()) as {
      error: string;
      errorCode: string;
      title: string;
      hint: string;
    };
    expect(escapeJson.error).toBe("invalid_path");
    expect(escapeJson.errorCode).toBe("DSO-PATH-002");
    expect(escapeJson.title.length).toBeGreaterThan(0);
    expect(escapeJson.hint.length).toBeGreaterThan(0);
  });

  it("returns custom DSO error codes and keeps architecture null for screenshot-only cases", async () => {
    const validPng = createDeterministicPng16x16().toString("base64");

    // 1. Empty case -> DSO-CASE-001
    const emptyRes = await fetch(`${running.url}/api/cases`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ repositoryPath: "." }),
    });
    expect(emptyRes.status).toBe(400);
    const emptyJson = (await emptyRes.json()) as {
      error: string;
      errorCode: string;
      title: string;
      hint: string;
    };
    expect(emptyJson.error).toBe("empty_case");
    expect(emptyJson.errorCode).toBe("DSO-CASE-001");
    expect(emptyJson.hint.length).toBeGreaterThan(0);

    // 2. Unknown API route -> DSO-HTTP-002
    const notFoundRes = await fetch(`${running.url}/api/does-not-exist`);
    expect(notFoundRes.status).toBe(404);
    const notFoundJson = (await notFoundRes.json()) as { errorCode: string };
    expect(notFoundJson.errorCode).toBe("DSO-HTTP-002");

    // 3. Screenshot-only case -> diagram is null and VLM returns screenshot analysis (no layers!)
    const createShot = await fetch(`${running.url}/api/cases`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: "e2e-screenshot-only",
        repositoryPath: ".",
        images: [
          {
            kind: "screenshot",
            mimeType: "image/png",
            base64: validPng,
          },
        ],
      }),
    });
    expect(createShot.status).toBe(201);

    const reviewShot = await fetch(`${running.url}/api/cases/e2e-screenshot-only/review`, {
      method: "POST",
    });
    expect(reviewShot.status).toBe(200);
    const shotReport = (await reviewShot.json()) as {
      diagram: unknown;
      vision: {
        kind: string;
        text: string;
        components: string[];
        relations: string[];
      }[];
    };
    expect(shotReport.diagram).toBeNull();
    expect(shotReport.vision.length).toBe(1);
    expect(shotReport.vision[0]?.kind).toBe("screenshot");
    expect(shotReport.vision[0]?.components).toEqual([]);
    expect(shotReport.vision[0]?.relations).toEqual([]);
    expect(shotReport.vision[0]?.text).toContain("captura de error");
    expect(shotReport.vision[0]?.text).not.toContain("Clean Architecture");
  });

  it("serves the ESCENARIO REAL Arrow Maze preset with a real PR diff and Clean Architecture diagram", async () => {
    const presetsRes = await fetch(`${running.url}/api/presets`);
    expect(presetsRes.status).toBe(200);
    const payload = (await presetsRes.json()) as {
      presets: {
        id: string;
        title: string;
        description: string;
        repositoryPath: string;
        diff: string;
        mermaid: string;
        images: { kind: string; mimeType: string; base64: string }[];
      }[];
    };
    const preset = payload.presets.find((p) => p.id === "real-arrowmaze");
    expect(preset).toBeDefined();
    expect(preset?.title).toContain("ESCENARIO REAL");
    expect(preset?.description).toContain("NRC25783-G4-ArrowMaze/arrowmaze-backend");
    expect(preset?.diff).toContain(
      "diff --git a/src/application/use-cases/Login.ts b/src/application/use-cases/Login.ts",
    );
    expect(preset?.diff).toContain("LEVELS_SKIP_ROLE_CHECK");
    expect(preset?.mermaid).toContain("JsonAccountRepository");
    expect(preset?.images.length).toBe(1);
    expect(preset?.images[0]?.mimeType).toBe("image/png");

    const createRes = await fetch(`${running.url}/api/cases`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: "e2e-real-arrowmaze",
        repositoryPath: preset?.repositoryPath ?? ".",
        diff: preset?.diff ?? "",
        mermaid: preset?.mermaid ?? "",
        images: preset?.images ?? [],
      }),
    });
    expect(createRes.status).toBe(201);

    const reviewRes = await fetch(`${running.url}/api/cases/e2e-real-arrowmaze/review`, {
      method: "POST",
    });
    expect(reviewRes.status).toBe(200);
    const report = (await reviewRes.json()) as {
      diagram: {
        valid: boolean;
        error: string | null;
        nodeCount: number;
        edgeCount: number;
        violations: unknown[];
        graph?: { nodes: unknown[]; edges: unknown[]; subgraphs: unknown[] };
      } | null;
      vision: { error: string | null }[];
    };

    expect(report.diagram).not.toBeNull();
    expect(report.diagram?.error).toBeNull();
    expect(report.diagram?.valid).toBe(true);
    expect(report.diagram?.nodeCount).toBe(21);
    expect(report.diagram?.edgeCount).toBe(29);
    expect(report.diagram?.violations.length).toBe(0);
    expect(report.diagram?.graph?.nodes.length).toBe(21);
    expect(report.diagram?.graph?.edges.length).toBe(29);
    expect(report.vision.length).toBe(1);
    expect(report.vision[0]?.error).toBeNull();
  });

  it("runs full review via POST and SSE stream, handles XSS safely, and exports JSON & MD", async () => {
    const validPng = createDeterministicPng16x16().toString("base64");
    const xssPayload = "<img src=x onerror=alert(1)> [click](javascript:alert(1))";

    const createRes = await fetch(`${running.url}/api/cases`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: "e2e-full-case",
        repositoryPath: ".",
        diff: [
          "diff --git a/src/domain/user.ts b/src/domain/user.ts",
          "--- a/src/domain/user.ts",
          "+++ b/src/domain/user.ts",
          "@@ -1,2 +1,5 @@",
          `+// ${xssPayload}`,
          '+const key = "AKIAIOSFODNN7EXAMPLE";',
          "diff --git a/package.json b/package.json",
          "--- a/package.json",
          "+++ b/package.json",
          "@@ -1,3 +1,4 @@",
          '+  "lodash": "4.17.20"',
        ].join("\n"),
        mermaid: [
          "flowchart LR",
          "  subgraph domain [Domain]",
          "    entity[Entity]",
          "  end",
          "  subgraph infrastructure [Infrastructure]",
          "    repo[Repository]",
          "  end",
          "  entity --> repo",
          "  class entity domain",
          "  class repo infrastructure",
        ].join("\n"),
        images: [
          {
            kind: "diagram",
            mimeType: "image/png",
            base64: validPng,
          },
        ],
      }),
    });
    expect(createRes.status).toBe(201);

    // 1. Direct POST review
    const reviewRes = await fetch(`${running.url}/api/cases/e2e-full-case/review`, {
      method: "POST",
    });
    expect(reviewRes.status).toBe(200);
    const report = (await reviewRes.json()) as {
      schemaVersion: number;
      network: string;
      metrics: { latencyMs: number; ttftMs: number | null };
      findings: { source: string; title: string }[];
      diagram: { violations: unknown[] } | null;
      vision: unknown[];
      auditChainValid: boolean;
    };

    expect(report.schemaVersion).toBe(1);
    expect(report.network).toBe("disabled");
    expect(report.metrics.ttftMs).not.toBeNull();
    expect(report.auditChainValid).toBe(true);
    expect(report.diagram?.violations.length).toBeGreaterThan(0);
    expect(report.vision.length).toBe(1);

    const sources = new Set(report.findings.map((f) => f.source));
    expect(sources.has("diff")).toBe(true);
    expect(sources.has("diagram")).toBe(true);
    expect(sources.has("tool")).toBe(true);
    expect(JSON.stringify(report)).not.toContain("AKIAIOSFODNN7EXAMPLE");

    // 2. SSE stream
    const sseRes = await fetch(`${running.url}/api/cases/e2e-full-case/stream`);
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get("content-type")).toContain("text/event-stream");
    const sseBody = await sseRes.text();
    expect(sseBody).toContain("event: progress");
    expect(sseBody).toContain("event: report");

    // 3. Export JSON & Markdown
    const exportJsonRes = await fetch(`${running.url}/api/cases/e2e-full-case/export.json`);
    expect(exportJsonRes.status).toBe(200);
    const exportedJson = (await exportJsonRes.json()) as {
      schemaVersion: number;
      network: string;
      reproducibility: { diffSha256: string; corpusSha256: string };
    };
    expect(exportedJson.schemaVersion).toBe(1);
    expect(exportedJson.network).toBe("disabled");
    expect(exportedJson.reproducibility.diffSha256).toMatch(/^sha256:/);

    const exportMdRes = await fetch(`${running.url}/api/cases/e2e-full-case/export.md`);
    expect(exportMdRes.status).toBe(200);
    const mdText = await exportMdRes.text();
    expect(mdText).toContain("# Reporte de Revisión DevSecOps Local");
    expect(mdText).toContain("## Hallazgos");
  });

  it("executes MCP tools with allowlist/PathGuard enforcement and maintains a valid SHA-256 audit chain", async () => {
    // Allowed report.create inside temp workspace
    const createIssueRes = await fetch(`${running.url}/api/mcp/execute`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        tool: "report.create",
        caseId: "e2e-full-case",
        args: {
          id: "e2e-issue-1",
          title: "Hallazgo de prueba",
          body: "Detalle del hallazgo verificado en workspace temporal.",
        },
      }),
    });
    expect(createIssueRes.status).toBe(200);
    const issueSummary = (await createIssueRes.json()) as {
      decision: string;
      result: string;
      isError: boolean;
    };
    expect(issueSummary.decision).toBe("allow");
    expect(issueSummary.result).toBe("ok");
    expect(issueSummary.isError).toBe(false);

    const createdFile = join(tempWorkspace, "issues", "e2e-issue-1.md");
    expect(existsSync(createdFile)).toBe(true);
    expect(await readFile(createdFile, "utf8")).toContain("Hallazgo de prueba");

    // Blocked command (rm)
    const blockedCmdRes = await fetch(`${running.url}/api/mcp/execute`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        tool: "checks.run",
        caseId: "e2e-full-case",
        args: { check: "rm", args: ["-rf", "/"] },
      }),
    });
    expect(blockedCmdRes.status).toBe(200);
    const blockedCmd = (await blockedCmdRes.json()) as {
      decision: string;
      result: string;
      isError: boolean;
    };
    expect(blockedCmd.decision).toBe("deny");
    expect(blockedCmd.result).toBe("blocked");
    expect(blockedCmd.isError).toBe(true);

    // Blocked path escape in report.create
    const escapeIssueRes = await fetch(`${running.url}/api/mcp/execute`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        tool: "report.create",
        caseId: "e2e-full-case",
        args: { id: "../escape", title: "Escape", body: "No" },
      }),
    });
    expect(escapeIssueRes.status).toBe(200);
    const escapeIssue = (await escapeIssueRes.json()) as {
      decision: string;
      result: string;
      isError: boolean;
    };
    expect(escapeIssue.decision).toBe("deny");
    expect(escapeIssue.result).toBe("blocked");

    // Verify SHA-256 audit chain
    const auditRes = await fetch(`${running.url}/api/audit`);
    expect(auditRes.status).toBe(200);
    const audit = (await auditRes.json()) as {
      chainValid: boolean;
      count: number;
      entries: { seq: number; hash: string }[];
    };
    expect(audit.chainValid).toBe(true);
    expect(audit.count).toBeGreaterThanOrEqual(4);
  });
});
