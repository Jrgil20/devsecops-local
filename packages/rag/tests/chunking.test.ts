import { describe, expect, it } from "vitest";

import { chunkMarkdown } from "../src/chunking.js";

const GUIDE = `# Guía de estilos

Introducción general.

## Nombres de archivos

Usa kebab-case para los archivos.

## Nombres de archivos

Esta sección repite el título a propósito.

## Código

Los bloques de código se conservan.
`;

describe("chunkMarkdown", () => {
  it("splits markdown into heading-scoped chunks", () => {
    const chunks = chunkMarkdown("guides/style", GUIDE);

    expect(chunks.map((chunk) => chunk.section)).toEqual([
      "Guía de estilos",
      "Nombres de archivos",
      "Nombres de archivos",
      "Código",
    ]);
    expect(chunks[0]?.text).toContain("Introducción general.");
    expect(chunks[1]?.text).toContain("Usa kebab-case");
  });

  it("builds deterministic, unique ids with slugged sections", () => {
    const chunks = chunkMarkdown("guides/style", GUIDE);

    expect(chunks.map((chunk) => chunk.id)).toEqual([
      "guides/style#guia-de-estilos#0",
      "guides/style#nombres-de-archivos#0",
      "guides/style#nombres-de-archivos-2#0",
      "guides/style#codigo#0",
    ]);
    expect(new Set(chunks.map((chunk) => chunk.id)).size).toBe(chunks.length);
  });

  it("is stable across repeated calls", () => {
    expect(chunkMarkdown("guides/style", GUIDE)).toEqual(
      chunkMarkdown("guides/style", GUIDE),
    );
  });

  it("never emits empty chunks", () => {
    expect(chunkMarkdown("empty", "# Title\n\n## Only headings\n")).toEqual([]);
    expect(chunkMarkdown("blank", "   \n\n\t\n")).toEqual([]);

    const chunks = chunkMarkdown("guides/style", GUIDE);
    for (const chunk of chunks) {
      expect(chunk.text.trim().length).toBeGreaterThan(0);
    }
  });

  it("splits oversized sections within maxChars", () => {
    const markdown = `## Reglas\n\n${"palabra ".repeat(40).trim()}`;
    const chunks = chunkMarkdown("doc", markdown, 50);

    expect(chunks.length).toBeGreaterThan(1);
    expect(new Set(chunks.map((chunk) => chunk.id)).size).toBe(chunks.length);
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(50);
    }
  });

  it("ignores headings inside fenced code blocks", () => {
    const markdown = `## Real

\`\`\`md
# not a heading
\`\`\`
`;
    const chunks = chunkMarkdown("doc", markdown);

    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.section).toBe("Real");
    expect(chunks[0]?.text).toContain("# not a heading");
  });

  it("keeps content before the first heading as a preamble", () => {
    const chunks = chunkMarkdown("doc", "Texto de entrada.\n\n## Sección\n\nCuerpo.\n");

    expect(chunks.map((chunk) => chunk.id)).toEqual([
      "doc#preamble#0",
      "doc#seccion#0",
    ]);
  });

  it("normalizes CRLF input deterministically", () => {
    expect(chunkMarkdown("doc", "# A\r\n\r\nBody\r\n")).toEqual(
      chunkMarkdown("doc", "# A\n\nBody\n"),
    );
  });
});
