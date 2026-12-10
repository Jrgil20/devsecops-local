import { readFile, readdir } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

import {
  AuditChain,
  InjectionGuard,
  ReviewOrchestrator,
  SecretScanner,
} from "../packages/core/dist/index.js";
import {
  LlamaServerEmbeddingAdapter,
  LlamaServerInferenceAdapter,
} from "../packages/infrastructure/dist/index.js";
import { HybridIndex, chunkMarkdown } from "../packages/rag/dist/index.js";

const root = resolve(import.meta.dirname, "..");
const corpusDir = join(root, "corpus");
const diffPath = join(root, "fixtures", "prs", "PR-001.diff");

const llm = new LlamaServerInferenceAdapter({
  baseUrl: process.env.LLM_URL ?? "http://127.0.0.1:8087",
  model: process.env.LLM_MODEL ?? "review",
  timeoutMs: 180000,
});
const embeddings = new LlamaServerEmbeddingAdapter({
  baseUrl: process.env.EMBEDDINGS_URL ?? "http://127.0.0.1:8089",
  model: "bge-m3",
  timeoutMs: 60000,
});

async function collectMarkdown(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectMarkdown(path)));
    } else if (entry.name.endsWith(".md")) {
      files.push(path);
    }
  }
  return files;
}

const files = await collectMarkdown(corpusDir);
const chunks = [];
for (const file of files) {
  const text = await readFile(file, "utf8");
  chunks.push(...chunkMarkdown(relative(corpusDir, file), text));
}

const embedded = [];
for (let index = 0; index < chunks.length; index += 16) {
  const batch = chunks.slice(index, index + 16);
  const result = await embeddings.embed({ texts: batch.map((chunk) => chunk.text) });
  if (!result.ok) {
    console.error("embedding failed:", result.error);
    process.exit(1);
  }
  result.value.forEach((embedding, offset) => {
    const chunk = batch[offset];
    if (chunk) embedded.push({ ...chunk, embedding });
  });
}

const secretsConfig = JSON.parse(
  await readFile(join(root, "security", "secret-patterns.json"), "utf8"),
);
const secrets = new SecretScanner(secretsConfig.patterns, {
  enabled: secretsConfig.entropy.enabled,
  minLength: secretsConfig.entropy.min_length,
  minEntropyBitsPerChar: secretsConfig.entropy.min_entropy_bits_per_char,
});
const audit = new AuditChain();
const orchestrator = new ReviewOrchestrator({
  inference: llm,
  retrieval: new HybridIndex(embedded, { embeddingEngine: embeddings }),
  secrets,
  injection: new InjectionGuard(),
  audit,
});

const diff = await readFile(diffPath, "utf8");
const result = await orchestrator.review(
  { id: "PR-001", repositoryPath: root, diff, images: [] },
  { topK: 5, maxDiffChars: 6000 },
);

console.log(`corpus_chunks=${embedded.length}`);
if (!result.ok) {
  console.error("review_error:", result.error);
  process.exit(1);
}

console.log(`case=${result.value.caseId} findings=${result.value.findings.length}`);
for (const finding of result.value.findings) {
  const location = `${finding.file ?? "-"}:${finding.line ?? "-"}`;
  console.log(
    `${finding.severity} | ${location} | ${finding.title} | conf=${finding.confidence} | evidence=${finding.evidence.length}`,
  );
}
console.log(`audit_entries=${audit.entries.length} chain_valid=${await audit.verify()}`);
