import { readFile } from "node:fs/promises";

import type { CveAdvisory, CveQuery, ICveDatabase } from "@devsecops/mcp";

interface SnapshotFile {
  readonly version?: number;
  readonly generatedAt?: string;
  readonly advisories?: readonly unknown[];
}

const VALID_SEVERITIES: ReadonlySet<string> = new Set([
  "low",
  "moderate",
  "high",
  "critical",
]);

interface SemverTuple {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
}

/**
 * Offline CVE advisory store implementing `ICveDatabase` from `@devsecops/mcp`.
 * Loads advisories from a versioned JSON snapshot without touching the network.
 */
export class LocalCveStore implements ICveDatabase {
  readonly #advisories: readonly CveAdvisory[];

  constructor(advisories: readonly CveAdvisory[]) {
    this.#advisories = advisories.map((item) => ({ ...item }));
  }

  static async fromFile(filePath: string): Promise<LocalCveStore> {
    const raw = await readFile(filePath, "utf8");
    const parsed: unknown = JSON.parse(raw);
    return LocalCveStore.fromUnknown(parsed);
  }

  static fromUnknown(data: unknown): LocalCveStore {
    if (Array.isArray(data)) {
      return new LocalCveStore(parseAdvisories(data));
    }
    if (typeof data === "object" && data !== null && "advisories" in data) {
      const snapshot = data as SnapshotFile;
      if (Array.isArray(snapshot.advisories)) {
        return new LocalCveStore(parseAdvisories(snapshot.advisories));
      }
    }
    throw new Error("Invalid CVE snapshot format: expected an advisories array");
  }

  get size(): number {
    return this.#advisories.length;
  }

  lookup(query: CveQuery): readonly CveAdvisory[] {
    const targetPackage = query.package.trim().toLowerCase();
    const targetVersion = normalizeVersion(query.version);

    if (targetPackage.length === 0 || targetVersion.length === 0) {
      return [];
    }

    return this.#advisories.filter(
      (advisory) =>
        advisory.package.toLowerCase() === targetPackage &&
        matchesAffectedRange(targetVersion, advisory.affected),
    );
  }
}

function parseAdvisories(items: readonly unknown[]): CveAdvisory[] {
  const result: CveAdvisory[] = [];
  for (const item of items) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      continue;
    }
    const record = item as Readonly<Record<string, unknown>>;
    const id = record["id"];
    const pkg = record["package"];
    const affected = record["affected"];
    const severity = record["severity"];
    const summary = record["summary"];

    if (
      typeof id === "string" &&
      typeof pkg === "string" &&
      typeof affected === "string" &&
      typeof severity === "string" &&
      VALID_SEVERITIES.has(severity) &&
      typeof summary === "string"
    ) {
      result.push({
        id,
        package: pkg,
        affected,
        severity: severity as CveAdvisory["severity"],
        summary,
      });
    }
  }
  return result;
}

function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^[~^=v]+/i, "").trim();
}

function parseSemver(version: string): SemverTuple | null {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (match === null) {
    return null;
  }
  const major = Number.parseInt(match[1] ?? "", 10);
  const minor = Number.parseInt(match[2] ?? "", 10);
  const patch = Number.parseInt(match[3] ?? "", 10);
  if (!Number.isInteger(major) || !Number.isInteger(minor) || !Number.isInteger(patch)) {
    return null;
  }
  return { major, minor, patch };
}

function compareSemver(left: SemverTuple, right: SemverTuple): number {
  if (left.major !== right.major) {
    return left.major - right.major;
  }
  if (left.minor !== right.minor) {
    return left.minor - right.minor;
  }
  return left.patch - right.patch;
}

function matchesAffectedRange(version: string, affected: string): boolean {
  const trimmedRange = affected.trim();
  if (trimmedRange.length === 0) {
    return false;
  }

  // Exact match or wildcard prefix match (e.g. "4.17.20" or "4.17.x")
  if (trimmedRange === version) {
    return true;
  }
  if (trimmedRange.endsWith(".x") || trimmedRange.endsWith(".*")) {
    const prefix = trimmedRange.slice(0, -1);
    return version.startsWith(prefix);
  }

  const parsedVersion = parseSemver(version);
  if (parsedVersion === null) {
    return version.startsWith(trimmedRange);
  }

  // Support space-separated comparator clauses (e.g. ">=4.0.0 <4.17.21" or "<4.17.21").
  const clauses = trimmedRange.split(/\s+/).filter((clause) => clause.length > 0);
  if (clauses.length === 0) {
    return false;
  }

  for (const clause of clauses) {
    const match = /^(<=|>=|<|>|=)?(.+)$/.exec(clause);
    if (match === null) {
      return false;
    }
    const operator = match[1] ?? "=";
    const bound = parseSemver(normalizeVersion(match[2] ?? ""));
    if (bound === null) {
      return false;
    }
    const cmp = compareSemver(parsedVersion, bound);
    if (operator === "<" && !(cmp < 0)) {
      return false;
    }
    if (operator === "<=" && !(cmp <= 0)) {
      return false;
    }
    if (operator === ">" && !(cmp > 0)) {
      return false;
    }
    if (operator === ">=" && !(cmp >= 0)) {
      return false;
    }
    if (operator === "=" && cmp !== 0) {
      return false;
    }
  }

  return true;
}
