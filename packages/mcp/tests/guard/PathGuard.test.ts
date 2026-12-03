import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Result } from "@devsecops/core";

import { PathGuard, type PathGuardError } from "../../src/guard/PathGuard.js";

let root: string;
let outside: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "devsecops-guard-root-"));
  outside = mkdtempSync(join(tmpdir(), "devsecops-guard-outside-"));
  writeFileSync(join(root, "inside.txt"), "inside");
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src", "index.ts"), "export {};");
  writeFileSync(join(outside, "secret.txt"), "secret");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

function expectFailure(
  result: Result<string, PathGuardError>,
  kind: PathGuardError["kind"],
): PathGuardError {
  if (result.ok) {
    throw new Error(`expected a failure, got ${result.value}`);
  }
  expect(result.error.kind).toBe(kind);
  return result.error;
}

describe("PathGuard.resolve", () => {
  it("resolves a relative file inside the root", () => {
    const result = PathGuard.resolve(root, "inside.txt");

    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error("expected a resolution");
    }
    expect(result.value).toBe(realpathSync(join(root, "inside.txt")));
  });

  it("resolves a nested relative path inside the root", () => {
    const result = PathGuard.resolve(root, "src/index.ts");

    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error("expected a resolution");
    }
    expect(result.value).toBe(realpathSync(join(root, "src", "index.ts")));
  });

  it("rejects an absolute path", () => {
    const result = PathGuard.resolve(root, join(root, "inside.txt"));

    expectFailure(result, "absolute_path");
  });

  it("rejects a parent traversal", () => {
    const result = PathGuard.resolve(root, `../${basename(outside)}/secret.txt`);

    expectFailure(result, "outside_root");
  });

  it("rejects a nested traversal that leaves the root", () => {
    const result = PathGuard.resolve(root, "src/../../inside.txt");

    expectFailure(result, "outside_root");
  });

  it("rejects a null byte", () => {
    const result = PathGuard.resolve(root, "inside.txt\0.png");

    expectFailure(result, "null_byte");
  });

  it("rejects an empty path", () => {
    const result = PathGuard.resolve(root, "   ");

    expectFailure(result, "empty");
  });

  it("rejects a file symlink that leaves the root", () => {
    symlinkSync(join(outside, "secret.txt"), join(root, "escape.txt"), "file");

    const result = PathGuard.resolve(root, "escape.txt");

    expectFailure(result, "symlink_escape");
  });

  it("rejects a directory symlink that leaves the root", () => {
    symlinkSync(outside, join(root, "escape-dir"), "dir");

    const result = PathGuard.resolve(root, "escape-dir/secret.txt");

    expectFailure(result, "symlink_escape");
  });

  it("allows a symlink that stays inside the root", () => {
    symlinkSync(join(root, "inside.txt"), join(root, "alias.txt"), "file");

    const result = PathGuard.resolve(root, "alias.txt");

    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error("expected a resolution");
    }
    expect(result.value).toBe(realpathSync(join(root, "inside.txt")));
  });

  it("reports a missing path as not found", () => {
    const result = PathGuard.resolve(root, "missing.txt");

    expectFailure(result, "not_found");
  });

  it("reports an inaccessible root", () => {
    const result = PathGuard.resolve(join(root, "missing-root"), "inside.txt");

    expectFailure(result, "root_unavailable");
  });
});
