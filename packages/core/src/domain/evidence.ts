export const EVIDENCE_SOURCES = ["rag", "code", "diagram", "screenshot", "tool"] as const;

export type EvidenceSource = (typeof EVIDENCE_SOURCES)[number];

export interface Evidence {
  readonly source: EvidenceSource;
  readonly ref: string;
  readonly quote?: string;
  readonly confidence: number;
}
