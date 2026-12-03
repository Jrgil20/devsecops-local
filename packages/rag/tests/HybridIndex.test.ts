import type { IEmbeddingEngine, IRetrievalIndex } from "@devsecops/core";
import { fail, ok } from "@devsecops/core";
import { describe, expect, it } from "vitest";

import { HybridIndex } from "../src/HybridIndex.js";
import type { EmbeddedChunk } from "../src/HybridIndex.js";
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

  it("embeds the query through the port when an embedding engine is configured", async () => {
    const engine: IEmbeddingEngine = {
      embed: async () => ok([[1, 0, 0]]),
    };
    const index = new HybridIndex(
      [
        {
          id: "semantic#0",
          document: "semantic",
          section: "Vectors",
          text: "nothing shared here",
          embedding: [1, 0, 0],
        },
        {
          id: "other#0",
          document: "other",
          section: "Vectors",
          text: "also unrelated prose",
          embedding: [0, 1, 0],
        },
      ],
      { embeddingEngine: engine },
    );

    const result = await index.search({ text: "zzz", k: 2 });

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.map((chunk) => chunk.id)).toEqual(["semantic#0"]);
    expect(result.value[0]?.score).toBeCloseTo(0.5, 10);
  });

  it("returns a store error when the embedding engine fails", async () => {
    const engine: IEmbeddingEngine = {
      embed: async () => fail({ kind: "http", message: "embedding backend down" }),
    };
    const index = new HybridIndex(chunks, { embeddingEngine: engine });

    const result = await index.search({ text: "authentication", k: 2 });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.kind).toBe("store");
    }
  });

  it("serializes and restores chunks, embeddings and scores without loss", () => {
    const embedded: readonly EmbeddedChunk[] = [
      {
        id: "security#auth#0",
        document: "security",
        section: "Auth",
        text: "Authentication tokens must expire after fifteen minutes.",
        embedding: [1, 0, 0],
      },
      {
        id: "security#cache#0",
        document: "security",
        section: "Cache",
        text: "Caching reduces read latency but requires invalidation.",
        embedding: [0.5, 0.5, 0],
      },
    ];
    const index = new HybridIndex(embedded);
    const snapshot = index.toSnapshot();
    const parsed: unknown = JSON.parse(JSON.stringify(snapshot));
    const restored = HybridIndex.fromSnapshot(parsed);

    expect(restored.ok).toBe(true);
    if (!restored.ok) {
      return;
    }
    expect(restored.value.toSnapshot()).toEqual(snapshot);
    expect(restored.value.searchHybrid("cache", [1, 0, 0], 3)).toEqual(
      index.searchHybrid("cache", [1, 0, 0], 3),
    );
  });

  it("deduplicates chunks by id when reindexing the same document", () => {
    const index = new HybridIndex([...chunks, ...chunks]);
    const snapshot = index.toSnapshot();

    expect(snapshot.chunks).toHaveLength(chunks.length);
    expect(new Set(snapshot.chunks.map((chunk) => chunk.id)).size).toBe(chunks.length);
  });

  it("rejects a snapshot whose embeddings were swapped", () => {
    const index = new HybridIndex([
      {
        id: "doc#a#0",
        document: "doc",
        section: "A",
        text: "cache invalidation",
        embedding: [1, 0, 0],
      },
      {
        id: "doc#b#0",
        document: "doc",
        section: "B",
        text: "retry backoff",
        embedding: [0, 1, 0],
      },
    ]);
    const snapshot = index.toSnapshot();
    const first = snapshot.chunks[0];
    const second = snapshot.chunks[1];
    if (first === undefined || second === undefined) {
      throw new Error("expected two snapshot chunks");
    }
    const tampered = {
      ...snapshot,
      chunks: [
        { ...first, embedding: second.embedding },
        { ...second, embedding: first.embedding },
      ],
    };

    const restored = HybridIndex.fromSnapshot(tampered);

    expect(restored.ok).toBe(false);
    if (!restored.ok) {
      expect(restored.error.kind).toBe("store");
    }
  });

  it("rejects empty or inconsistent snapshot embeddings", () => {
    const index = new HybridIndex([
      {
        id: "doc#a#0",
        document: "doc",
        section: "A",
        text: "cache invalidation",
        embedding: [1, 0, 0],
      },
      {
        id: "doc#b#0",
        document: "doc",
        section: "B",
        text: "retry backoff",
        embedding: [0, 1, 0],
      },
    ]);
    const snapshot = index.toSnapshot();
    const first = snapshot.chunks[0];
    const rest = snapshot.chunks.slice(1);
    if (first === undefined) {
      throw new Error("expected a first snapshot chunk");
    }

    const empty = HybridIndex.fromSnapshot({
      ...snapshot,
      chunks: [{ ...first, embedding: [] }, ...rest],
    });
    const inconsistent = HybridIndex.fromSnapshot({
      ...snapshot,
      chunks: [{ ...first, embedding: [1] }, ...rest],
    });

    expect(empty.ok).toBe(false);
    expect(inconsistent.ok).toBe(false);
  });

  it("rejects a snapshot whose document hashes do not match its chunks", () => {
    const index = new HybridIndex(chunks);
    const snapshot = index.toSnapshot();
    const tampered = {
      ...snapshot,
      documents: { ...snapshot.documents, security: "sha256:0000" },
    };

    const restored = HybridIndex.fromSnapshot(tampered);

    expect(restored.ok).toBe(false);
    if (!restored.ok) {
      expect(restored.error.kind).toBe("store");
    }
  });
});
