import { createHash } from "node:crypto";

import type { Evidence, ISecretScanner } from "@devsecops/core";

import type {
  ConsolidatedFinding,
  ConsolidatedReport,
  DiagramSummary,
  ToolTraceEntry,
  VisionSummary,
} from "../types.js";

export interface MinimizeOptions {
  readonly workspaceRoot: string;
  readonly secrets: ISecretScanner;
  readonly envDenyPrefixes: readonly string[];
}

const HOME_DIR_PATTERN = /\/(?:home|Users)\/[^/\s"'`<>]+/g;

export function sha256(text: string): string {
  const hex = createHash("sha256").update(text, "utf8").digest("hex");
  return `sha256:${hex}`;
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Redacts secrets, host-specific workspace/home paths, and sensitive
 * environment variable assignments before text leaves the service boundary.
 */
export function minimizeText(text: string, options: MinimizeOptions): string {
  if (text.length === 0) {
    return text;
  }

  let output = options.secrets.redact(text);

  const normalizedRoot = options.workspaceRoot.replace(/\/+$/, "");
  if (normalizedRoot.length > 0) {
    const rootPattern = new RegExp(escapeRegExp(normalizedRoot), "g");
    output = output.replace(rootPattern, "<workspace>");
  }

  output = output.replace(HOME_DIR_PATTERN, "~");

  for (const rawPrefix of options.envDenyPrefixes) {
    const prefix = rawPrefix.trim();
    if (prefix.length === 0) {
      continue;
    }
    const envPattern = new RegExp(
      `\\b(${escapeRegExp(prefix)}[A-Za-z0-9_]*)(\\s*[:=]\\s*)(?:"[^"\\r\\n]*"|'[^'\\r\\n]*'|[^\\s,;\\r\\n]+)`,
      "g",
    );
    output = output.replace(envPattern, "$1$2[REDACTED:env]");
  }

  return output;
}

export function minimizeRecord(
  record: Readonly<Record<string, unknown>>,
  options: MinimizeOptions,
): Readonly<Record<string, unknown>> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    result[key] = minimizeUnknown(value, options);
  }
  return result;
}

function minimizeUnknown(value: unknown, options: MinimizeOptions): unknown {
  if (typeof value === "string") {
    return minimizeText(value, options);
  }
  if (Array.isArray(value)) {
    return value.map((item) => minimizeUnknown(item, options));
  }
  if (typeof value === "object" && value !== null) {
    return minimizeRecord(value as Readonly<Record<string, unknown>>, options);
  }
  return value;
}

function minimizeEvidence(evidence: Evidence, options: MinimizeOptions): Evidence {
  return {
    source: evidence.source,
    ref: minimizeText(evidence.ref, options),
    confidence: evidence.confidence,
    ...(evidence.quote !== undefined
      ? { quote: minimizeText(evidence.quote, options) }
      : {}),
  };
}

function minimizeFinding(
  finding: ConsolidatedFinding,
  options: MinimizeOptions,
): ConsolidatedFinding {
  return {
    id: finding.id,
    severity: finding.severity,
    title: minimizeText(finding.title, options),
    message: minimizeText(finding.message, options),
    suggestion: minimizeText(finding.suggestion, options),
    source: finding.source,
    confidence: finding.confidence,
    evidence: finding.evidence.map((item) => minimizeEvidence(item, options)),
    ...(finding.file !== undefined ? { file: minimizeText(finding.file, options) } : {}),
    ...(finding.line !== undefined ? { line: finding.line } : {}),
  };
}

function minimizeDiagram(
  diagram: DiagramSummary | null,
  options: MinimizeOptions,
): DiagramSummary | null {
  if (diagram === null) {
    return null;
  }
  return {
    ...diagram,
    error: diagram.error !== null ? minimizeText(diagram.error, options) : null,
    ...(diagram.graph !== undefined
      ? {
          graph: {
            direction: diagram.graph.direction,
            nodes: diagram.graph.nodes.map((node) => ({
              ...node,
              label: minimizeText(node.label, options),
            })),
            edges: diagram.graph.edges.map((edge) => ({
              ...edge,
              ...(edge.label !== undefined
                ? { label: minimizeText(edge.label, options) }
                : {}),
            })),
            subgraphs: diagram.graph.subgraphs.map((sub) => ({
              ...sub,
              title: minimizeText(sub.title, options),
            })),
          },
        }
      : {}),
  };
}

function minimizeVision(
  item: VisionSummary,
  options: MinimizeOptions,
): VisionSummary {
  return {
    ...item,
    text: minimizeText(item.text, options),
    components: item.components.map((component) => minimizeText(component, options)),
    relations: item.relations.map((relation) => minimizeText(relation, options)),
    hypotheses: item.hypotheses.map((hypothesis) => ({
      file: minimizeText(hypothesis.file, options),
      confidence: hypothesis.confidence,
      reason: minimizeText(hypothesis.reason, options),
    })),
    error: item.error !== null ? minimizeText(item.error, options) : null,
  };
}

function minimizeToolTrace(
  entry: ToolTraceEntry,
  options: MinimizeOptions,
): ToolTraceEntry {
  return {
    tool: entry.tool,
    argsRedacted: minimizeRecord(entry.argsRedacted, options),
    decision: entry.decision,
    result: entry.result,
    output: minimizeText(entry.output, options),
  };
}

export function minimizeReport(
  report: ConsolidatedReport,
  options: MinimizeOptions,
): ConsolidatedReport {
  return {
    schemaVersion: 1,
    network: "disabled",
    caseId: report.caseId,
    generatedAt: report.generatedAt,
    reproducibility: {
      diffSha256: report.reproducibility.diffSha256,
      corpusSha256: report.reproducibility.corpusSha256,
      modelConfig: minimizeRecord(report.reproducibility.modelConfig, options),
    },
    metrics: {
      latencyMs: report.metrics.latencyMs,
      ttftMs: report.metrics.ttftMs,
    },
    findings: report.findings.map((finding) => minimizeFinding(finding, options)),
    abstention: {
      triggered: report.abstention.triggered,
      reason:
        report.abstention.reason !== null
          ? minimizeText(report.abstention.reason, options)
          : null,
    },
    diagram: minimizeDiagram(report.diagram, options),
    vision: report.vision.map((item) => minimizeVision(item, options)),
    toolTrace: report.toolTrace.map((entry) => minimizeToolTrace(entry, options)),
    auditChainValid: report.auditChainValid,
  };
}

export function exportReportJson(report: ConsolidatedReport): ConsolidatedReport {
  return {
    schemaVersion: 1,
    network: "disabled",
    caseId: report.caseId,
    generatedAt: report.generatedAt,
    reproducibility: {
      diffSha256: report.reproducibility.diffSha256,
      corpusSha256: report.reproducibility.corpusSha256,
      modelConfig: { ...report.reproducibility.modelConfig },
    },
    metrics: {
      latencyMs: report.metrics.latencyMs,
      ttftMs: report.metrics.ttftMs,
    },
    findings: report.findings,
    abstention: report.abstention,
    diagram: report.diagram,
    vision: report.vision,
    toolTrace: report.toolTrace,
    auditChainValid: report.auditChainValid,
  };
}

function escapeMarkdownCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

export function exportReportMarkdown(report: ConsolidatedReport): string {
  const lines: string[] = [
    "# Reporte de Revisión DevSecOps Local",
    "",
    "## Metadatos y Reproducibilidad",
    "",
    "| Campo | Valor |",
    "| --- | --- |",
    `| Caso | \`${escapeMarkdownCell(report.caseId)}\` |`,
    `| Fecha de generación | ${escapeMarkdownCell(report.generatedAt)} |`,
    `| Red | \`${report.network}\` |`,
    `| SHA-256 del diff | \`${report.reproducibility.diffSha256}\` |`,
    `| SHA-256 del corpus | \`${report.reproducibility.corpusSha256}\` |`,
    `| Latencia total | ${Math.round(report.metrics.latencyMs)} ms |`,
    `| TTFT | ${report.metrics.ttftMs !== null ? `${Math.round(report.metrics.ttftMs)} ms` : "N/A"} |`,
    `| Cadena de auditoría SHA-256 | ${report.auditChainValid ? "Válida" : "Inválida"} |`,
    "",
  ];

  if (report.abstention.triggered) {
    lines.push(
      "## Abstención",
      "",
      `> **Abstención activada:** ${report.abstention.reason ?? "Cobertura insuficiente en el corpus local."}`,
      "",
    );
  }

  lines.push("## Hallazgos", "");

  if (report.findings.length === 0) {
    lines.push("No se detectaron hallazgos para este caso.", "");
  } else {
    lines.push(
      "| Severidad | Origen | Ubicación | Título | Confianza | Citas |",
      "| --- | --- | --- | --- | --- | --- |",
    );

    for (const finding of report.findings) {
      const location =
        finding.file !== undefined
          ? finding.line !== undefined
            ? `${finding.file}:${finding.line}`
            : finding.file
          : "—";
      const citations =
        finding.evidence.length > 0
          ? finding.evidence.map((ev) => `\`${ev.ref}\``).join(", ")
          : "—";
      lines.push(
        `| ${finding.severity} | ${finding.source} | ${escapeMarkdownCell(location)} | ${escapeMarkdownCell(finding.title)} | ${Math.round(finding.confidence * 100)}% | ${escapeMarkdownCell(citations)} |`,
      );
    }

    lines.push("", "### Detalle de Hallazgos", "");
    for (const finding of report.findings) {
      lines.push(
        `#### [${finding.severity.toUpperCase()}] ${finding.title}`,
        "",
        `- **Origen:** ${finding.source}`,
        ...(finding.file !== undefined
          ? [
              `- **Ubicación:** \`${finding.file}${finding.line !== undefined ? `:${finding.line}` : ""}\``,
            ]
          : []),
        `- **Mensaje:** ${finding.message}`,
        `- **Sugerencia:** ${finding.suggestion}`,
      );
      if (finding.evidence.length > 0) {
        lines.push("- **Evidencia:**");
        for (const ev of finding.evidence) {
          const quote = ev.quote !== undefined ? ` — "${ev.quote}"` : "";
          lines.push(`  - \`${ev.ref}\` (${ev.source})${quote}`);
        }
      }
      lines.push("");
    }
  }

  if (report.diagram !== null) {
    lines.push(
      "## Análisis de Diagrama Mermaid",
      "",
      `- **Válido:** ${report.diagram.valid ? "Sí" : "No"}`,
      `- **Dirección:** ${report.diagram.direction ?? "N/A"}`,
      `- **Nodos:** ${report.diagram.nodeCount}`,
      `- **Aristas:** ${report.diagram.edgeCount}`,
      `- **Violaciones de capas:** ${report.diagram.violations.length}`,
    );
    if (report.diagram.error !== null) {
      lines.push(`- **Error:** ${report.diagram.error}`);
    }
    lines.push("");
  }

  if (report.vision.length > 0) {
    lines.push("## Análisis Visual (VLM)", "");
    for (const obs of report.vision) {
      lines.push(
        `### Imagen #${obs.index + 1} (${obs.kind}, ${obs.mimeType})`,
        "",
        `- **Observación:** ${obs.text}`,
        `- **Componentes:** ${obs.components.length > 0 ? obs.components.join(", ") : "Ninguno"}`,
        `- **Relaciones:** ${obs.relations.length > 0 ? obs.relations.join(", ") : "Ninguna"}`,
      );
      if (obs.hypotheses.length > 0) {
        lines.push("- **Hipótesis de archivos en el repositorio:**");
        for (const hyp of obs.hypotheses) {
          lines.push(
            `  - \`${hyp.file}\` (confianza ${Math.round(hyp.confidence * 100)}%): ${hyp.reason}`,
          );
        }
      }
      if (obs.error !== null) {
        lines.push(`- **Error:** ${obs.error}`);
      }
      lines.push("");
    }
  }

  if (report.toolTrace.length > 0) {
    lines.push(
      "## Traza de Herramientas MCP",
      "",
      "| Herramienta | Decisión | Resultado | Salida |",
      "| --- | --- | --- | --- |",
    );
    for (const entry of report.toolTrace) {
      lines.push(
        `| \`${escapeMarkdownCell(entry.tool)}\` | ${entry.decision} | ${entry.result} | ${escapeMarkdownCell(entry.output.slice(0, 160))} |`,
      );
    }
    lines.push("");
  }

  return lines.join("\n");
}
