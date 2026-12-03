import { readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";

import { LlamaServerEmbeddingAdapter } from "../packages/infrastructure/dist/index.js";
import { HybridIndex, chunkMarkdown } from "../packages/rag/dist/index.js";

const root = resolve(import.meta.dirname, "..");
const files = [
  "docs/07-seguridad.md",
  "security/audit-policy.md",
  "docs/00-vision.md",
];

const adapter = new LlamaServerEmbeddingAdapter({
  baseUrl: process.env.EMBEDDINGS_URL ?? "http://127.0.0.1:8089",
  model: "bge-m3",
  timeoutMs: 60000,
});

const chunks = [];
for (const file of files) {
  const text = await readFile(resolve(root, file), "utf8");
  chunks.push(...chunkMarkdown(basename(file), text));
}

const embedded = [];
for (let index = 0; index < chunks.length; index += 16) {
  const batch = chunks.slice(index, index + 16);
  const result = await adapter.embed({ texts: batch.map((chunk) => chunk.text) });
  if (!result.ok) {
    console.error("embedding failed:", result.error);
    process.exit(1);
  }
  result.value.forEach((embedding, offset) => {
    const chunk = batch[offset];
    if (chunk) embedded.push({ ...chunk, embedding });
  });
}

const query =
  process.argv[2] ?? "¿Cómo se defiende el sistema de prompt injection en imágenes?";
const queryVector = await adapter.embed({ texts: [query] });
if (!queryVector.ok) {
  console.error("query embedding failed:", queryVector.error);
  process.exit(1);
}

const index = new HybridIndex(embedded);
const results = index.searchHybrid(query, queryVector.value[0] ?? [], 3);

console.log(`chunks=${embedded.length} query="${query}"`);
for (const result of results) {
  const text = result.text.replace(/\s+/g, " ").slice(0, 150);
  console.log(`${result.score.toFixed(3)} | ${result.document} · ${result.section} | ${text}`);
}
