// Diagnostic only: captures the exact review prompt and raw LLM output.
// Run from anywhere with node; imports the built packages from the repo.
import { readFile, readdir } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(process.env.DEVSECOPS_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "../.."));
const { AuditChain, InjectionGuard, ReviewOrchestrator, SecretScanner } = await import(
  `${ROOT}/packages/core/dist/index.js`
);
const { FINDINGS_JSON_SCHEMA } = await import(
  `${ROOT}/packages/core/dist/application/orchestrator/ReviewOrchestrator.js`
);
const { parseExpected } = await import(`${ROOT}/packages/evaluation/dist/index.js`);
const { LlamaServerEmbeddingAdapter } = await import(
  `${ROOT}/packages/infrastructure/dist/index.js`
);
const { HybridIndex, chunkMarkdown } = await import(`${ROOT}/packages/rag/dist/index.js`);

const CORPUS = join(ROOT, "corpus");
const FIXTURES = join(ROOT, "fixtures", "prs");
const ENDPOINT = "http://127.0.0.1:8087/v1/chat/completions";

const expected = parseExpected(
  JSON.parse(await readFile(join(FIXTURES, "expected.json"), "utf8")),
).value;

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
  if (!result.ok) throw new Error(`embedding failed: ${result.error.message}`);
  result.value.forEach((embedding, offset) => {
    if (batch[offset]) embedded.push({ ...batch[offset], embedding });
  });
}
console.log(`indexed ${embedded.length} chunks`);

const cfg = JSON.parse(await readFile(join(ROOT, "security/secret-patterns.json"), "utf8"));
const secrets = new SecretScanner(cfg.patterns, {
  enabled: cfg.entropy.enabled,
  minLength: cfg.entropy.min_length,
  minEntropyBitsPerChar: cfg.entropy.min_entropy_bits_per_char,
});

class Capture {
  requests = [];
  async complete(request) {
    this.requests.push(request);
    return { ok: true, value: { text: '{"findings":[]}', tokensIn: 1, tokensOut: 1, latencyMs: 1 } };
  }
}

const optionalSchema = JSON.parse(JSON.stringify(FINDINGS_JSON_SCHEMA));
optionalSchema.required = optionalSchema.required.filter((key) => key !== "evidenceRefs");
delete optionalSchema.properties.findings.items.properties.evidenceRefs.minItems;

async function call(schema, maxTokens, request) {
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: "review",
      messages: [
        { role: "system", content: request.system },
        { role: "user", content: request.user },
      ],
      max_tokens: maxTokens,
      temperature: 0,
      response_format: {
        type: "json_schema",
        json_schema: { name: "review_output", strict: true, schema },
      },
    }),
  });
  const json = await response.json();
  const choice = json.choices?.[0];
  return {
    finish: choice?.finish_reason ?? "?",
    content: choice?.message?.content ?? "",
    reasoning: choice?.message?.reasoning_content ?? "",
    usage: json.usage,
  };
}

async function capturePrompt(prId) {
  const pr = expected.prs.find((item) => item.id === prId);
  const diff = await readFile(join(FIXTURES, pr.file), "utf8");
  const capture = new Capture();
  const orchestrator = new ReviewOrchestrator({
    inference: capture,
    retrieval: new HybridIndex(embedded),
    secrets,
    injection: new InjectionGuard(),
    audit: new AuditChain(),
  });
  const result = await orchestrator.review(
    { id: prId, repositoryPath: ROOT, diff, images: [] },
    { topK: 5, maxDiffChars: 6000 },
  );
  if (!result.ok) console.log(prId, "orchestrator error", result.error.kind);
  return { request: capture.requests[0], diff };
}

function contextIds(text) {
  return [...text.matchAll(/chunk_id: (\S+)/g)].map((match) => match[1]);
}

for (const prId of ["PR-001", "PR-003"]) {
  const { request } = await capturePrompt(prId);
  const start = request.user.indexOf("<untrusted_document_context>");
  const end = request.user.indexOf("</untrusted_document_context>");
  const context = request.user.slice(start, end + "</untrusted_document_context>".length);
  console.log(`\n===== ${prId} contexto inyectado (primeros 1100 chars) =====`);
  console.log(context.slice(0, 1100));
  console.log(`ids: ${contextIds(request.user).join(" | ")}`);

  for (const [label, schema] of [
    ["optional-refs(2048)", optionalSchema],
    ["required-refs(2048)", FINDINGS_JSON_SCHEMA],
  ]) {
    const out = await call(schema, 2048, request);
    console.log(`\n--- ${prId} ${label} finish=${out.finish} ---`);
    console.log(`content: ${out.content.slice(0, 800)}`);
  }
}

const pr8 = await capturePrompt("PR-008");
for (const [label, schema, maxTokens] of [
  ["PR-008 optional-refs(2048)", optionalSchema, 2048],
  ["PR-008 optional-refs(4096)", optionalSchema, 4096],
]) {
  const out = await call(schema, maxTokens, pr8.request);
  console.log(`\n--- ${label} finish=${out.finish} ---`);
  console.log(`content: ${out.content.slice(0, 500)}`);
}

// Positional check: v1 LoRA cited refs vs retrieval rank.
const v1 = JSON.parse(
  await readFile(join(ROOT, "evaluation/runs/2026-12-10T14-18-47-324Z/run.json"), "utf8"),
);
let rank0 = 0;
let otherRank = 0;
let missing = 0;
for (const outcome of v1.outcomes) {
  const pr = expected.prs.find((item) => item.id === outcome.prId);
  const diff = secrets.redact(await readFile(join(FIXTURES, pr.file), "utf8"));
  const search = await new HybridIndex(embedded).search({ text: diff.slice(0, 4000), k: 5 });
  if (!search.ok) continue;
  const order = search.value.map((chunk) => chunk.id);
  const refs = outcome.findings.flatMap((finding) =>
    (finding.evidence ?? []).map((evidence) => evidence.ref),
  );
  for (const ref of refs) {
    const rank = order.indexOf(ref);
    if (rank === 0) rank0 += 1;
    else if (rank > 0) otherRank += 1;
    else missing += 1;
  }
  console.log(`${outcome.prId} top5=${order.join(", ")} refs=${refs.join(", ") || "-"}`);
}
console.log(`\nrefs citadas: rank0=${rank0} otro-rank=${otherRank} fuera-del-top5=${missing}`);
