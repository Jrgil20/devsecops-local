#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";

import { renderComparisonMarkdown } from "../packages/evaluation/dist/index.js";

const root = resolve(import.meta.dirname, "..");
const options = parseArgs(process.argv.slice(2));
if (options.help) {
  process.stdout.write(`Golden-set base-vs-candidate comparison

Usage:
  node evaluation/compare_runs.mjs --base <run.json> --candidate <run.json> [--out <file>]

Both files are produced by evaluation/run_golden_set.mjs. The comparison
refuses to mix runs scored on different expected sets.
`);
  process.exit(0);
}

if (options.base === null || options.candidate === null) {
  fail("--base and --candidate are required");
}

const baseline = await loadDocument(options.base);
const candidate = await loadDocument(options.candidate);
const rendered = renderComparisonMarkdown({ baseline, candidate });
if (!rendered.ok) {
  fail(rendered.error);
}

const outPath =
  options.out ?? join(dirname(resolve(options.candidate)), "COMPARE.md");
await writeFile(outPath, rendered.value, "utf8");

process.stderr.write(
  `[golden] ${baseline.label} vs ${candidate.label}: ` +
    `citedRecall ${baseline.score.all.citedRecall.toFixed(2)} -> ${candidate.score.all.citedRecall.toFixed(2)}, ` +
    `holdout ${baseline.score.holdout.citedRecall.toFixed(2)} -> ${candidate.score.holdout.citedRecall.toFixed(2)}, ` +
    `fpPerPr ${baseline.score.all.fpPerPr.toFixed(2)} -> ${candidate.score.all.fpPerPr.toFixed(2)}\n`,
);
process.stderr.write(`[golden] comparison=${relative(root, outPath)}\n`);

async function loadDocument(path) {
  const raw = JSON.parse(await readFile(path, "utf8"));
  const document = raw?.document ?? raw;
  if (typeof document?.label !== "string" || typeof document?.score !== "object") {
    fail(`${path} is not a golden-set run document`);
  }
  return document;
}

function parseArgs(argv) {
  const settings = { base: null, candidate: null, out: null, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    switch (flag) {
      case "--base":
        settings.base = requireValue(argv, ++index, flag);
        break;
      case "--candidate":
        settings.candidate = requireValue(argv, ++index, flag);
        break;
      case "--out":
        settings.out = resolve(requireValue(argv, ++index, flag));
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

function fail(message) {
  process.stderr.write(`[golden] error: ${message}\n`);
  process.exit(1);
}
