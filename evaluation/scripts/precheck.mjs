// Pre-check: retriever Recall@k and ADR-bias examples (no training).
import { readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(process.env.DEVSECOPS_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "../.."));
const { ReviewOrchestrator, SecretScanner } = await import(`${ROOT}/packages/core/dist/index.js`);
const { parseExpected } = await import(`${ROOT}/packages/evaluation/dist/index.js`);
const { LlamaServerEmbeddingAdapter } = await import(
  `${ROOT}/packages/infrastructure/dist/index.js`
);
const { HybridIndex, chunkMarkdown } = await import(`${ROOT}/packages/rag/dist/index.js`);

const CORPUS = join(ROOT, "corpus");
const FIXTURES = join(ROOT, "fixtures", "prs");
const NATIVE_RUN = join(ROOT, "evaluation/runs/2026-12-10T15-12-01-406Z/run.json");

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

function frontmatterId(text) {
  const match = /^---\n([\s\S]*?)\n---/.exec(text);
  if (!match) return null;
  const id = /(?:^|\n)id:\s*(\S+)/.exec(match[1]);
  return id ? id[1] : null;
}

const documents = new Map();
const chunks = [];
for (const file of await collect(CORPUS)) {
  const text = await readFile(file, "utf8");
  const id = frontmatterId(text);
  if (id) documents.set(id, relative(CORPUS, file));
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
const cfg = JSON.parse(await readFile(join(ROOT, "security/secret-patterns.json"), "utf8"));
const secrets = new SecretScanner(cfg.patterns, {
  enabled: cfg.entropy.enabled,
  minLength: cfg.entropy.min_length,
  minEntropyBitsPerChar: cfg.entropy.min_entropy_bits_per_char,
});

const expected = parseExpected(
  JSON.parse(await readFile(join(FIXTURES, "expected.json"), "utf8")),
).value;
const holdout = new Set(expected.holdout);

const perPr = [];
const KS = [3, 5, 8, 10, 12, 15, 20];
const recall = Object.fromEntries(KS.map((k) => [k, { hit: 0, total: 0 }]));
const recallHoldout = Object.fromEntries(KS.map((k) => [k, { hit: 0, total: 0 }]));

for (const pr of expected.prs) {
  const diff = await readFile(join(FIXTURES, pr.file), "utf8");
  const query = secrets.redact(diff).slice(0, 4000);
  const search = await index.search({ text: query, k: 20 });
  if (!search.ok) throw new Error(search.error.message);
  const order = search.value.map((chunk, position) => ({
    rank: position + 1,
    id: chunk.id,
    document: chunk.document,
    section: chunk.section,
    head: chunk.text.replace(/\s+/g, " ").slice(0, 110),
  }));
  const defects = pr.defects.map((defect) => {
    const goldDoc = documents.get(defect.rule) ?? null;
    const rank = order.findIndex((item) => item.document === goldDoc) + 1;
    for (const k of KS) {
      const bucket = holdout.has(pr.id) ? recallHoldout[k] : recall[k];
      bucket.total += 1;
      if (rank > 0 && rank <= k) bucket.hit += 1;
    }
    return { id: defect.id, rule: defect.rule, goldDoc, rank: rank === 0 ? null : rank };
  });
  perPr.push({ prId: pr.id, holdout: holdout.has(pr.id), order, defects });
}

const fmt = (bucket) => (bucket.total === 0 ? "n/a" : (bucket.hit / bucket.total).toFixed(2) + ` (${bucket.hit}/${bucket.total})`);
for (const k of KS) console.log(`Recall@${k} all=${fmt(recall[k])} holdout=${fmt(recallHoldout[k])}`);

// ADR-bias examples from the 9B native run.
const native = JSON.parse(await readFile(NATIVE_RUN, "utf8"));
const findingsByPr = new Map(
  native.outcomes.map((outcome) => [outcome.prId, outcome.findings ?? []]),
);
const examples = [];
for (const prScore of native.document.score.prs) {
  const injected = perPr.find((item) => item.prId === prScore.prId);
  const findings = findingsByPr.get(prScore.prId) ?? [];
  for (const defect of prScore.defects) {
    if (!defect.matched || defect.cited || !defect.findingId) continue;
    const finding = findings.find((item) => item.id === defect.findingId);
    if (!finding) continue;
    const citedDocs = (finding.evidence ?? []).map((e) => e.ref.split("#")[0]);
    if (!citedDocs.some((doc) => doc.startsWith("adr/"))) continue;
    examples.push({
      prId: prScore.prId,
      defect: defect.defectId,
      goldDoc: injected?.defects.find((d) => d.id === defect.defectId)?.goldDoc,
      goldRank: injected?.defects.find((d) => d.id === defect.defectId)?.rank,
      finding: { title: finding.title, file: finding.file, line: finding.line },
      citedDocs,
      injected: injected?.order.map((item) => ({
        label: `DOC-${item.rank}`,
        document: item.document,
        section: item.section,
        head: item.head,
      })),
    });
    if (examples.length >= 3) break;
  }
  if (examples.length >= 3) break;
}

console.log("\n=== 3 fallos con cita ADR ===");
for (const example of examples) {
  console.log(`\n${example.prId} ${example.defect} gold=${example.goldDoc} (rank ${example.goldRank ?? "fuera"})`);
  console.log(`  finding: ${example.finding.title} @ ${example.finding.file}:${example.finding.line}`);
  console.log(`  citó: ${example.citedDocs.join(", ")}`);
  for (const doc of example.injected ?? []) {
    console.log(`  [${doc.label}] ${doc.document} · ${doc.section} · ${doc.head}`);
  }
}

await writeFile("/tmp/devsecops/precheck.json", JSON.stringify({ perPr, examples }, null, 2));
console.log("\nwrote /tmp/devsecops/precheck.json");
