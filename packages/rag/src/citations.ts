import type { RetrievedChunk } from "@devsecops/core";

export type CitationChunk = Pick<RetrievedChunk, "document" | "section">;

const CITATION_PATTERN =
  /^\s*\[?\s*DOC\s*:\s*(.*?)\s*(?:·|\|)\s*(.*?)\s*\]?\s*$/i;

function normalize(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function formatCitation(chunk: CitationChunk): string {
  return `[DOC: ${chunk.document} · ${chunk.section}]`;
}

export function resolveCitation<T extends CitationChunk>(
  citation: string,
  chunks: readonly T[],
): T | null {
  const match = CITATION_PATTERN.exec(citation);
  if (match === null) {
    return null;
  }

  const document = normalize(match[1] ?? "");
  const section = normalize(match[2] ?? "");
  if (document.length === 0 || section.length === 0) {
    return null;
  }

  return (
    chunks.find(
      (chunk) =>
        normalize(chunk.document) === document &&
        normalize(chunk.section) === section,
    ) ?? null
  );
}
