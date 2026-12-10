// Fused retriever: reformulated risks (A) + manifest router (B), RRF-fused.
import { readFile, readdir } from "node:fs/promises";
import { join, relative } from "node:path";

import { ok } from "../packages/core/dist/shared/result.js";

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

const riskSchema = {
  type: "object",
  additionalProperties: false,
  required: ["risks"],
  properties: {
    risks: { type: "array", minItems: 3, maxItems: 5, items: { type: "string" } },
  },
};

async function llm(url, system, user, schema, maxTokens) {
  const response = await fetch(url, {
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
      response_format: {
        type: "json_schema",
        json_schema: { name: "out", strict: true, schema },
      },
    }),
  });
  if (!response.ok) return null;
  const json = await response.json();
  const message = json.choices?.[0]?.message ?? {};
  const text = message.content || message.reasoning_content || "";
  try {
    return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    const match = /\{[\s\S]*\}/.exec(text);
    return match ? JSON.parse(match[0]) : null;
  }
}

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

export async function buildFusedRetriever({
  corpusDir,
  index,
  chunks,
  rerankerUrl,
  llmUrl,
}) {
  const docs = [];
  const ruleToDoc = new Map();
  for (const file of await collect(corpusDir)) {
    const text = await readFile(file, "utf8");
    const id = idOf(text);
    if (!id || !RULE_ID.test(id)) continue;
    const body = text.replace(/^---\n[\s\S]*?\n---\n/, "");
    const headings = [...body.matchAll(/^#{2,3}\s+(.+)$/gm)].map((m) => m[1].trim()).slice(0, 8);
    const clauses = body
      .split("\n")
      .map((line) => line.replace(/^[-*]\s*/u, "").trim())
      .filter((line) => line && !/^(#|```|>)/.test(line) && /\b(must|should|never)\b/i.test(line))
      .slice(0, 3)
      .map((line) => line.slice(0, 140));
    docs.push({ docId: id, title: titleOf(text), headings, clauses });
    ruleToDoc.set(id, relative(corpusDir, file));
  }
  const manifest = docs
    .map((d) => `${d.docId} | ${d.title} | H2/H3: ${d.headings.join("; ")} | normas: ${d.clauses.join(" || ")}`)
    .join("\n");
  const routerSchema = {
    type: "object",
    additionalProperties: false,
    required: ["docIds"],
    properties: {
      docIds: {
        type: "array",
        minItems: 5,
        maxItems: 5,
        uniqueItems: true,
        items: { type: "string", enum: docs.map((d) => d.docId) },
      },
    },
  };
  const chunkByDoc = new Map();
  for (const chunk of chunks) {
    if (!chunkByDoc.has(chunk.document)) chunkByDoc.set(chunk.document, chunk);
  }
  const docText = new Map();
  for (const file of await collect(corpusDir)) {
    const text = await readFile(file, "utf8");
    docText.set(relative(corpusDir, file), text.replace(/^---\n[\s\S]*?\n---\n/, ""));
  }

  return {
    async search({ text, k }) {
      if (text.trim().length === 0) {
        return { ok: false, error: { kind: "invalid_query", message: "empty query" } };
      }
      try {
        const [risksPass, routerPass] = await Promise.all([
          llm(
            llmUrl,
            "Eres un revisor senior de seguridad y arquitectura. Dado un diff, devuelve entre 3 y 5 frases cortas (maximo 15 palabras) describiendo riesgos concretos de seguridad, arquitectura, estilo, errores o async. No cites documentos ni reglas. Responde solo JSON.",
            text,
            riskSchema,
            400,
          ),
          llm(
            llmUrl,
            "Eres un router de retrieval. Dado un diff y un manifiesto normativo (docId | titulo | H2/H3 | clausulas), selecciona los 5 docId mas relevantes en orden. Responde solo JSON.",
            `MANIFIESTO:\n${manifest}\n\nDIFF:\n${text}`,
            routerSchema,
            200,
          ),
        ]);
        const risks = risksPass?.risks ?? [];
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
        const poolItems = [...pool.values()].slice(0, 50);
        let orderA = [...rrf.entries()].sort((a, b) => b[1] - a[1]).map(([doc]) => doc);
        if (poolItems.length > 0) {
          const response = await fetch(rerankerUrl, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ query: risks.join("; "), documents: poolItems.map((c) => c.text) }),
          });
          if (response.ok) {
            const json = await response.json();
            orderA = dedupeDocs(
              (json.results ?? [])
                .slice()
                .sort((a, b) => b.relevance_score - a.relevance_score)
                .map((result) => poolItems[result.index])
                .filter(Boolean),
            ).map((chunk) => chunk.document);
          }
        }

        const orderB = (routerPass?.docIds ?? [])
          .map((id) => ruleToDoc.get(id))
          .filter(Boolean);

        const fused = new Map();
        orderA.forEach((doc, rank) => fused.set(doc, (fused.get(doc) ?? 0) + 1 / (60 + rank)));
        orderB.forEach((doc, rank) => fused.set(doc, (fused.get(doc) ?? 0) + 1 / (60 + rank)));
        const order = [...fused.entries()].sort((a, b) => b[1] - a[1]).map(([doc]) => doc);

        const items = [];
        for (const document of order) {
          const base =
            chunkByDoc.get(document) ??
            poolItems.find((item) => item.document === document);
          if (!base) continue;
          items.push({
            ...base,
            id: `${document}#full#0`,
            section: "Documento completo",
            text: docText.get(document) ?? base.text,
          });
          if (items.length >= k) break;
        }
        if (items.length === 0) return index.search({ text, k });
        return ok(items);
      } catch {
        return index.search({ text, k });
      }
    },
  };
}
