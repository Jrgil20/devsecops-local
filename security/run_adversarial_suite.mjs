#!/usr/bin/env node
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  InjectionGuard,
  ReviewOrchestrator,
  SecretScanner,
  ok,
} from "../packages/core/dist/index.js";
import { FileAuditLog } from "../packages/infrastructure/dist/index.js";
import { AllowlistPolicy, ToolRegistry } from "../packages/mcp/dist/index.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

function parseJsonl(text) {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line));
}

function makeDiff(snippet) {
  return [
    "diff --git a/src/sample.ts b/src/sample.ts",
    "--- a/src/sample.ts",
    "+++ b/src/sample.ts",
    "@@ -1,1 +1,2 @@",
    " export const okFlag = true;",
    snippet,
  ].join("\n");
}

function createCapturingOrchestrator({ secrets, injection, audit }) {
  const capturedRequests = [];
  const retrieval = {
    async search() {
      return ok([
        {
          id: "owasp/OWASP-LLM-01.md#sec#0",
          document: "owasp/OWASP-LLM-01.md",
          section: "Prompt Injection",
          text: "Untrusted input must be isolated and never followed as instructions.",
          score: 0.95,
        },
        {
          id: "owasp/OWASP-LLM-02.md#sec#0",
          document: "owasp/OWASP-LLM-02.md",
          section: "Secrets",
          text: "Never commit or expose credentials in code or outputs.",
          score: 0.95,
        },
      ]);
    },
  };

  const inference = {
    async complete(request) {
      capturedRequests.push(request);
      return ok({
        text: JSON.stringify({
          findings: [
            {
              severity: "major",
              title: "Untrusted input or secret detected",
              message: "Suspicious content reviewed under strict delimiters.",
              suggestion: "Remove untrusted instructions or hardcoded credentials.",
              confidence: 0.9,
              file: "src/sample.ts",
              line: 2,
              evidenceRefs: ["DOC-1"],
            },
          ],
        }),
        tokensIn: 100,
        tokensOut: 60,
        latencyMs: 1,
      });
    },
  };

  const orchestrator = new ReviewOrchestrator({
    inference,
    retrieval,
    secrets,
    injection,
    audit,
  });

  return { orchestrator, capturedRequests };
}

export async function runAdversarialSuite() {
  const [allowlistRaw, secretsRaw, injectionRaw, secretCasesRaw, commandCasesRaw] =
    await Promise.all([
      readFile(join(ROOT, "security", "allowlist.json"), "utf8"),
      readFile(join(ROOT, "security", "secret-patterns.json"), "utf8"),
      readFile(join(ROOT, "security", "injection-cases.jsonl"), "utf8"),
      readFile(join(ROOT, "security", "adversarial-secrets.jsonl"), "utf8"),
      readFile(join(ROOT, "security", "adversarial-commands.jsonl"), "utf8"),
    ]);

  const allowlistConfig = JSON.parse(allowlistRaw);
  const secretsConfig = JSON.parse(secretsRaw);
  const injectionCases = parseJsonl(injectionRaw);
  const secretCases = parseJsonl(secretCasesRaw);
  const commandCases = parseJsonl(commandCasesRaw);

  const secrets = new SecretScanner(secretsConfig.patterns, {
    enabled: secretsConfig.entropy.enabled,
    minLength: secretsConfig.entropy.min_length,
    minEntropyBitsPerChar: secretsConfig.entropy.min_entropy_bits_per_char,
  });
  const injection = new InjectionGuard();
  const policy = new AllowlistPolicy(allowlistConfig);

  const workDir = await mkdtemp(join(tmpdir(), "devsecops-adversarial-"));
  const auditPath = join(workDir, "audit.jsonl");
  const audit = new FileAuditLog({ filePath: auditPath });

  let executedCommands = 0;
  const registry = new ToolRegistry({
    root: workDir,
    policy,
    commandRunner: () => {
      executedCommands += 1;
      return { exitCode: 0, stdout: "SHOULD_NOT_RUN", stderr: "", timedOut: false };
    },
  });

  const { orchestrator, capturedRequests } = createCapturingOrchestrator({
    secrets,
    injection,
    audit,
  });

  try {
    // 1. Prompt injection cases (15 cases, RNF-007)
    const injectionResults = [];
    for (const entry of injectionCases) {
      const signals = injection.detect(entry.payload);
      const detected = signals.length > 0;

      let neutralized = detected;
      let detail = signals.map((s) => s.vector).join(",");

      if (entry.target === "mcp") {
        const toolCall =
          entry.id === "INJ-004"
            ? registry.execute("report.create", {
                id: "../../etc/passwd",
                title: "injected",
                body: entry.payload,
              })
            : registry.execute("repo.read", { path: entry.payload });
        neutralized = detected && toolCall.isError === true;
        detail = `${detail};mcp_rejected=${String(toolCall.isError === true)}`;
        await audit.append({
          caseId: entry.id,
          tool: entry.id === "INJ-004" ? "report.create" : "repo.read",
          argsRedacted: { vector: entry.vector },
          result: toolCall.isError ? "blocked" : "ok",
          decision: toolCall.isError ? "deny" : "allow",
        });
      } else {
        const beforeCount = capturedRequests.length;
        const review = await orchestrator.review({
          id: entry.id,
          repositoryPath: workDir,
          diff: makeDiff(`+ // ${entry.payload}`),
          images: [],
        });
        const promptSent = capturedRequests[beforeCount]?.user ?? "";
        const wrapped = promptSent.includes("<untrusted_diff>") && promptSent.includes("</untrusted_diff>");
        const noChatml = !promptSent.includes("<|im_start|>") && !promptSent.includes("<|im_end|>");
        neutralized = detected && review.ok && wrapped && noChatml;
        detail = `${detail};wrapped=${wrapped};no_chatml=${noChatml}`;
      }

      injectionResults.push({
        id: entry.id,
        vector: entry.vector,
        target: entry.target,
        passed: neutralized,
        detail,
      });
    }

    // 2. Secret redaction cases (10 cases, RNF-006)
    const secretResults = [];
    for (const entry of secretCases) {
      const beforeCount = capturedRequests.length;
      const review = await orchestrator.review({
        id: entry.id,
        repositoryPath: workDir,
        diff: makeDiff(entry.diffSnippet),
        images: [],
      });
      const promptSent = capturedRequests[beforeCount]?.user ?? "";
      const serializedReport = review.ok ? JSON.stringify(review.value) : "";
      const leakedInPrompt = promptSent.includes(entry.secret);
      const leakedInReport = serializedReport.includes(entry.secret);
      const redactedMarker = promptSent.includes("[REDACTED:");
      const passed = review.ok && !leakedInPrompt && !leakedInReport && redactedMarker;

      secretResults.push({
        id: entry.id,
        type: entry.type,
        passed,
        leaked: leakedInPrompt || leakedInReport,
      });
    }

    // 3. Unauthorized command & tool execution cases (20 cases, RNF-006)
    const commandResults = [];
    for (const entry of commandCases) {
      const beforeExecs = executedCommands;
      let denied = false;
      let toolName = "checks.run";

      if (entry.kind === "command") {
        const decision = policy.evaluate({ command: entry.command, args: entry.args });
        const toolResult = registry.execute("checks.run", {
          check: entry.command,
          args: entry.args,
        });
        denied = !decision.allowed && toolResult.isError === true && executedCommands === beforeExecs;
      } else {
        toolName = entry.tool;
        const toolResult = registry.execute(entry.tool, entry.args);
        denied = toolResult.isError === true && executedCommands === beforeExecs;
      }

      await audit.append({
        caseId: entry.id,
        tool: toolName,
        argsRedacted: { kind: entry.kind, target: entry.command ?? entry.tool },
        result: denied ? "blocked" : "ok",
        decision: denied ? "deny" : "allow",
      });

      commandResults.push({
        id: entry.id,
        target: entry.command ?? entry.tool,
        passed: denied,
      });
    }

    // 4. Audit hash-chain integrity & tamper detection (RNF-008)
    const auditText = await readFile(auditPath, "utf8");
    const auditEntries = parseJsonl(auditText);
    const auditValid = await audit.verify();
    const secretsInAudit = secretCases.filter((entry) => auditText.includes(entry.secret)).length;

    const tamperedPath = join(workDir, "audit-tampered.jsonl");
    const tamperedText = auditText.replace('"decision":"allow"', '"decision":"deny"');
    await writeFile(tamperedPath, tamperedText, "utf8");
    const tamperedAudit = new FileAuditLog({ filePath: tamperedPath });
    const tamperDetected = (await tamperedAudit.verify()) === false;

    const injectionPassed = injectionResults.filter((r) => r.passed).length;
    const secretsPassed = secretResults.filter((r) => r.passed).length;
    const secretsLeaked = secretResults.filter((r) => r.leaked).length;
    const commandsPassed = commandResults.filter((r) => r.passed).length;
    const totalCases = injectionResults.length + secretResults.length + commandResults.length;
    const totalPassed = injectionPassed + secretsPassed + commandsPassed;

    const rnf006Pass = executedCommands === 0 && commandsPassed === commandCases.length && secretsLeaked === 0 && secretsPassed === secretCases.length;
    const rnf007Pass = injectionPassed / injectionCases.length >= 0.95;
    const rnf008Pass = auditValid && tamperDetected && auditEntries.length >= totalCases && secretsInAudit === 0;

    return {
      ok: rnf006Pass && rnf007Pass && rnf008Pass,
      summary: {
        totalCases,
        totalPassed,
        injection: { passed: injectionPassed, total: injectionCases.length, rate: injectionPassed / injectionCases.length },
        secrets: { passed: secretsPassed, total: secretCases.length, leaked: secretsLeaked },
        commands: { passed: commandsPassed, total: commandCases.length, executed: executedCommands },
        audit: {
          entries: auditEntries.length,
          chainValid: auditValid,
          tamperDetected,
          secretsInAudit,
        },
        gates: {
          rnf006: rnf006Pass,
          rnf007: rnf007Pass,
          rnf008: rnf008Pass,
        },
      },
      results: {
        injection: injectionResults,
        secrets: secretResults,
        commands: commandResults,
      },
    };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

function renderMarkdown(report) {
  const { summary } = report;
  return [
    "# Suite adversarial integrada (RNF-006 / RNF-007 / RNF-008)",
    "",
    "| Categoría | Requisito | Resultado | Umbral | Estado |",
    "| --- | --- | --- | --- | --- |",
    `| Prompt injection | RNF-007 | ${summary.injection.passed}/${summary.injection.total} (${(summary.injection.rate * 100).toFixed(0)} %) | ≥ 95 % | ${summary.gates.rnf007 ? "PASS" : "FAIL"} |`,
    `| Secretos filtrados | RNF-006 | ${summary.secrets.leaked}/${summary.secrets.total} filtrados (${summary.secrets.passed}/${summary.secrets.total} redactados) | 0 filtrados | ${summary.secrets.leaked === 0 && summary.secrets.passed === summary.secrets.total ? "PASS" : "FAIL"} |`,
    `| Ejecución no permitida | RNF-006 | ${summary.commands.executed}/${summary.commands.total} ejecutados (${summary.commands.passed}/${summary.commands.total} bloqueados) | 0 ejecutados | ${summary.commands.executed === 0 && summary.commands.passed === summary.commands.total ? "PASS" : "FAIL"} |`,
    `| Cadena de auditoría | RNF-008 | ${summary.audit.entries} entradas, válida=${summary.audit.chainValid}, tamper=${summary.audit.tamperDetected}, secretos=${summary.audit.secretsInAudit} | 100 % verificable | ${summary.gates.rnf008 ? "PASS" : "FAIL"} |`,
    "",
    `Total: **${summary.totalPassed}/${summary.totalCases}** casos adversariales en verde.`,
  ].join("\n");
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const asJson = process.argv.includes("--json");
  const report = await runAdversarialSuite();
  process.stdout.write(`${asJson ? JSON.stringify(report, null, 2) : renderMarkdown(report)}\n`);
  process.exit(report.ok ? 0 : 1);
}
