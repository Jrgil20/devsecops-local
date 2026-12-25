import type {
  Evidence,
  FindingSource,
  LayerViolation,
  MermaidDiagram,
  ReviewImage,
  Severity,
} from "@devsecops/core";

export type ConsolidatedFindingSource = FindingSource | "tool";

export interface ConsolidatedFinding {
  readonly id: string;
  readonly severity: Severity;
  readonly title: string;
  readonly message: string;
  readonly suggestion: string;
  readonly source: ConsolidatedFindingSource;
  readonly confidence: number;
  readonly evidence: readonly Evidence[];
  readonly file?: string;
  readonly line?: number;
}

export interface ReviewProgressEvent {
  readonly step: string;
  readonly status: "running" | "done" | "skipped" | "error";
  readonly detail: string;
  readonly ts: string;
}

export interface DiagramSummary {
  readonly valid: boolean;
  readonly direction: string | null;
  readonly nodeCount: number;
  readonly edgeCount: number;
  readonly violations: readonly LayerViolation[];
  readonly error: string | null;
  readonly graph?: MermaidDiagram;
}

export interface McpCommandMeta {
  readonly name: string;
  readonly bin: string;
  readonly args: readonly string[];
  readonly timeoutMs: number;
  readonly extraArgs: string;
  readonly network: boolean;
  readonly write: boolean;
}

export interface McpToolMeta {
  readonly name: string;
  readonly description: string;
  readonly access: "read" | "sandbox" | "offline" | "write-confined";
  readonly required: readonly string[];
}

export interface McpMetadata {
  readonly sandbox: {
    readonly network: string;
    readonly readOnly: boolean;
    readonly user: string;
    readonly cpus: string;
    readonly memory: string;
  };
  readonly tools: readonly McpToolMeta[];
  readonly allowedCommands: readonly McpCommandMeta[];
  readonly cveSnapshot: {
    readonly generatedAt: string | null;
    readonly advisoryCount: number;
    readonly packages: readonly {
      readonly name: string;
      readonly sampleVersion: string;
      readonly severity: string;
      readonly affected: string;
    }[];
  };
}

export interface ScreenshotHypothesis {
  readonly file: string;
  readonly confidence: number;
  readonly reason: string;
}

export interface VisionSummary {
  readonly index: number;
  readonly kind: ReviewImage["kind"];
  readonly mimeType: string;
  readonly text: string;
  readonly components: readonly string[];
  readonly relations: readonly string[];
  readonly hypotheses: readonly ScreenshotHypothesis[];
  readonly latencyMs: number;
  readonly error: string | null;
}

export interface ToolTraceEntry {
  readonly tool: string;
  readonly argsRedacted: Readonly<Record<string, unknown>>;
  readonly decision: "allow" | "deny";
  readonly result: "ok" | "blocked" | "error" | "timeout";
  readonly output: string;
}

export interface ConsolidatedReport {
  readonly schemaVersion: 1;
  readonly network: "disabled";
  readonly caseId: string;
  readonly generatedAt: string;
  readonly reproducibility: {
    readonly diffSha256: string;
    readonly corpusSha256: string;
    readonly modelConfig: Readonly<Record<string, unknown>>;
  };
  readonly metrics: {
    readonly latencyMs: number;
    readonly ttftMs: number | null;
  };
  readonly findings: readonly ConsolidatedFinding[];
  readonly abstention: {
    readonly triggered: boolean;
    readonly reason: string | null;
  };
  readonly diagram: DiagramSummary | null;
  readonly vision: readonly VisionSummary[];
  readonly toolTrace: readonly ToolTraceEntry[];
  readonly auditChainValid: boolean;
}

export interface StoredCase {
  readonly id: string;
  readonly repositoryPath: string;
  readonly diff: string;
  readonly mermaid: string;
  readonly images: readonly ReviewImage[];
  readonly createdAt: string;
}

export interface PresetSuggestedTool {
  readonly label: string;
  readonly tool: string;
  readonly args: Readonly<Record<string, unknown>>;
}

export interface PresetScenario {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly repositoryPath: string;
  readonly diff: string;
  readonly mermaid: string;
  readonly images: readonly ReviewImage[];
  readonly suggestedTools: readonly PresetSuggestedTool[];
}
