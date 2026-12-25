// Context-vs-citation examples for matched-but-uncited defects.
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
const { buildFusedRetriever } = await import(`${ROOT}/evaluation/fused_retriever.mjs`);

const CORPUS = join(ROOT, "corpus");
const FIXTURES = join(ROOT, "fixtures", "prs");
const RUN = join(ROOT, "evaluation/runs/2026-12-10T15-55-20-509Z/run.json");

async function collect(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await collect(path)));
    else if (entry.name.endsWith(".md")) files.push(path);
  }
  return files;
}
const chunks = [];
const docs = new Map();
for (const file of await collect(CORPUS)) {
  const text = await readFile(file, "utf8");
  const id = /^---\n([\s\S]*?)\n---/.exec(text)?.[1]?.match(/(?:^|\n)id:\s*(\S+)/)?.[1];
  if (id) docs.set(id, relative(CORPUS, file));
  chunks.push(...chunkMarkdown(relative(CORPUS, file), text));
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
const index = new HybridIndex(embedded, { embeddingEngine: embedder });
const retriever = await buildFusedRetriever({
  corpusDir: CORPUS,
  index,
  chunks: embedded,
  rerankerUrl: "http://127.0.0.1:8092/v1/rerank",
  llmUrl: "http://127.0.0.1:8093/v1/chat/completions",
});
const cfg = JSON.parse(await readFile(join(ROOT, "security/secret-patterns.json"), "utf8"));
const secrets = new SecretScanner(cfg.patterns, {
  enabled: cfg.entropy.enabled,
  minLength: cfg.entropy.min_length,
  minEntropyBitsPerChar: cfg.entropy.min_entropy_bits_per_char,
});
const expected = parseExpected(
  JSON.parse(await readFile(join(FIXTURES, "expected.json"), "utf8")),
).value;
const run = JSON.parse(await readFile(RUN, "utf8"));
const findingsByPr = new Map(run.outcomes.map((o) => [o.prId, o.findings ?? []]));

let shown = 0;
for (const prScore of run.document.score.prs) {
  for (const defect of prScore.defects) {
    if (!defect.matched || defect.cited || !defect.findingId) continue;
    if (shown >= 3) break;
    const pr = expected.prs.find((p) => p.id === prScore.prId);
    const diff = secrets.redact(await readFile(join(FIXTURES, pr.file), "utf8")).slice(0, 4000);
    const found = await retriever.search({ text: diff, k: 5 });
    const injected = found.ok ? found.value.map((c) => c.document) : [];
    const finding = (findingsByPr.get(prScore.prId) ?? []).find((f) => f.id === defect.findingId);
    const cited = (finding?.evidence ?? []).map((e) => e.ref.split("#")[0]);
    const gold = docs.get(defect.rule);
    console.log(`\n${prScore.prId} ${defect.defectId} gold=${gold}`);
    console.log(`  contexto inyectado (k=5): ${injected.join(", ") || "-"}`);
    console.log(`  gold en contexto: ${injected.includes(gold) ? "SI" : "NO"}`);
    console.log(`  finding cito: ${cited.join(", ") || "-"}`);
    if (finding) console.log(`  title: ${finding.title} @ ${finding.file}:${finding.line}`);
    shown += 1;
  }
  if (shown >= 3) break;
}
