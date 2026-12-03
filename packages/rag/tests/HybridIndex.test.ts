import type { IRetrievalIndex } from "@devsecops/core";
import { describe, expect, it } from "vitest";

import { HybridIndex } from "../src/HybridIndex.js";
import type { MarkdownChunk } from "../src/chunking.js";

const chunks: readonly MarkdownChunk[] = [
  {
    id: "security#auth#0",
    document: "security",
    section: "Auth",
    text: "Authentication tokens must expire after fifteen minutes.",
  },
  {
    id: "security#cache#0",
    document: "security",
    section: "Cache",
    text: "Caching reduces read latency but requires invalidation.",
  },
  {
    id: "security#retry#0",
    document: "security",
    section: "Retry",
    text: "Retry policy uses exponential backoff and jitter.",
  },
];

describe("HybridIndex", () => {
  it("ranks the chunk containing the exact query term first", () => {
    const index = new HybridIndex(chunks);
    const results = index.searchHybrid("authentication", [], 3);

    expect(results[0]?.id).toBe("security#auth#0");
    expect(results[0]?.score).toBeGreaterThan(0);
  });

  it("matches accented and unaccented forms in BM25", () => {
    const index = new HybridIndex([
      {
        id: "doc#politica#0",
        document: "doc",
        section: "Política",
        text: "La política de retención exige borrar datos.",
      },
      {
        id: "doc#otros#0",
        document: "doc",
        section: "Otros",
        text: "Texto sin relación.",
      },
    ]);

    expect(index.searchHybrid("politica retencion", [], 2)[0]?.id).toBe(
      "doc#politica#0",
    );
  });

  it("merges lexical and semantic scores with equal weight", () => {
    const index = new HybridIndex([
      {
        id: "both#0",
        document: "both",
        section: "Both",
        text: "cache cache invalidation",
        embedding: [1, 0, 0],
      },
      {
        id: "lexical#0",
        document: "lexical",
        section: "Lexical",
        text: "cache cache eviction",
        embedding: [0, 1, 0],
      },
      {
        id: "semantic#0",
        document: "semantic",
        section: "Semantic",
        text: "unrelated prose",
        embedding: [1, 0, 0],
      },
    ]);

    const results = index.searchHybrid("cache", [1, 0, 0], 3);

    expect(results.map((result) => result.id)).toEqual([
      "both#0",
      "lexical#0",
      "semantic#0",
    ]);
    expect(results[0]?.score).toBeCloseTo(1, 10);
    expect(results[2]?.score).toBeCloseTo(0.5, 10);
    for (const result of results) {
      expect(result.score).toBeGreaterThanOrEqual(0);
      expect(result.score).toBeLessThanOrEqual(1);
    }
  });

  it("returns only k results and dedupes by id", () => {
    const index = new HybridIndex([
      ...chunks,
      {
        id: "security#auth#0",
        document: "security",
        section: "Auth",
        text: "Authentication tokens must expire after fifteen minutes.",
      },
    ]);

    const results = index.searchHybrid("authentication invalidation", [], 2);

    expect(results).toHaveLength(2);
    expect(new Set(results.map((result) => result.id)).size).toBe(2);
  });

  it("returns no results when neither signal matches", () => {
    const index = new HybridIndex(chunks);

    expect(index.searchHybrid("unrelated", [0, 0, 1], 5)).toEqual([]);
    expect(index.searchHybrid("", [1, 0, 0], 5)).toEqual([]);
    expect(index.searchHybrid("authentication", [1, 0, 0], 0)).toEqual([]);
  });

  it("implements IRetrievalIndex.search", async () => {
    const index: IRetrievalIndex = new HybridIndex(chunks);
    const result = await index.search({ text: "retry backoff", k: 1 });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toHaveLength(1);
      expect(result.value[0]?.id).toBe("security#retry#0");
    }
  });

  it("fails with empty_index when there are no chunks", async () => {
    const index = new HybridIndex([]);
    const result = await index.search({ text: "anything", k: 3 });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.kind).toBe("empty_index");
    }
  });

  it("fails with invalid_query for blank queries", async () => {
    const index = new HybridIndex(chunks);

    for (const text of ["", "   "]) {
      const result = await index.search({ text, k: 3 });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.kind).toBe("invalid_query");
      }
    }
  });
});
