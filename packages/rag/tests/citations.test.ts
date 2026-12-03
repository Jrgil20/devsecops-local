import type { RetrievedChunk } from "@devsecops/core";
import { describe, expect, it } from "vitest";

import { formatCitation, resolveCitation } from "../src/citations.js";
import type { MarkdownChunk } from "../src/chunking.js";

const chunks: readonly MarkdownChunk[] = [
  {
    id: "guides/style#nombres-de-archivos#0",
    document: "guides/style",
    section: "Nombres de archivos",
    text: "Usa kebab-case.",
  },
  {
    id: "guides/style#codigo#0",
    document: "guides/style",
    section: "Código",
    text: "Los bloques de código se conservan.",
  },
];

describe("citations", () => {
  it("formats a chunk as a DOC citation", () => {
    expect(formatCitation(chunks[0] as MarkdownChunk)).toBe(
      "[DOC: guides/style · Nombres de archivos]",
    );
  });

  it("round-trips formatCitation through resolveCitation", () => {
    const chunk = chunks[0] as MarkdownChunk;
    const citation = formatCitation(chunk);

    expect(resolveCitation(citation, chunks)).toBe(chunk);
  });

  it("resolves citations against scored retrieval chunks", () => {
    const retrieved: readonly RetrievedChunk[] = chunks.map((chunk) => ({
      ...chunk,
      score: 1,
    }));
    const citation = formatCitation(retrieved[1] as RetrievedChunk);

    expect(resolveCitation(citation, retrieved)).toBe(retrieved[1]);
  });

  it("returns null for unknown citations and malformed text", () => {
    expect(resolveCitation("[DOC: missing · Nowhere]", chunks)).toBeNull();
    expect(resolveCitation("[DOC: guides/style · Nowhere]", chunks)).toBeNull();
    expect(resolveCitation("not a citation", chunks)).toBeNull();
    expect(resolveCitation("[DOC: guides/style]", chunks)).toBeNull();
  });

  it("matches case, accents and punctuation tolerantly", () => {
    expect(
      resolveCitation("[DOC: GUIDES/STYLE · nombres de archivos]", chunks),
    ).toBe(chunks[0]);
    expect(resolveCitation("[DOC: guides/style · codigo]", chunks)).toBe(
      chunks[1],
    );
  });
});
