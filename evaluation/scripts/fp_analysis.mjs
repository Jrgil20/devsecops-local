// FP analysis: dedup (file, docId, +/-3 lines) and confidence threshold calibrated on train.
import { readFile, readdir } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(process.env.DEVSECOPS_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "../.."));
const { parseExpected, scoreRun } = await import(`${ROOT}/packages/evaluation/dist/index.js`);

const runPath = process.argv[2];
if (!runPath) throw new Error("usage: fp_analysis.mjs <run.json>");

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
const CORPUS = join(ROOT, "corpus");
const ruleDocuments = new Map();
for (const file of await collect(CORPUS)) {
  const text = await readFile(file, "utf8");
  const match = /^---\n([\s\S]*?)\n---/.exec(text);
  const id = match ? /(?:^|\n)id:\s*(\S+)/.exec(match[1])?.[1] : null;
  if (id) ruleDocuments.set(id, relative(CORPUS, file));
}

const expected = parseExpected(
  JSON.parse(await readFile(join(ROOT, "fixtures/prs/expected.json"), "utf8")),
).value;
const holdout = new Set(expected.holdout);
const run = JSON.parse(await readFile(runPath, "utf8"));

const docOf = (finding) => {
  const ref = finding.evidence?.[0]?.ref;
  return ref ? ref.split("#")[0] : "none";
};

function dedupe(findings) {
  const kept = [];
  for (const finding of findings) {
    const doc = docOf(finding);
    const duplicate = kept.some(
      (other) =>
        other.file === finding.file &&
        other.doc === doc &&
        Math.abs((other.line ?? 0) - (finding.line ?? 0)) <= 3,
    );
    if (!duplicate) kept.push({ ...finding, doc });
  }
  return kept;
}

function withFindings(transform) {
  return run.outcomes.map((outcome) => ({
    ...outcome,
    findings: transform(outcome.findings ?? []),
  }));
}

function measure(outcomes) {
  const score = scoreRun(expected, outcomes, { ruleDocuments });
  const pick = (bucket) => ({
    recall: bucket.recall,
    citedRecall: bucket.citedRecall,
    fpPerPr: bucket.fpPerPr,
    findings: bucket.findings,
    defects: bucket.defects,
  });
  return { all: pick(score.all), train: pick(score.train), holdout: pick(score.holdout) };
}

const fmt = (value) => (typeof value === "number" ? value.toFixed(2) : String(value));
const row = (label, m) =>
  `${label.padEnd(26)} | all rec=${fmt(m.all.recall)} cite=${fmt(m.all.citedRecall)} fp/pr=${fmt(m.all.fpPerPr)} | hold rec=${fmt(m.holdout.recall)} cite=${fmt(m.holdout.citedRecall)} fp/pr=${fmt(m.holdout.fpPerPr)}`;

const baseline = measure(withFindings((findings) => findings));
const deduped = measure(withFindings(dedupe));
console.log(row("baseline", baseline));
console.log(row("dedup ±3/doc", deduped));

let best = { tau: 0, train: deduped.train, holdout: deduped.holdout };
for (const tau of [0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95]) {
  const measured = measure(withFindings((findings) => dedupe(findings).filter((f) => (f.confidence ?? 0) >= tau)));
  console.log(row(`dedup + conf>=${tau}`, measured));
  if (measured.train.fpPerPr <= 1.0 && measured.train.recall > best.train.recall) {
    best = { tau, train: measured.train, holdout: measured.holdout };
  }
}
console.log(`\numbral elegido en train: ${best.tau}`);
console.log(row("aplicado congelado a hold-out", { all: best.train, train: best.train, holdout: best.holdout }));
