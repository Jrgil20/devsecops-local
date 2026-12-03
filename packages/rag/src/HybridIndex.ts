import { createHash } from "node:crypto";

import {
  fail,
  ok,
  type IEmbeddingEngine,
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

export const HYBRID_INDEX_SCHEMA_VERSION = 1;

export interface HybridIndexOptions {
  /** Optional engine used to embed the query in `IRetrievalIndex.search`. */
  readonly embeddingEngine?: IEmbeddingEngine;
}

export interface HybridIndexSnapshotChunk extends MarkdownChunk {
  readonly embedding?: readonly number[];
}

export interface HybridIndexSnapshot {
  readonly schemaVersion: typeof HYBRID_INDEX_SCHEMA_VERSION;
  /** Deduplicated chunks with their optional embeddings. */
  readonly chunks: readonly HybridIndexSnapshotChunk[];
  /** Content hash per document, used to detect stale snapshots. */
  readonly documents: Readonly<Record<string, string>>;
}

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
  readonly #embeddingEngine: IEmbeddingEngine | undefined;

  constructor(chunks: readonly HybridIndexChunk[], options: HybridIndexOptions = {}) {
    this.#embeddingEngine = options.embeddingEngine;

    // Reindexing a document produces the same chunk ids: keep one entry per id.
    const uniqueChunks = new Map<string, HybridIndexChunk>();
    for (const chunk of chunks) {
      uniqueChunks.set(chunk.id, chunk);
    }

    const entries: IndexedEntry[] = [];
    const documentFrequencies = new Map<string, number>();
    let totalLength = 0;

    [...uniqueChunks.values()].forEach((chunk, order) => {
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

    if (this.#embeddingEngine === undefined) {
      return ok(this.searchHybrid(query.text, [], query.k));
    }

    const embedded = await embedQuery(this.#embeddingEngine, query.text);
    if (!embedded.ok) {
      return fail(embedded.error);
    }

    return ok(this.searchHybrid(query.text, embedded.value, query.k));
  }

  /** Pure, JSON-serializable snapshot of chunks, embeddings and document hashes. */
  toSnapshot(): HybridIndexSnapshot {
    return {
      schemaVersion: HYBRID_INDEX_SCHEMA_VERSION,
      chunks: this.#entries.map((entry) =>
        entry.embedding === null
          ? {
              id: entry.chunk.id,
              document: entry.chunk.document,
              section: entry.chunk.section,
              text: entry.chunk.text,
            }
          : {
              id: entry.chunk.id,
              document: entry.chunk.document,
              section: entry.chunk.section,
              text: entry.chunk.text,
              embedding: [...entry.embedding],
            },
      ),
      documents: this.#documentHashes(),
    };
  }

  /** Rebuilds an index from a snapshot, rejecting version or hash mismatches. */
  static fromSnapshot(
    snapshot: unknown,
    options: HybridIndexOptions = {},
  ): Result<HybridIndex, RetrievalError> {
    if (!isRecord(snapshot)) {
      return failSnapshot("The retrieval snapshot is not an object.");
    }
    if (snapshot["schemaVersion"] !== HYBRID_INDEX_SCHEMA_VERSION) {
      return failSnapshot("The retrieval snapshot uses an unsupported schema version.");
    }

    const rawChunks = snapshot["chunks"];
    const rawDocuments = snapshot["documents"];
    if (!Array.isArray(rawChunks) || !isRecord(rawDocuments)) {
      return failSnapshot("The retrieval snapshot has an invalid shape.");
    }

    const chunks: HybridIndexChunk[] = [];
    let embeddingDimension: number | undefined;
    for (const rawChunk of rawChunks) {
      const chunk = parseSnapshotChunk(rawChunk);
      if (chunk === undefined) {
        return failSnapshot("The retrieval snapshot contains an invalid chunk.");
      }
      if (isEmbeddedChunk(chunk)) {
        if (chunk.embedding.length === 0) {
          return failSnapshot("The retrieval snapshot contains an empty embedding.");
        }
        if (embeddingDimension === undefined) {
          embeddingDimension = chunk.embedding.length;
        } else if (embeddingDimension !== chunk.embedding.length) {
          return failSnapshot("The retrieval snapshot contains inconsistent embedding dimensions.");
        }
      }
      chunks.push(chunk);
    }

    const documents: Record<string, string> = Object.create(null) as Record<string, string>;
    for (const [document, hash] of Object.entries(rawDocuments)) {
      if (typeof hash !== "string") {
        return failSnapshot("The retrieval snapshot contains an invalid document hash.");
      }
      documents[document] = hash;
    }

    const index = new HybridIndex(chunks, options);
    const computed = index.#documentHashes();
    const computedDocuments = Object.keys(computed);
    const snapshotDocuments = Object.keys(documents);

    if (computedDocuments.length !== snapshotDocuments.length) {
      return failSnapshot("The retrieval snapshot document hashes do not match its chunks.");
    }
    for (const document of computedDocuments) {
      if (computed[document] !== documents[document]) {
        return failSnapshot("The retrieval snapshot document hashes do not match its chunks.");
      }
    }

    return ok(index);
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

  #documentHashes(): Readonly<Record<string, string>> {
    const grouped = new Map<string, IndexedEntry[]>();
    for (const entry of this.#entries) {
      const chunks = grouped.get(entry.chunk.document);
      if (chunks === undefined) {
        grouped.set(entry.chunk.document, [entry]);
      } else {
        chunks.push(entry);
      }
    }

    const hashes: Record<string, string> = Object.create(null) as Record<string, string>;
    for (const document of [...grouped.keys()].sort()) {
      const chunks = grouped.get(document) ?? [];
      const body =
        JSON.stringify(
          [...chunks]
            .sort((left, right) => left.chunk.id.localeCompare(right.chunk.id))
            .map((entry) => [
              entry.chunk.id,
              entry.chunk.section,
              entry.chunk.text,
              entry.embedding,
            ]),
        ) ?? "[]";
      hashes[document] = `sha256:${createHash("sha256").update(body, "utf8").digest("hex")}`;
    }
    return hashes;
  }
}

async function embedQuery(
  engine: IEmbeddingEngine,
  text: string,
): Promise<Result<readonly number[], RetrievalError>> {
  try {
    const embedded = await engine.embed({ texts: [text] });
    if (!embedded.ok) {
      return fail({
        kind: "store",
        message: `The embedding engine failed with kind ${embedded.error.kind}.`,
      });
    }

    const vector = embedded.value[0];
    if (vector === undefined || vector.length === 0) {
      return fail({
        kind: "store",
        message: "The embedding engine returned no query vector.",
      });
    }

    return ok(vector);
  } catch {
    return fail({
      kind: "store",
      message: "The embedding engine failed while embedding the query.",
    });
  }
}

function failSnapshot(message: string): Result<HybridIndex, RetrievalError> {
  return fail({ kind: "store", message });
}

function parseSnapshotChunk(value: unknown): HybridIndexChunk | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const id = value["id"];
  const document = value["document"];
  const section = value["section"];
  const text = value["text"];
  if (
    typeof id !== "string" ||
    typeof document !== "string" ||
    typeof section !== "string" ||
    typeof text !== "string"
  ) {
    return undefined;
  }

  const chunk: MarkdownChunk = { id, document, section, text };
  const rawEmbedding = value["embedding"];
  if (rawEmbedding === undefined) {
    return chunk;
  }
  if (!Array.isArray(rawEmbedding)) {
    return undefined;
  }

  const embedding: number[] = [];
  for (const item of rawEmbedding as readonly unknown[]) {
    if (typeof item !== "number" || !Number.isFinite(item)) {
      return undefined;
    }
    embedding.push(item);
  }
  if (embedding.length === 0) {
    return undefined;
  }

  return { ...chunk, embedding };
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
