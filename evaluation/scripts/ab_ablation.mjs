// Query reformulation (A) and manifest router (B) ablation; no training.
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
const summaryOf = (text) => {
  const body = text.replace(/^---\n[\s\S]*?\n---\n/, "");
  for (const block of body.split(/\n\s*\n/)) {
    const line = block.trim();
    if (line.length > 0 && !line.startsWith("#") && !line.startsWith("```")) {
      return line.replace(/\s+/g, " ").slice(0, 180);
    }
  }
  return "";
};

const manifest = [];
const chunks = [];
const ruleToDoc = new Map();
for (const file of await collect(CORPUS)) {
  const text = await readFile(file, "utf8");
  const id = idOf(text);
  const document = relative(CORPUS, file);
  if (id) manifest.push({ docId: id, title: titleOf(text), summary: summaryOf(text) });
  if (id) ruleToDoc.set(id, document);
  chunks.push(...chunkMarkdown(document, text));
}
console.log(`manifest docs=${manifest.length} chunks=${chunks.length}`);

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
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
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
      items: { type: "string", enum: manifest.map((item) => item.docId) },
    },
  },
};
const manifestText = manifest
  .map((item) => `${item.docId} | ${item.title} | ${item.summary}`)
  .join("\n");

function dedupeDocs(items) {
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
  const chunkPool = new Map();
  for (const risk of risks) {
    const found = await index.search({ text: risk, k: 20 });
    if (!found.ok) continue;
    found.value.forEach((chunk, rank) => {
      rrf.set(chunk.document, (rrf.get(chunk.document) ?? 0) + 1 / (60 + rank));
      if (!chunkPool.has(chunk.id)) chunkPool.set(chunk.id, chunk);
    });
  }
  const orderA = [...rrf.entries()].sort((a, b) => b[1] - a[1]).map(([document]) => document);

  const pool = [...chunkPool.values()].slice(0, 50);
  const rerankStarted = performance.now();
  const rerankResponse = await fetch(RERANK, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query: risks.join("; "), documents: pool.map((c) => c.text) }),
  });
  const rerankJson = await rerankResponse.json();
  const rerankMs = performance.now() - rerankStarted;
  const orderARerank = dedupeDocs(
    (rerankJson.results ?? [])
      .slice().sort((a, b) => b.relevance_score - a.relevance_score)
      .map((result) => pool[result.index])
      .filter(Boolean),
  ).map((c) => c.document);

  const routerPass = await llm(
    "Eres un router de retrieval. Dado un diff y un manifiesto de documentos (docId | titulo | resumen), selecciona los 5 docId mas relevantes en orden. Responde solo JSON.",
    `MANIFIESTO:\n${manifestText}\n\nDIFF:\n${diff}`,
    routerSchema, 200,
  );
  const orderB = (routerPass.value?.docIds ?? []).map((id) => ruleToDoc.get(id)).filter(Boolean);

  const abPass = await llm(
    "Eres un router de retrieval. Dados unos riesgos descritos en prosa y un manifiesto de documentos (docId | titulo | resumen), selecciona los 5 docId mas relevantes en orden. Responde solo JSON.",
    `MANIFIESTO:\n${manifestText}\n\nRIESGOS:\n${risks.map((r) => `- ${r}`).join("\n")}`,
    routerSchema, 200,
  );
  const orderAB = (abPass.value?.docIds ?? []).map((id) => ruleToDoc.get(id)).filter(Boolean);

  records.push({
    prId: pr.id,
    holdout: holdout.has(pr.id),
    defects: pr.defects.map((d) => d.rule),
    orders: { "A-rrf": orderA, "A-rrf+rerank": orderARerank, "B-router": orderB, "A-then-B": orderAB },
    risks,
    latency: {
      "A-rrf": risksPass.ms,
      "A-rrf+rerank": risksPass.ms + rerankMs,
      "B-router": routerPass.ms,
      "A-then-B": risksPass.ms + abPass.ms,
    },
  });
}

const names = ["A-rrf", "A-rrf+rerank", "B-router", "A-then-B"];
const table = {};
for (const name of names) {
  table[name] = { all: { 3: 0, 5: 0, 10: 0 }, hold: { 3: 0, 5: 0, 10: 0 }, nAll: 0, nHold: 0, ms: [] };
}
for (const record of records) {
  for (const name of names) {
    const bucket = record.holdout ? table[name].hold : table[name].all;
    table[name][record.holdout ? "nHold" : "nAll"] += record.defects.length;
    record.latency[name] && table[name].ms.push(record.latency[name]);
    const order = record.orders[name];
    for (const rule of record.defects) {
      const gold = ruleToDoc.get(rule);
      for (const k of [3, 5, 10]) {
        if (gold && order.slice(0, k).includes(gold)) bucket[k] += 1;
      }
    }
  }
}

const fmt = (hit, total) => (total ? (hit / total).toFixed(2) : "n/a");
console.log("\nstrategy | R@3 all | R@5 all | R@10 all | R@3 hold | R@5 hold | R@10 hold | p50 ms | max ms");
for (const name of names) {
  const s = table[name];
  const sorted = s.ms.slice().sort((a, b) => a - b);
  console.log([
    name.padEnd(16),
    fmt(s.all[3], s.nAll), fmt(s.all[5], s.nAll), fmt(s.all[10], s.nAll),
    fmt(s.hold[3], s.nHold), fmt(s.hold[5], s.nHold), fmt(s.hold[10], s.nHold),
    sorted[Math.floor(sorted.length / 2)]?.toFixed(0) ?? "-",
    Math.max(...s.ms).toFixed(0),
  ].join(" | "));
}

// Failures of the best strategy by R@5 (all + hold).
const best = names
  .map((name) => ({ name, score: table[name].all[5] / table[name].nAll + table[name].hold[5] / table[name].nHold }))
  .sort((a, b) => b.score - a.score)[0].name;
console.log(`\nmejor estrategia: ${best}`);
for (const record of records) {
  const order = record.orders[best];
  for (const rule of record.defects) {
    const gold = ruleToDoc.get(rule);
    if (gold && order.slice(0, 5).includes(gold)) continue;
    console.log(`${record.prId} gold=${rule} (${gold}) top5=${order.slice(0, 5).join(", ")}`);
    if (best === "A-rrf" || best === "A-rrf+rerank") console.log(`  riesgos: ${record.risks.join(" | ")}`);
  }
}
