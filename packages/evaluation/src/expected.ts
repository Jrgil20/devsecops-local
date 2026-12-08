import { fail, isSeverity, ok } from "@devsecops/core";
import type { Result, Severity } from "@devsecops/core";

export const EXPECTED_SCHEMA_VERSION = 2;

export interface ExpectedDefect {
  readonly id: string;
  readonly file: string;
  readonly line: number;
  readonly severity: Severity;
  readonly rule: string;
  readonly description: string;
}

export interface ExpectedPr {
  readonly id: string;
  readonly file: string;
  readonly defects: readonly ExpectedDefect[];
}

export interface ExpectedSet {
  readonly version: number;
  readonly lineNumbering: "new-file";
  readonly holdout: readonly string[];
  readonly prs: readonly ExpectedPr[];
}

export type Partition = "train" | "holdout";

/**
 * Validates the shapes the harness needs. `fixtures/prs/validate_expected.py`
 * remains the authoritative validator for the full fixture contract.
 */
export function parseExpected(value: unknown): Result<ExpectedSet, string> {
  if (!isRecord(value)) {
    return fail("expected set must be a JSON object");
  }

  if (value["version"] !== EXPECTED_SCHEMA_VERSION) {
    return fail(
      `expected set version must be ${EXPECTED_SCHEMA_VERSION}, found ${String(value["version"])}`,
    );
  }

  if (value["lineNumbering"] !== "new-file") {
    return fail('lineNumbering must be "new-file"');
  }

  const holdout = value["holdout"];
  if (!Array.isArray(holdout) || !holdout.every(isNonEmptyString)) {
    return fail("holdout must be an array of PR ids");
  }

  const prs = value["prs"];
  if (!Array.isArray(prs) || prs.length === 0) {
    return fail("prs must be a non-empty array");
  }

  const parsedPrs: ExpectedPr[] = [];
  for (let prIndex = 0; prIndex < prs.length; prIndex += 1) {
    const prResult = parsePr(prs[prIndex], `prs[${prIndex}]`);
    if (!prResult.ok) {
      return prResult;
    }
    parsedPrs.push(prResult.value);
  }

  const prIds = new Set(parsedPrs.map((pr) => pr.id));
  for (const prId of holdout) {
    if (!prIds.has(prId)) {
      return fail(`holdout names an unknown PR: ${prId}`);
    }
  }

  return ok({
    version: EXPECTED_SCHEMA_VERSION,
    lineNumbering: "new-file",
    holdout: [...holdout],
    prs: parsedPrs,
  });
}

export function totalDefects(expected: ExpectedSet): number {
  return expected.prs.reduce((total, pr) => total + pr.defects.length, 0);
}

export function prPartition(expected: ExpectedSet, prId: string): Partition {
  return expected.holdout.includes(prId) ? "holdout" : "train";
}

/** `adr/ADR-001.md#section#0` -> `adr/ADR-001.md`. */
export function documentOfRef(ref: string): string {
  const separator = ref.indexOf("#");
  return separator === -1 ? ref : ref.slice(0, separator);
}

export function unresolvedRuleIds(
  expected: ExpectedSet,
  ruleDocuments: ReadonlyMap<string, string>,
): readonly string[] {
  const missing = new Set<string>();
  for (const pr of expected.prs) {
    for (const defect of pr.defects) {
      if (!ruleDocuments.has(defect.rule)) {
        missing.add(defect.rule);
      }
    }
  }
  return [...missing].sort();
}

function parsePr(value: unknown, path: string): Result<ExpectedPr, string> {
  if (!isRecord(value)) {
    return fail(`${path} must be an object`);
  }

  const id = value["id"];
  if (!isNonEmptyString(id)) {
    return fail(`${path}.id must be a non-empty string`);
  }

  const file = value["file"];
  if (!isNonEmptyString(file)) {
    return fail(`${path}.file must be a non-empty string`);
  }

  const defects = value["defects"];
  if (!Array.isArray(defects)) {
    return fail(`${path}.defects must be an array`);
  }

  const parsedDefects: ExpectedDefect[] = [];
  for (let defectIndex = 0; defectIndex < defects.length; defectIndex += 1) {
    const defectPath = `${path}.defects[${defectIndex}]`;
    const defectResult = parseDefect(defects[defectIndex], defectPath);
    if (!defectResult.ok) {
      return defectResult;
    }
    parsedDefects.push(defectResult.value);
  }

  return ok({ id, file, defects: parsedDefects });
}

function parseDefect(
  value: unknown,
  path: string,
): Result<ExpectedDefect, string> {
  if (!isRecord(value)) {
    return fail(`${path} must be an object`);
  }

  const id = value["id"];
  if (!isNonEmptyString(id)) {
    return fail(`${path}.id must be a non-empty string`);
  }

  const file = value["file"];
  if (!isNonEmptyString(file)) {
    return fail(`${path}.file must be a non-empty string`);
  }

  const line = value["line"];
  if (typeof line !== "number" || !Number.isInteger(line) || line < 1) {
    return fail(`${path}.line must be a positive integer`);
  }

  const severity = value["severity"];
  if (typeof severity !== "string" || !isSeverity(severity)) {
    return fail(`${path}.severity must be blocker|major|minor|nit`);
  }

  const rule = value["rule"];
  if (!isNonEmptyString(rule)) {
    return fail(`${path}.rule must be a non-empty string`);
  }

  const description = value["description"];
  if (!isNonEmptyString(description)) {
    return fail(`${path}.description must be a non-empty string`);
  }

  return ok({
    id,
    file,
    line,
    severity,
    rule,
    description: description.trim(),
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}
