#!/usr/bin/env node
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

import {
  AuditChain,
  InjectionGuard,
  ReviewOrchestrator,
  SecretScanner,
} from "../packages/core/dist/index.js";
import {
  mockOutcomes,
  parseExpected,
  renderRunMarkdown,
  runGoldenSet,
  scoreRun,
  unresolvedRuleIds,
} from "../packages/evaluation/dist/index.js";
import {
  LlamaServerEmbeddingAdapter,
  LlamaServerInferenceAdapter,
} from "../packages/infrastructure/dist/index.js";
import { HybridIndex, chunkMarkdown } from "../packages/rag/dist/index.js";
import { buildFusedRetriever } from "./fused_retriever.mjs";

const root = resolve(import.meta.dirname, "..");
const CORPUS_DIR = join(root, "corpus");
const FIXTURES_DIR = join(root, "fixtures", "prs");
const DEFAULT_OUT_ROOT = join(root, "evaluation", "runs");

const options = parseArgs(process.argv.slice(2));
if (options.help) {
  printHelp();
  process.exit(0);
}

const expectedResult = parseExpected(
  JSON.parse(await readFile(join(FIXTURES_DIR, "expected.json"), "utf8")),
);
if (!expectedResult.ok) {
  fail(`invalid expected set: ${expectedResult.error}`);
}
const expected = expectedResult.value;

const ruleDocuments = await loadRuleDocuments(CORPUS_DIR);
const missingRules = unresolvedRuleIds(expected, ruleDocuments);
if (missingRules.length > 0) {
  fail(`corpus does not define the expected rules: ${missingRules.join(", ")}`);
}

const selectedPrs = expected.prs
  .filter((pr) => (options.prs.length === 0 ? true : options.prs.includes(pr.id)))
  .filter((pr) => (options.holdoutOnly ? expected.holdout.includes(pr.id) : true));

if (selectedPrs.length === 0) {
  fail("no PR selected; check --pr and --holdout-only");
}

const selected = selectedPrs.map((pr) => pr.id);
const scored = {
  ...expected,
  holdout: expected.holdout.filter((prId) => selected.includes(prId)),
  prs: selectedPrs,
};

const loadDiff = async (prId) => {
  const entry = expected.prs.find((pr) => pr.id === prId);
  const file = entry?.file ?? `${prId}.diff`;
  return readFile(join(FIXTURES_DIR, file), "utf8");
};

let outcomes;
if (options.mock !== null) {
  outcomes = mockOutcomes(scored, options.mock, ruleDocuments);
  log(`mock mode: ${options.mock} (${selected.length} PRs, no model calls)`);
} else {
  const review = await buildReviewPort(options);
  outcomes = await runGoldenSet({ expected: scored, loadDiff, review });
}

const score = scoreRun(scored, outcomes, { ruleDocuments });
const document = {
  label: options.label,
  model: options.mock !== null ? `mock-${options.mock}` : options.model,
  endpoint: options.mock !== null ? "mock" : options.endpoint,
  generatedAt: new Date().toISOString(),
  score,
};

const outDir = options.out ?? join(DEFAULT_OUT_ROOT, timestampSlug());
await mkdir(outDir, { recursive: true });
await writeFile(
  join(outDir, "run.json"),
  `${JSON.stringify({ document, outcomes }, null, 2)}\n`,
  "utf8",
);
await writeFile(join(outDir, "RUN.md"), renderRunMarkdown(document), "utf8");

log(
  [
    `label=${document.label}`,
    `recall=${score.all.recall.toFixed(2)}`,
    `citedRecall=${score.all.citedRecall.toFixed(2)}`,
    `holdoutCitedRecall=${score.holdout.citedRecall.toFixed(2)}`,
    `precision=${score.all.precision === null ? "n/a" : score.all.precision.toFixed(2)}`,
    `fpPerPr=${score.all.fpPerPr.toFixed(2)}`,
    `p50=${score.latency.p50Ms}ms`,
  ].join(" "),
);
log(`report=${relative(root, join(outDir, "RUN.md"))}`);

async function buildReviewPort(settings) {
  const llm = new LlamaServerInferenceAdapter({
    baseUrl: settings.endpoint,
    model: settings.model,
    timeoutMs: settings.timeoutMs,
  });
  const embeddings = new LlamaServerEmbeddingAdapter({
    baseUrl: settings.embeddings,
    model: settings.embeddingsModel,
    timeoutMs: settings.embeddingTimeoutMs,
  });

  log(`indexing corpus with ${settings.embeddingsModel} at ${settings.embeddings}`);
  const chunks = await loadCorpusChunks(CORPUS_DIR);
  const embedded = [];
  for (let index = 0; index < chunks.length; index += 16) {
    const batch = chunks.slice(index, index + 16);
    const result = await embeddings.embed({ texts: batch.map((chunk) => chunk.text) });
    if (!result.ok) {
      fail(`embedding failed: ${result.error.kind}: ${result.error.message}`);
    }
    result.value.forEach((embedding, offset) => {
      const chunk = batch[offset];
      if (chunk) {
        embedded.push({ ...chunk, embedding });
      }
    });
  }
  log(`indexed ${embedded.length} chunks`);

  const secretsConfig = JSON.parse(
    await readFile(join(root, "security", "secret-patterns.json"), "utf8"),
  );
  const secrets = new SecretScanner(secretsConfig.patterns, {
    enabled: secretsConfig.entropy.enabled,
    minLength: secretsConfig.entropy.min_length,
    minEntropyBitsPerChar: secretsConfig.entropy.min_entropy_bits_per_char,
  });
  const hybrid = new HybridIndex(embedded, { embeddingEngine: embeddings });
  const retrieval =
    settings.retriever === "fused"
      ? await buildFusedRetriever({
          corpusDir: CORPUS_DIR,
          index: hybrid,
          chunks: embedded,
          rerankerUrl: "http://127.0.0.1:8092/v1/rerank",
          llmUrl: settings.routerEndpoint,
        })
      : hybrid;
  const orchestrator = new ReviewOrchestrator({
    inference: llm,
    retrieval,
    secrets,
    injection: new InjectionGuard(),
    audit: new AuditChain(),
  });

  return async (prId, diff) => {
    log(`reviewing ${prId} (${diff.length} chars)`);
    return orchestrator.review(
      { id: prId, repositoryPath: root, diff, images: [] },
      {
        topK: settings.topK,
        maxDiffChars: settings.maxDiffChars,
        resolveRuleIds: settings.resolveRuleIds,
      },
    );
  };
}

async function loadCorpusChunks(dir) {
  const files = await collectMarkdown(dir);
  const chunks = [];
  for (const file of files) {
    const text = await readFile(file, "utf8");
    chunks.push(...chunkMarkdown(relative(CORPUS_DIR, file), text));
  }
  return chunks;
}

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

async function loadRuleDocuments(dir) {
  const documents = new Map();
  for (const file of await collectMarkdown(dir)) {
    const text = await readFile(file, "utf8");
    const id = frontmatterId(text);
    if (id !== null) {
      documents.set(id, relative(dir, file));
    }
  }
  return documents;
}

function frontmatterId(text) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (lines[0]?.trim() !== "---") {
    return null;
  }
  for (const line of lines.slice(1)) {
    if (line.trim() === "---") {
      return null;
    }
    const match = /^id:\s*([A-Za-z0-9_-]+)\s*$/.exec(line);
    if (match !== null) {
      return match[1] ?? null;
    }
  }
  return null;
}

function parseArgs(argv) {
  const settings = {
    endpoint: "http://127.0.0.1:8087",
    model: "review",
    embeddings: "http://127.0.0.1:8089",
    embeddingsModel: "bge-m3",
    label: "run",
    out: null,
    prs: [],
    holdoutOnly: false,
    mock: null,
    resolveRuleIds: false,
    retriever: "hybrid",
    routerEndpoint: "http://127.0.0.1:8093/v1/chat/completions",
    topK: 5,
    maxDiffChars: 6000,
    timeoutMs: 180000,
    embeddingTimeoutMs: 60000,
    help: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    switch (flag) {
      case "--endpoint":
        settings.endpoint = requireValue(argv, ++index, flag);
        break;
      case "--model":
        settings.model = requireValue(argv, ++index, flag);
        break;
      case "--embeddings":
        settings.embeddings = requireValue(argv, ++index, flag);
        break;
      case "--embeddings-model":
        settings.embeddingsModel = requireValue(argv, ++index, flag);
        break;
      case "--label":
        settings.label = requireValue(argv, ++index, flag);
        break;
      case "--out":
        settings.out = resolve(requireValue(argv, ++index, flag));
        break;
      case "--pr":
        settings.prs.push(requireValue(argv, ++index, flag));
        break;
      case "--holdout-only":
        settings.holdoutOnly = true;
        break;
      case "--resolve-rule-ids":
        settings.resolveRuleIds = true;
        break;
      case "--retriever":
        settings.retriever = requireValue(argv, ++index, flag);
        break;
      case "--router-endpoint":
        settings.routerEndpoint = requireValue(argv, ++index, flag);
        break;
      case "--top-k":
        settings.topK = positiveInteger(requireValue(argv, ++index, flag), flag);
        break;
      case "--max-diff-chars":
        settings.maxDiffChars = positiveInteger(requireValue(argv, ++index, flag), flag);
        break;
      case "--timeout-ms":
        settings.timeoutMs = positiveInteger(requireValue(argv, ++index, flag), flag);
        break;
      case "--embedding-timeout-ms":
        settings.embeddingTimeoutMs = positiveInteger(requireValue(argv, ++index, flag), flag);
        break;
      case "--mock":
        settings.mock = requireValue(argv, ++index, flag);
        if (settings.mock !== "perfect" && settings.mock !== "empty") {
          fail('--mock must be "perfect" or "empty"');
        }
        break;
      case "--help":
      case "-h":
        settings.help = true;
        break;
      default:
        fail(`unknown argument: ${flag}`);
    }
  }

  return settings;
}

function requireValue(argv, index, flag) {
  const value = argv[index];
  if (value === undefined || value.startsWith("--")) {
    fail(`${flag} needs a value`);
  }
  return value;
}

function positiveInteger(value, flag) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed) || parsed < 1) {
    fail(`${flag} needs a positive integer`);
  }
  return parsed;
}

function timestampSlug() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function log(message) {
  process.stderr.write(`[golden] ${message}\n`);
}

function fail(message) {
  process.stderr.write(`[golden] error: ${message}\n`);
  process.exit(1);
}

function printHelp() {
  process.stdout.write(`Golden-set evaluation for DevSecOps Local

Usage:
  node evaluation/run_golden_set.mjs [options]

Options:
  --endpoint <url>            llama-server base URL (default http://127.0.0.1:8087)
  --model <name>              model name sent to the server (default review)
  --embeddings <url>          bge-m3 endpoint (default http://127.0.0.1:8089)
  --embeddings-model <name>   embedding model name (default bge-m3)
  --label <name>              label stored in run.json and the report
  --out <dir>                 output directory (default evaluation/runs/<timestamp>)
  --pr <PR-NNN>               evaluate one PR (repeatable)
  --holdout-only              evaluate only the hold-out PRs
  --resolve-rule-ids          attach the retrieved rule document named by ruleId
  --retriever <hybrid|fused>  retrieval pipeline (default hybrid)
  --router-endpoint <url>     chat completions URL for risks+router (default 8093)
  --top-k <n>                 retrieved chunks per review (default 5)
  --max-diff-chars <n>        diff budget per review (default 6000)
  --timeout-ms <n>            LLM timeout (default 180000)
  --embedding-timeout-ms <n>  embedding timeout (default 60000)
  --mock <perfect|empty>      deterministic self-check without a model
  -h, --help                  show this help

The command is identical for the 7B base model and the 1.5B + LoRA adapter;
only --endpoint, --model and --label change.
`);
}
