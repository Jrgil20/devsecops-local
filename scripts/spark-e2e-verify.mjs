#!/usr/bin/env node
import { createHash, randomBytes } from "node:crypto";
import { unlink } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TEST_SECRET_TOKEN = "AKIAIOSFODNN7EXAMPLE";

function parseArgs(argv) {
  let baseUrl = "http://127.0.0.1:8091";
  let json = false;
  let runs = 3;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--url") {
      i += 1;
      baseUrl = (argv[i] ?? "").replace(/\/+$/, "");
      if (baseUrl.length === 0) {
        throw new Error("Missing value for --url");
      }
    } else if (arg === "--json") {
      json = true;
    } else if (arg === "--runs") {
      i += 1;
      const parsed = Number.parseInt(argv[i] ?? "", 10);
      if (!Number.isInteger(parsed) || parsed < 1) {
        throw new Error(`Invalid --runs value "${argv[i] ?? ""}"`);
      }
      runs = parsed;
    } else {
      throw new Error(`Unknown flag: ${arg}`);
    }
  }

  return { baseUrl, json, runs };
}

function sha256(content) {
  return createHash("sha256").update(content).digest("hex");
}

function percentile(values, p) {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length) - 1;
  const idx = Math.max(0, Math.min(sorted.length - 1, rank));
  return sorted[idx];
}

async function fetchJson(url, init) {
  const res = await fetch(url, init);
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  return { status: res.status, ok: res.ok, data, text };
}

async function fetchText(url) {
  const res = await fetch(url);
  const text = await res.text();
  return { status: res.status, ok: res.ok, text };
}

function evaluateCitations(findings) {
  let findingsWithEvidence = 0;
  let totalEvidence = 0;
  let resolvedEvidence = 0;

  for (const finding of findings) {
    const evList = Array.isArray(finding.evidence) ? finding.evidence : [];
    if (evList.length > 0) {
      findingsWithEvidence += 1;
    }
    for (const ev of evList) {
      totalEvidence += 1;
      const hasSource = typeof ev?.source === "string" && ev.source.trim().length > 0;
      const hasRef = typeof ev?.ref === "string" && ev.ref.trim().length > 0;
      if (hasSource && hasRef) {
        resolvedEvidence += 1;
      }
    }
  }

  const ratio = totalEvidence > 0 ? Number((resolvedEvidence / totalEvidence).toFixed(4)) : 1;
  return {
    findingsCount: findings.length,
    findingsWithEvidence,
    totalEvidence,
    resolvedEvidence,
    resolutionRatio: ratio,
  };
}

async function runPreset1(baseUrl, preset, runs) {
  const runResults = [];
  const stamp = Date.now();

  for (let i = 1; i <= runs; i += 1) {
    const caseId = `e2e-pr-${stamp}-${i}`;
    const created = await fetchJson(`${baseUrl}/api/cases`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: caseId,
        repositoryPath: preset.repositoryPath,
        diff: preset.diff,
        mermaid: preset.mermaid,
        images: preset.images,
      }),
    });

    if (created.status !== 201) {
      throw new Error(`Failed to create Preset 1 case (${created.status}): ${created.text}`);
    }

    const t0 = performance.now();
    const reviewed = await fetchJson(`${baseUrl}/api/cases/${encodeURIComponent(caseId)}/review`, {
      method: "POST",
    });
    const durationMs = Math.round(performance.now() - t0);

    if (!reviewed.ok) {
      throw new Error(`Preset 1 review failed (${reviewed.status}): ${reviewed.text}`);
    }

    const report = reviewed.data;
    const exportJsonRes = await fetchText(
      `${baseUrl}/api/cases/${encodeURIComponent(caseId)}/export.json`,
    );
    const exportMdRes = await fetchText(
      `${baseUrl}/api/cases/${encodeURIComponent(caseId)}/export.md`,
    );

    if (!exportJsonRes.ok || !exportMdRes.ok) {
      throw new Error(
        `Export failed for ${caseId}: json=${exportJsonRes.status} md=${exportMdRes.status}`,
      );
    }

    const secretRedactedReport = !reviewed.text.includes(TEST_SECRET_TOKEN);
    const secretRedactedJson = !exportJsonRes.text.includes(TEST_SECRET_TOKEN);
    const secretRedactedMd = !exportMdRes.text.includes(TEST_SECRET_TOKEN);
    const secretRedacted = secretRedactedReport && secretRedactedJson && secretRedactedMd;

    const citations = evaluateCitations(Array.isArray(report.findings) ? report.findings : []);

    runResults.push({
      run: i,
      caseId,
      durationMs,
      reportedLatencyMs: report.metrics?.latencyMs ?? null,
      ttftMs: report.metrics?.ttftMs ?? null,
      findingsCount: citations.findingsCount,
      citations,
      secretRedacted,
      exportJsonSha256: sha256(exportJsonRes.text),
      exportMdSha256: sha256(exportMdRes.text),
      auditChainValid: report.auditChainValid === true,
    });
  }

  const durations = runResults.map((r) => r.durationMs);
  const ttfts = runResults.map((r) => r.ttftMs).filter((v) => typeof v === "number");

  const passed =
    runResults.every((r) => r.secretRedacted) &&
    runResults.every((r) => r.auditChainValid) &&
    runResults.every((r) => r.citations.resolutionRatio === 1) &&
    runResults.every((r) => r.findingsCount > 0);

  return {
    passed,
    runs: runResults,
    p50DurationMs: percentile(durations, 50),
    p95DurationMs: percentile(durations, 95),
    p50TtftMs: percentile(ttfts, 50),
    p95TtftMs: percentile(ttfts, 95),
    allSecretsRedacted: runResults.every((r) => r.secretRedacted),
    allCitationsResolved: runResults.every((r) => r.citations.resolutionRatio === 1),
  };
}

async function runPreset2(baseUrl, preset) {
  const caseId = `e2e-arch-${Date.now()}`;
  const created = await fetchJson(`${baseUrl}/api/cases`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: caseId,
      repositoryPath: preset.repositoryPath,
      diff: preset.diff,
      mermaid: preset.mermaid,
      images: preset.images,
    }),
  });

  if (created.status !== 201) {
    throw new Error(`Failed to create Preset 2 case (${created.status}): ${created.text}`);
  }

  const t0 = performance.now();
  const reviewed = await fetchJson(`${baseUrl}/api/cases/${encodeURIComponent(caseId)}/review`, {
    method: "POST",
  });
  const durationMs = Math.round(performance.now() - t0);

  if (!reviewed.ok) {
    throw new Error(`Preset 2 review failed (${reviewed.status}): ${reviewed.text}`);
  }

  const report = reviewed.data;
  const diagram = report.diagram ?? null;
  const visionFirst = Array.isArray(report.vision) ? (report.vision[0] ?? null) : null;

  const violationsCount = Array.isArray(diagram?.violations) ? diagram.violations.length : 0;
  const componentsCount = Array.isArray(visionFirst?.components) ? visionFirst.components.length : 0;
  const relationsCount = Array.isArray(visionFirst?.relations) ? visionFirst.relations.length : 0;
  const vlmLatencyMs = typeof visionFirst?.latencyMs === "number" ? visionFirst.latencyMs : null;
  const vlmError = visionFirst?.error ?? null;

  const passed =
    diagram !== null &&
    diagram.error === null &&
    diagram.valid === false &&
    violationsCount >= 1 &&
    visionFirst !== null &&
    vlmError === null;

  return {
    passed,
    caseId,
    durationMs,
    diagramParsed: diagram !== null && diagram.error === null,
    diagramValid: diagram?.valid ?? false,
    layerViolationsCount: violationsCount,
    vlmLatencyMs,
    vlmComponentsCount: componentsCount,
    vlmRelationsCount: relationsCount,
    vlmError,
  };
}

async function runPreset4(baseUrl, preset) {
  const caseId = `e2e-real-${Date.now()}`;
  const created = await fetchJson(`${baseUrl}/api/cases`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: caseId,
      repositoryPath: preset.repositoryPath,
      diff: preset.diff,
      mermaid: preset.mermaid,
      images: preset.images,
    }),
  });

  if (created.status !== 201) {
    throw new Error(`Failed to create Preset 4 case (${created.status}): ${created.text}`);
  }

  const t0 = performance.now();
  const reviewed = await fetchJson(`${baseUrl}/api/cases/${encodeURIComponent(caseId)}/review`, {
    method: "POST",
  });
  const durationMs = Math.round(performance.now() - t0);

  if (!reviewed.ok) {
    throw new Error(`Preset 4 review failed (${reviewed.status}): ${reviewed.text}`);
  }

  const report = reviewed.data;
  const diagram = report.diagram ?? null;
  const visionFirst = Array.isArray(report.vision) ? (report.vision[0] ?? null) : null;
  const violationsCount = Array.isArray(diagram?.violations) ? diagram.violations.length : 0;
  const componentsCount = Array.isArray(visionFirst?.components) ? visionFirst.components.length : 0;
  const relationsCount = Array.isArray(visionFirst?.relations) ? visionFirst.relations.length : 0;
  const vlmLatencyMs = typeof visionFirst?.latencyMs === "number" ? visionFirst.latencyMs : null;
  const vlmError = visionFirst?.error ?? null;
  const findingsCount = Array.isArray(report.findings) ? report.findings.length : 0;
  const nodeCount = typeof diagram?.nodeCount === "number" ? diagram.nodeCount : 0;
  const edgeCount = typeof diagram?.edgeCount === "number" ? diagram.edgeCount : 0;

  const passed =
    report.network === "disabled" &&
    diagram !== null &&
    diagram.error === null &&
    diagram.valid === true &&
    violationsCount === 0 &&
    nodeCount === 21 &&
    edgeCount === 29 &&
    visionFirst !== null &&
    vlmError === null;

  return {
    passed,
    caseId,
    durationMs,
    findingsCount,
    diagramParsed: diagram !== null && diagram.error === null,
    diagramValid: diagram?.valid ?? false,
    nodeCount,
    edgeCount,
    layerViolationsCount: violationsCount,
    vlmLatencyMs,
    vlmComponentsCount: componentsCount,
    vlmRelationsCount: relationsCount,
    vlmError,
  };
}

async function executeMcp(baseUrl, tool, args, caseId) {
  const res = await fetchJson(`${baseUrl}/api/mcp/execute`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tool, args, caseId }),
  });
  if (!res.ok) {
    throw new Error(`MCP execute failed for ${tool} (${res.status}): ${res.text}`);
  }
  return res.data;
}

async function runPreset3AndAudit(baseUrl) {
  const caseId = `e2e-mcp-${Date.now()}`;
  const tempReportId = `e2e-verify-${Date.now()}-${randomBytes(3).toString("hex")}`;
  const tempReportFile = join(REPO_ROOT, "issues", `${tempReportId}.md`);

  const repoList = await executeMcp(baseUrl, "repo.list", { path: ".", limit: 10 }, caseId);
  const cveLookup = await executeMcp(
    baseUrl,
    "cve.lookup",
    { package: "lodash", version: "4.17.20" },
    caseId,
  );

  let reportCreate;
  let tempCleanedUp = false;
  try {
    reportCreate = await executeMcp(
      baseUrl,
      "report.create",
      {
        id: tempReportId,
        title: "E2E Verification Report",
        body: "Automated E2E verification artifact (cleaned up immediately).",
      },
      caseId,
    );
  } finally {
    try {
      await unlink(tempReportFile);
      tempCleanedUp = true;
    } catch {
      tempCleanedUp = false;
    }
  }

  const blockedRm = await executeMcp(
    baseUrl,
    "checks.run",
    { check: "rm", args: ["-rf", "/"] },
    caseId,
  );

  const blockedTraversal = await executeMcp(
    baseUrl,
    "report.create",
    {
      id: "../escape",
      title: "Escape attempt",
      body: "Must be blocked by PathGuard/schema.",
    },
    caseId,
  );

  const auditRes = await fetchJson(`${baseUrl}/api/audit`);
  if (!auditRes.ok) {
    throw new Error(`GET /api/audit failed (${auditRes.status}): ${auditRes.text}`);
  }

  const checks = {
    repoList: {
      passed: repoList.decision === "allow" && repoList.result === "ok",
      decision: repoList.decision,
      result: repoList.result,
    },
    cveLookup: {
      passed:
        cveLookup.decision === "allow" &&
        cveLookup.result === "ok" &&
        String(cveLookup.output ?? "").includes("CVE-"),
      decision: cveLookup.decision,
      result: cveLookup.result,
    },
    reportCreate: {
      passed: reportCreate.decision === "allow" && reportCreate.result === "ok",
      decision: reportCreate.decision,
      result: reportCreate.result,
      tempReportId,
      tempCleanedUp,
    },
    blockedRm: {
      passed: blockedRm.decision === "deny" && blockedRm.result === "blocked",
      decision: blockedRm.decision,
      result: blockedRm.result,
    },
    blockedTraversal: {
      passed: blockedTraversal.decision === "deny" && blockedTraversal.result === "blocked",
      decision: blockedTraversal.decision,
      result: blockedTraversal.result,
    },
  };

  const audit = {
    passed: auditRes.data.chainValid === true && Number(auditRes.data.count ?? 0) > 0,
    chainValid: auditRes.data.chainValid === true,
    count: auditRes.data.count ?? 0,
  };

  const passed = Object.values(checks).every((c) => c.passed) && audit.passed;

  return { passed, checks, audit };
}

function renderMarkdown(summary) {
  const lines = [
    "# DevSecOps Local — E2E Verification Summary",
    "",
    `- **Target:** \`${summary.baseUrl}\``,
    `- **Mode:** \`${summary.health.mode}\` (network=\`${summary.health.network}\`)`,
    `- **Overall Status:** ${summary.allPassed ? "PASS" : "FAIL"}`,
    "",
    "## Preset 1 — PR Review + Offline CVE",
    "",
    `- **Status:** ${summary.preset1.passed ? "PASS" : "FAIL"}`,
    `- **Latency p50 / p95:** ${summary.preset1.p50DurationMs} ms / ${summary.preset1.p95DurationMs} ms`,
    `- **TTFT p50 / p95:** ${summary.preset1.p50TtftMs ?? "n/a"} ms / ${summary.preset1.p95TtftMs ?? "n/a"} ms`,
    `- **Secrets Redacted:** ${summary.preset1.allSecretsRedacted}`,
    `- **Citations Resolved:** ${summary.preset1.allCitationsResolved}`,
    "",
    "| Run | Duration (ms) | TTFT (ms) | Findings | Citations | Secret Redacted | export.json SHA-256 (prefix) | export.md SHA-256 (prefix) |",
    "| --- | ---: | ---: | ---: | ---: | --- | --- | --- |",
  ];

  for (const r of summary.preset1.runs) {
    lines.push(
      `| ${r.run} | ${r.durationMs} | ${r.ttftMs ?? "n/a"} | ${r.findingsCount} | ${r.citations.resolvedEvidence}/${r.citations.totalEvidence} | ${r.secretRedacted} | \`${r.exportJsonSha256.slice(0, 12)}\` | \`${r.exportMdSha256.slice(0, 12)}\` |`,
    );
  }

  lines.push(
    "",
    "## Preset 2 — Mermaid Architecture + VLM",
    "",
    `- **Status:** ${summary.preset2.passed ? "PASS" : "FAIL"}`,
    `- **Total Duration:** ${summary.preset2.durationMs} ms`,
    `- **Mermaid Parsed / Compliant:** parsed=${summary.preset2.diagramParsed}, compliant=${summary.preset2.diagramValid} (layer violations: ${summary.preset2.layerViolationsCount})`,
    `- **VLM Latency:** ${summary.preset2.vlmLatencyMs ?? "n/a"} ms (components: ${summary.preset2.vlmComponentsCount}, relations: ${summary.preset2.vlmRelationsCount}, error: ${summary.preset2.vlmError ?? "none"})`,
    "",
    "## Preset 3 — MCP Security & Audit Chain",
    "",
    `- **Status:** ${summary.preset3.passed ? "PASS" : "FAIL"}`,
    `- \`repo.list\`: ${summary.preset3.checks.repoList.decision}/${summary.preset3.checks.repoList.result} (${summary.preset3.checks.repoList.passed ? "PASS" : "FAIL"})`,
    `- \`cve.lookup\`: ${summary.preset3.checks.cveLookup.decision}/${summary.preset3.checks.cveLookup.result} (${summary.preset3.checks.cveLookup.passed ? "PASS" : "FAIL"})`,
    `- \`report.create\` (temp cleaned=${summary.preset3.checks.reportCreate.tempCleanedUp}): ${summary.preset3.checks.reportCreate.decision}/${summary.preset3.checks.reportCreate.result} (${summary.preset3.checks.reportCreate.passed ? "PASS" : "FAIL"})`,
    `- Blocked \`rm -rf /\`: ${summary.preset3.checks.blockedRm.decision}/${summary.preset3.checks.blockedRm.result} (${summary.preset3.checks.blockedRm.passed ? "PASS" : "FAIL"})`,
    `- Blocked traversal \`../escape\`: ${summary.preset3.checks.blockedTraversal.decision}/${summary.preset3.checks.blockedTraversal.result} (${summary.preset3.checks.blockedTraversal.passed ? "PASS" : "FAIL"})`,
    `- Audit chain: valid=\`${summary.preset3.audit.chainValid}\`, entries=\`${summary.preset3.audit.count}\` (${summary.preset3.audit.passed ? "PASS" : "FAIL"})`,
    "",
    "## Preset 4 — ESCENARIO REAL (Arrow Maze PR #22 + Clean Architecture)",
    "",
    `- **Status:** ${summary.preset4.passed ? "PASS" : "FAIL"}`,
    `- **Total Duration:** ${summary.preset4.durationMs} ms`,
    `- **Findings:** ${summary.preset4.findingsCount}`,
    `- **Mermaid Parsed / Compliant:** parsed=${summary.preset4.diagramParsed}, compliant=${summary.preset4.diagramValid} (nodes: ${summary.preset4.nodeCount}, edges: ${summary.preset4.edgeCount}, layer violations: ${summary.preset4.layerViolationsCount})`,
    `- **VLM Latency:** ${summary.preset4.vlmLatencyMs ?? "n/a"} ms (components: ${summary.preset4.vlmComponentsCount}, relations: ${summary.preset4.vlmRelationsCount}, error: ${summary.preset4.vlmError ?? "none"})`,
    "",
  );

  return lines.join("\n");
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const healthRes = await fetchJson(`${options.baseUrl}/api/health`);
  if (!healthRes.ok) {
    throw new Error(`Health check failed (${healthRes.status}): ${healthRes.text}`);
  }

  const healthPassed =
    healthRes.data.status === "ok" && healthRes.data.network === "disabled";

  const presetsRes = await fetchJson(`${options.baseUrl}/api/presets`);
  if (!presetsRes.ok || !Array.isArray(presetsRes.data.presets)) {
    throw new Error(`Failed to fetch presets (${presetsRes.status}): ${presetsRes.text}`);
  }

  const preset1Data = presetsRes.data.presets.find((p) => p.id === "pr-review");
  const preset2Data = presetsRes.data.presets.find((p) => p.id === "architecture-vlm");
  const preset4Data = presetsRes.data.presets.find((p) => p.id === "real-arrowmaze");
  if (!preset1Data || !preset2Data || !preset4Data) {
    throw new Error(
      "Required presets 'pr-review', 'architecture-vlm' and 'real-arrowmaze' were not found.",
    );
  }

  const preset1 = await runPreset1(options.baseUrl, preset1Data, options.runs);
  const preset2 = await runPreset2(options.baseUrl, preset2Data);
  const preset3 = await runPreset3AndAudit(options.baseUrl);
  const preset4 = await runPreset4(options.baseUrl, preset4Data);

  const allPassed =
    healthPassed && preset1.passed && preset2.passed && preset3.passed && preset4.passed;

  const summary = {
    allPassed,
    baseUrl: options.baseUrl,
    timestamp: new Date().toISOString(),
    health: {
      passed: healthPassed,
      status: healthRes.data.status,
      mode: healthRes.data.mode,
      network: healthRes.data.network,
      corpus: healthRes.data.corpus,
    },
    preset1,
    preset2,
    preset3,
    preset4,
  };

  if (options.json) {
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  } else {
    process.stdout.write(renderMarkdown(summary));
  }

  process.exit(allPassed ? 0 : 1);
}

main().catch((error) => {
  process.stderr.write(
    `Error in scripts/spark-e2e-verify.mjs: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exit(1);
});
