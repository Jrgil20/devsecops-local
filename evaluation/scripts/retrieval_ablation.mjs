// Retrieval ablation for the golden set (diagnostic; no training).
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
const RERANK_URL = "http://127.0.0.1:8092/v1/rerank";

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

const uniqueDocs = [...new Set(chunks.map((c) => c.document))];
console.log(`corpus docs=${uniqueDocs.length} chunks=${chunks.length}`);

const expected = parseExpected(
  JSON.parse(await readFile(join(FIXTURES, "expected.json"), "utf8")),
).value;
const holdout = new Set(expected.holdout);
const goldRules = { all: new Set(), train: new Set(), holdout: new Set() };
for (const pr of expected.prs) {
  const bucket = holdout.has(pr.id) ? goldRules.holdout : goldRules.train;
  for (const defect of pr.defects) {
    goldRules.all.add(defect.rule);
    bucket.add(defect.rule);
  }
}
const adrGold = [...goldRules.all].filter((rule) => rule.startsWith("ADR-"));
console.log("ADR rules as gold:", adrGold.join(", ") || "ninguna");
console.log(
  `gold rules: all=${goldRules.all.size} train=${goldRules.train.size} holdout=${goldRules.holdout.size}`,
);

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

function dedupeByDocument(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    if (seen.has(item.document)) continue;
    seen.add(item.document);
    out.push(item);
  }
  return out;
}

async function rerank(query, items) {
  const response = await fetch(RERANK_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query, documents: items.map((item) => item.text) }),
  });
  if (!response.ok) throw new Error(`rerank http ${response.status}`);
  const json = await response.json();
  return json.results
    .slice()
    .sort((a, b) => b.relevance_score - a.relevance_score)
    .map((result) => items[result.index])
    .filter((item) => item !== undefined);
}

function hunkQueries(diff) {
  const segments = diff.split(/(?=^@@ )/m);
  const queries = [];
  for (const segment of segments) {
    const lines = segment.split("\n");
    const header = lines.find((line) => line.startsWith("@@")) ?? "";
    const changed = lines.filter((line) => /^[+-]/.test(line) && !/^(\+\+\+|---)/.test(line));
    if (changed.length === 0) continue;
    queries.push((header + "\n" + changed.join("\n")).slice(0, 1500));
  }
  return queries.length ? queries : [diff.slice(0, 1500)];
}

const strategies = ["baseline", "dedup", "pool50+dedup", "pool50+rerank", "pool50+rerank-title", "hunks-rrf", "hunks-rrf+rerank", "vector-only", "bm25-only"];
const ks = [3, 5, 10];
const results = {};
for (const strategy of strategies) {
  results[strategy] = { all: {}, holdout: {}, poolAll: 0, poolHoldout: 0, totalAll: 0, totalHoldout: 0 };
  for (const k of ks) {
    results[strategy].all[k] = 0;
    results[strategy].holdout[k] = 0;
  }
}
const rerankMs = [];

for (const pr of expected.prs) {
  const diff = await readFile(join(FIXTURES, pr.file), "utf8");
  const redacted = secrets.redact(diff);
  const query = redacted.slice(0, 4000);
  const search = await index.search({ text: query, k: 155 });
  if (!search.ok) throw new Error(search.error.message);
  const order = search.value;
  const pool50 = order.slice(0, 50);

  let reranked = [];
  const started = performance.now();
  reranked = await rerank(query, pool50);
  rerankMs.push(performance.now() - started);

  const titled = pool50.map((item) => ({
    ...item,
    text: `${item.document} · ${item.section}\n${item.text}`,
  }));
  const rerankedTitle = await rerank(query, titled);

  const hunkRrf = new Map();
  for (const hunkQuery of hunkQueries(redacted)) {
    const found = await index.search({ text: hunkQuery, k: 20 });
    if (!found.ok) continue;
    found.value.forEach((chunk, rank) => {
      hunkRrf.set(chunk.document, (hunkRrf.get(chunk.document) ?? 0) + 1 / (60 + rank));
    });
  }
  const hunkItems = [...hunkRrf.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([document]) => order.find((chunk) => chunk.document === document))
    .filter(Boolean);
  const hunkReranked = hunkItems.length ? await rerank(query, hunkItems) : [];

  const queryVector = await embedder.embed({ texts: [query] });
  const vectorOnly = queryVector.ok
    ? embedded
        .map((chunk) => {
          const a = queryVector.value[0];
          const b = chunk.embedding;
          let dot = 0; let na = 0; let nb = 0;
          for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
            dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i];
          }
          return { chunk, score: na && nb ? dot / Math.sqrt(na * nb) : 0 };
        })
        .sort((x, y) => y.score - x.score)
        .map((entry) => entry.chunk)
    : [];
  const bm25Only = index.searchHybrid(query, [], 155);

  const perStrategy = {
    baseline: order,
    dedup: dedupeByDocument(order),
    "pool50+dedup": dedupeByDocument(pool50),
    "pool50+rerank": dedupeByDocument(reranked),
    "pool50+rerank-title": dedupeByDocument(rerankedTitle),
    "hunks-rrf": hunkItems,
    "hunks-rrf+rerank": dedupeByDocument(hunkReranked),
    "vector-only": vectorOnly,
    "bm25-only": bm25Only,
  };

  for (const defect of pr.defects) {
    const goldDoc = documents.get(defect.rule);
    const isHoldout = holdout.has(pr.id);
    for (const strategy of strategies) {
      const ordered = perStrategy[strategy];
      const docs = strategy === "baseline" ? ordered.map((item) => item.document) : ordered.map((item) => item.document);
      const bucket = results[strategy];
      if (isHoldout) bucket.totalHoldout += 1;
      else bucket.totalAll += 1;
      for (const k of ks) {
        if (docs.slice(0, k).includes(goldDoc)) {
          if (isHoldout) bucket.holdout[k] += 1;
          else bucket.all[k] += 1;
        }
      }
      const poolDocs = strategy.includes("pool") || strategy.startsWith("hunks")
        ? new Set(perStrategy[strategy].map((item) => item.document))
        : new Set(order.slice(0, 50).map((item) => item.document));
      if (poolDocs.has(goldDoc)) {
        if (isHoldout) bucket.poolHoldout += 1;
        else bucket.poolAll += 1;
      }
    }
  }
}

const fmt = (hit, total) => (total === 0 ? "n/a" : `${(hit / total).toFixed(2)}`);
const poolTotalAll = results.baseline.totalAll;
const poolTotalHoldout = results.baseline.totalHoldout;
console.log("\nstrategy | R@3 all | R@5 all | R@10 all | R@3 hold | R@5 hold | R@10 hold | pool all | pool hold");
for (const strategy of strategies) {
  const r = results[strategy];
  console.log(
    [
      strategy.padEnd(16),
      fmt(r.all[3], r.totalAll),
      fmt(r.all[5], r.totalAll),
      fmt(r.all[10], r.totalAll),
      fmt(r.holdout[3], r.totalHoldout),
      fmt(r.holdout[5], r.totalHoldout),
      fmt(r.holdout[10], r.totalHoldout),
      fmt(r.poolAll, poolTotalAll),
      fmt(r.poolHoldout, poolTotalHoldout),
    ].join(" | "),
  );
}
console.log(`\nrerank latencia por PR: p50=${(rerankMs.sort((a, b) => a - b)[Math.floor(rerankMs.length / 2)]).toFixed(0)} ms, max=${Math.max(...rerankMs).toFixed(0)} ms`);
