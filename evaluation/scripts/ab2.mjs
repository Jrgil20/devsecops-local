// Ablation 2: corpus hygiene, structured manifest, parallel RRF(A+rerank, B).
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
const LLM = "http://127.0.0.1:8093/v1/chat/completions";
const RERANK = "http://127.0.0.1:8092/v1/rerank";
const RULE_ID = /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*-\d+$/;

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
const front = (text) => /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? "";
const idOf = (text) => /(?:^|\n)id:\s*(\S+)/.exec(front(text))?.[1] ?? null;
const titleOf = (text) =>
  /(?:^|\n)title:\s*(.+)/.exec(front(text))?.[1]?.trim() ??
  /^#\s+(.+)$/m.exec(text)?.[1]?.trim() ??
  "?";

const docs = [];
const chunks = [];
const ruleToDoc = new Map();
for (const file of await collect(CORPUS)) {
  const text = await readFile(file, "utf8");
  const id = idOf(text);
  if (!id || !RULE_ID.test(id)) continue; // corpus hygiene: normative rules only
  const document = relative(CORPUS, file);
  const body = text.replace(/^---\n[\s\S]*?\n---\n/, "");
  const headings = [...body.matchAll(/^#{2,3}\s+(.+)$/gm)].map((m) => m[1].trim()).slice(0, 8);
  const clauses = body
    .split("\n")
    .map((line) => line.replace(/^[-*]\s*/u, "").trim())
    .filter((line) => line && !/^(#|```|>)/.test(line) && /\b(must|should|never)\b/i.test(line))
    .slice(0, 3)
    .map((line) => line.slice(0, 140));
  docs.push({ docId: id, title: titleOf(text), headings, clauses });
  ruleToDoc.set(id, document);
  chunks.push(...chunkMarkdown(document, text));
}
console.log(`docs normativos=${docs.length} chunks=${chunks.length}`);

const expected = parseExpected(
  JSON.parse(await readFile(join(FIXTURES, "expected.json"), "utf8")),
).value;
const holdout = new Set(expected.holdout);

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

async function llm(system, user, schema, maxTokens) {
  const started = performance.now();
  const response = await fetch(LLM, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: "review",
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      max_tokens: maxTokens,
      temperature: 0,
      chat_template_kwargs: { enable_thinking: false },
      response_format: { type: "json_schema", json_schema: { name: "out", strict: true, schema } },
    }),
  });
  const json = await response.json();
  const message = json.choices?.[0]?.message ?? {};
  const text = message.content || message.reasoning_content || "";
  const ms = performance.now() - started;
  try {
    return { value: JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")), ms };
  } catch {
    const match = /\{[\s\S]*\}/.exec(text);
    return { value: match ? JSON.parse(match[0]) : null, ms };
  }
}

const riskSchema = {
  type: "object", additionalProperties: false, required: ["risks"],
  properties: { risks: { type: "array", minItems: 3, maxItems: 5, items: { type: "string" } } },
};
const routerSchema = {
  type: "object", additionalProperties: false, required: ["docIds"],
  properties: {
    docIds: {
      type: "array", minItems: 5, maxItems: 5, uniqueItems: true,
      items: { type: "string", enum: docs.map((d) => d.docId) },
    },
  },
};
const manifest = docs
  .map((d) => `${d.docId} | ${d.title} | H2/H3: ${d.headings.join("; ")} | normas: ${d.clauses.join(" || ")}`)
  .join("\n");

for (const id of ["ARCH-001", "OWASP-LLM-03"]) {
  const doc = docs.find((d) => d.docId === id);
  console.log(`MANIFIESTO ${id}: ${doc.docId} | ${doc.title} | H2/H3: ${doc.headings.join("; ")} | normas: ${doc.clauses.join(" || ")}`);
}

function dedupe(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    if (seen.has(item.document)) continue;
    seen.add(item.document);
    out.push(item);
  }
  return out;
}

const records = [];
for (const pr of expected.prs) {
  const diff = secrets.redact(await readFile(join(FIXTURES, pr.file), "utf8")).slice(0, 4000);
  const risksPass = await llm(
    "Eres un revisor senior de seguridad y arquitectura. Dado un diff, devuelve entre 3 y 5 frases cortas (maximo 15 palabras) describiendo riesgos concretos de seguridad, arquitectura, estilo, errores o async. No cites documentos ni reglas. Responde solo JSON.",
    diff, riskSchema, 400,
  );
  const risks = risksPass.value?.risks ?? [];
  const rrf = new Map();
  const pool = new Map();
  for (const risk of risks) {
    const found = await index.search({ text: risk, k: 20 });
    if (!found.ok) continue;
    found.value.forEach((chunk, rank) => {
      rrf.set(chunk.document, (rrf.get(chunk.document) ?? 0) + 1 / (60 + rank));
      if (!pool.has(chunk.id)) pool.set(chunk.id, chunk);
    });
  }
  const orderA0 = [...rrf.entries()].sort((a, b) => b[1] - a[1]).map(([document]) => document);
  const poolItems = [...pool.values()].slice(0, 50);
  const rerankStarted = performance.now();
  const rerankResponse = await fetch(RERANK, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query: risks.join("; "), documents: poolItems.map((c) => c.text) }),
  });
  const rerankJson = await rerankResponse.json();
  const rerankMs = performance.now() - rerankStarted;
  const orderA = dedupe(
    (rerankJson.results ?? [])
      .slice().sort((a, b) => b.relevance_score - a.relevance_score)
      .map((r) => poolItems[r.index])
      .filter(Boolean),
  ).map((c) => c.document);
  void orderA0;

  const routerPass = await llm(
    "Eres un router de retrieval. Dado un diff y un manifiesto normativo (docId | titulo | H2/H3 | clausulas), selecciona los 5 docId mas relevantes en orden. Responde solo JSON.",
    `MANIFIESTO:\n${manifest}\n\nDIFF:\n${diff}`,
    routerSchema, 200,
  );
  const orderB = (routerPass.value?.docIds ?? []).map((id) => ruleToDoc.get(id)).filter(Boolean);

  const fused = new Map();
  orderA.forEach((doc, rank) => fused.set(doc, (fused.get(doc) ?? 0) + 1 / (60 + rank)));
  orderB.forEach((doc, rank) => fused.set(doc, (fused.get(doc) ?? 0) + 1 / (60 + rank)));
  const orderFused = [...fused.entries()].sort((a, b) => b[1] - a[1]).map(([doc]) => doc);

  records.push({
    prId: pr.id,
    holdout: holdout.has(pr.id),
    defects: pr.defects.map((d) => d.rule),
    orders: { "B-improved": orderB, "A-rerank": orderA, "RRF(A,B)": orderFused },
    latency: {
      "B-improved": routerPass.ms,
      "A-rerank": risksPass.ms + rerankMs,
      "RRF(A,B)": risksPass.ms + rerankMs + routerPass.ms,
    },
  });
}

const names = ["B-improved", "A-rerank", "RRF(A,B)"];
const table = {};
for (const name of names) table[name] = { all: { 5: 0, 8: 0 }, hold: { 5: 0, 8: 0 }, nAll: 0, nHold: 0, ms: [] };
for (const record of records) {
  for (const name of names) {
    table[name][record.holdout ? "nHold" : "nAll"] += record.defects.length;
    table[name].ms.push(record.latency[name]);
    const order = record.orders[name];
    for (const rule of record.defects) {
      const gold = ruleToDoc.get(rule);
      for (const k of [5, 8]) if (gold && order.slice(0, k).includes(gold)) table[name][record.holdout ? "hold" : "all"][k] += 1;
    }
  }
}
const fmt = (hit, total) => (total ? (hit / total).toFixed(2) : "n/a");
console.log("\nstrategy | R@5 all | R@8 all | R@5 hold | R@8 hold | p50 ms | max ms");
for (const name of names) {
  const s = table[name];
  const sorted = s.ms.slice().sort((a, b) => a - b);
  console.log([
    name.padEnd(12), fmt(s.all[5], s.nAll), fmt(s.all[8], s.nAll),
    fmt(s.hold[5], s.nHold), fmt(s.hold[8], s.nHold),
    sorted[Math.floor(sorted.length / 2)].toFixed(0), Math.max(...s.ms).toFixed(0),
  ].join(" | "));
}
