// Positional-shortcut check for the v1 LoRA run (diagnostic only).
import { readFile, readdir } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(process.env.DEVSECOPS_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "../.."));
const { SecretScanner } = await import(`${ROOT}/packages/core/dist/index.js`);
const { parseExpected } = await import(`${ROOT}/packages/evaluation/dist/index.js`);
const { LlamaServerEmbeddingAdapter } = await import(
  `${ROOT}/packages/infrastructure/dist/index.js`
);
const { HybridIndex, chunkMarkdown } = await import(`${ROOT}/packages/rag/dist/index.js`);

const CORPUS = join(ROOT, "corpus");
const FIXTURES = join(ROOT, "fixtures", "prs");

async function collectMarkdown(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await collectMarkdown(path)));
    else if (entry.name.endsWith(".md")) files.push(path);
  }
  return files;
}

const chunks = [];
for (const file of await collectMarkdown(CORPUS)) {
  chunks.push(...chunkMarkdown(relative(CORPUS, file), await readFile(file, "utf8")));
}
const embedder = new LlamaServerEmbeddingAdapter({
  baseUrl: "http://127.0.0.1:8089",
  model: "bge-m3",
  timeoutMs: 60000,
});
const embedded = [];
for (let i = 0; i < chunks.length; i += 16) {
  const batch = chunks.slice(i, i + 16);
  const result = await embedder.embed({ texts: batch.map((c) => c.text) });
  if (!result.ok) throw new Error(result.error.message);
  result.value.forEach((embedding, offset) => {
    if (batch[offset]) embedded.push({ ...batch[offset], embedding });
  });
}
const index = new HybridIndex(embedded);
const cfg = JSON.parse(await readFile(join(ROOT, "security/secret-patterns.json"), "utf8"));
const secrets = new SecretScanner(cfg.patterns, {
  enabled: cfg.entropy.enabled,
  minLength: cfg.entropy.min_length,
  minEntropyBitsPerChar: cfg.entropy.min_entropy_bits_per_char,
});
const expected = parseExpected(
  JSON.parse(await readFile(join(FIXTURES, "expected.json"), "utf8")),
).value;
const v1 = JSON.parse(
  await readFile(join(ROOT, "evaluation/runs/2026-12-10T14-18-47-324Z/run.json"), "utf8"),
);

let rank0 = 0;
let other = 0;
let outside = 0;
for (const outcome of v1.outcomes) {
  const pr = expected.prs.find((item) => item.id === outcome.prId);
  const diff = secrets.redact(await readFile(join(FIXTURES, pr.file), "utf8"));
  const search = await index.search({ text: diff.slice(0, 4000), k: 5 });
  if (!search.ok) continue;
  const order = search.value.map((chunk) => chunk.id);
  const refs = (outcome.findings ?? []).flatMap((finding) =>
    (finding.evidence ?? []).map((evidence) => evidence.ref),
  );
  for (const ref of refs) {
    const rank = order.indexOf(ref);
    if (rank === 0) rank0 += 1;
    else if (rank > 0) other += 1;
    else outside += 1;
  }
  console.log(`${outcome.prId} refs=${refs.length ? refs.join(", ") : "-"}`);
}
console.log(`refs citadas: rank0=${rank0} otro-rank=${other} fuera-top5=${outside}`);
