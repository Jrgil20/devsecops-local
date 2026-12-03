import {
  fail,
  ok,
  type IRetrievalIndex,
  type Result,
  type RetrievalError,
  type RetrievalQuery,
  type RetrievedChunk,
} from "@devsecops/core";

import type { MarkdownChunk } from "./chunking.js";

export interface EmbeddedChunk extends MarkdownChunk {
  readonly embedding: readonly number[];
}

export type HybridIndexChunk = MarkdownChunk | EmbeddedChunk;

interface IndexedEntry {
  readonly chunk: MarkdownChunk;
  readonly embedding: readonly number[] | null;
  readonly frequencies: ReadonlyMap<string, number>;
  readonly length: number;
  readonly order: number;
}

interface Candidate {
  readonly chunk: MarkdownChunk;
  readonly score: number;
  readonly order: number;
}

const K1 = 1.5;
const B = 0.75;
const LEXICAL_WEIGHT = 0.5;
const VECTOR_WEIGHT = 0.5;
const DEFAULT_K = 5;

export function tokenize(text: string): readonly string[] {
  return text
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0);
}

function isEmbeddedChunk(chunk: HybridIndexChunk): chunk is EmbeddedChunk {
  return "embedding" in chunk && Array.isArray(chunk.embedding);
}

function cosine(left: readonly number[], right: readonly number[]): number {
  if (left.length === 0 || left.length !== right.length) {
    return 0;
  }

  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;

  for (let index = 0; index < left.length; index += 1) {
    const leftValue = left[index] ?? 0;
    const rightValue = right[index] ?? 0;
    dot += leftValue * rightValue;
    leftNorm += leftValue * leftValue;
    rightNorm += rightValue * rightValue;
  }

  if (leftNorm === 0 || rightNorm === 0) {
    return 0;
  }

  const similarity = dot / Math.sqrt(leftNorm * rightNorm);
  return Math.min(1, Math.max(0, similarity));
}

export class HybridIndex implements IRetrievalIndex {
  readonly #entries: readonly IndexedEntry[];
  readonly #documentFrequencies: ReadonlyMap<string, number>;
  readonly #averageLength: number;
  readonly #chunkCount: number;

  constructor(chunks: readonly HybridIndexChunk[]) {
    const entries: IndexedEntry[] = [];
    const documentFrequencies = new Map<string, number>();
    let totalLength = 0;

    chunks.forEach((chunk, order) => {
      const tokens = tokenize(chunk.text);
      const frequencies = new Map<string, number>();

      for (const token of tokens) {
        frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
      }
      for (const token of frequencies.keys()) {
        documentFrequencies.set(token, (documentFrequencies.get(token) ?? 0) + 1);
      }

      totalLength += tokens.length;
      entries.push({
        chunk: {
          id: chunk.id,
          document: chunk.document,
          section: chunk.section,
          text: chunk.text,
        },
        embedding: isEmbeddedChunk(chunk) ? chunk.embedding : null,
        frequencies,
        length: tokens.length,
        order,
      });
    });

    this.#entries = entries;
    this.#documentFrequencies = documentFrequencies;
    this.#chunkCount = entries.length;
    this.#averageLength = entries.length > 0 ? totalLength / entries.length : 0;
  }

  async search(
    query: RetrievalQuery,
  ): Promise<Result<readonly RetrievedChunk[], RetrievalError>> {
    if (this.#entries.length === 0) {
      return fail({
        kind: "empty_index",
        message: "The retrieval index has no chunks.",
      });
    }

    if (query.text.trim().length === 0) {
      return fail({
        kind: "invalid_query",
        message: "The retrieval query is empty.",
      });
    }

    if (!Number.isFinite(query.k) || query.k < 1) {
      return fail({
        kind: "invalid_query",
        message: "The retrieval query needs a positive k.",
      });
    }

    return ok(this.searchHybrid(query.text, [], query.k));
  }

  searchHybrid(
    query: string,
    queryVector: readonly number[],
    k = DEFAULT_K,
  ): readonly RetrievedChunk[] {
    const limit = Math.floor(k);
    if (this.#entries.length === 0 || limit < 1 || query.trim().length === 0) {
      return [];
    }

    const lexicalScores = this.#lexicalScores(query);
    const semanticScores = this.#semanticScores(queryVector);
    const lexicalMax = Math.max(0, ...lexicalScores);
    const semanticMax = Math.max(0, ...semanticScores);
    const candidates: Candidate[] = [];

    this.#entries.forEach((entry, index) => {
      const lexicalScore =
        lexicalMax > 0 ? (lexicalScores[index] ?? 0) / lexicalMax : 0;
      const semanticScore =
        semanticMax > 0 ? (semanticScores[index] ?? 0) / semanticMax : 0;
      const score =
        LEXICAL_WEIGHT * lexicalScore + VECTOR_WEIGHT * semanticScore;

      if (score > 0) {
        candidates.push({ chunk: entry.chunk, score, order: entry.order });
      }
    });

    const bestById = new Map<string, Candidate>();
    for (const candidate of candidates) {
      const current = bestById.get(candidate.chunk.id);
      if (current === undefined || candidate.score > current.score) {
        bestById.set(candidate.chunk.id, candidate);
      }
    }

    return [...bestById.values()]
      .sort((left, right) => right.score - left.score || left.order - right.order)
      .slice(0, limit)
      .map(({ chunk, score }) => ({ ...chunk, score }));
  }

  #lexicalScores(query: string): readonly number[] {
    const terms = new Set(tokenize(query));
    if (terms.size === 0 || this.#chunkCount === 0) {
      return this.#entries.map(() => 0);
    }

    const averageLength = this.#averageLength > 0 ? this.#averageLength : 1;

    return this.#entries.map((entry) => {
      let score = 0;

      for (const term of terms) {
        const frequency = entry.frequencies.get(term) ?? 0;
        if (frequency === 0) {
          continue;
        }

        const documentFrequency = this.#documentFrequencies.get(term) ?? 0;
        const idf = Math.log(
          1 + (this.#chunkCount - documentFrequency + 0.5) / (documentFrequency + 0.5),
        );
        const denominator =
          frequency + K1 * (1 - B + B * (entry.length / averageLength));
        score += idf * ((frequency * (K1 + 1)) / denominator);
      }

      return score;
    });
  }

  #semanticScores(queryVector: readonly number[]): readonly number[] {
    if (queryVector.length === 0) {
      return this.#entries.map(() => 0);
    }

    return this.#entries.map((entry) =>
      entry.embedding === null ? 0 : cosine(entry.embedding, queryVector),
    );
  }
}
