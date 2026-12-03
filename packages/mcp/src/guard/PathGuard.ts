import { realpathSync } from "node:fs";
import { isAbsolute, relative, resolve as resolvePath, sep } from "node:path";

import { fail, ok } from "@devsecops/core";
import type { Result } from "@devsecops/core";

export type PathGuardErrorKind =
  | "absolute_path"
  | "empty"
  | "io"
  | "not_found"
  | "null_byte"
  | "outside_root"
  | "root_unavailable"
  | "symlink_escape";

export interface PathGuardError {
  readonly kind: PathGuardErrorKind;
  readonly message: string;
}

/**
 * Confines requested paths to a workspace root. Rejects null bytes, absolute
 * paths, lexical escapes and symlinks whose real target leaves the root.
 * Successful results are real paths so callers never traverse a symlink twice.
 */
export class PathGuard {
  private constructor() {}

  static resolve(root: string, requested: string): Result<string, PathGuardError> {
    if (requested.includes("\0")) {
      return fail({ kind: "null_byte", message: "path contains a null byte" });
    }
    if (requested.trim().length === 0) {
      return fail({ kind: "empty", message: "path must not be empty" });
    }
    if (isAbsolute(requested)) {
      return fail({
        kind: "absolute_path",
        message: `absolute paths are not allowed: ${requested}`,
      });
    }

    const lexicalRoot = resolvePath(root);
    const candidate = resolvePath(lexicalRoot, requested);
    if (!isWithin(lexicalRoot, candidate)) {
      return fail({
        kind: "outside_root",
        message: `path escapes the workspace root: ${requested}`,
      });
    }

    let realRoot: string;
    try {
      realRoot = realpathSync(lexicalRoot);
    } catch {
      return fail({ kind: "root_unavailable", message: "workspace root is not accessible" });
    }

    let realCandidate: string;
    try {
      realCandidate = realpathSync(candidate);
    } catch (error: unknown) {
      if (hasErrorCode(error, "ENOENT")) {
        return fail({ kind: "not_found", message: `path does not exist: ${requested}` });
      }
      return fail({ kind: "io", message: `path could not be resolved: ${requested}` });
    }

    if (!isWithin(realRoot, realCandidate)) {
      return fail({
        kind: "symlink_escape",
        message: `path resolves outside the workspace root: ${requested}`,
      });
    }

    return ok(realCandidate);
  }
}

/** True when `target` is `root` itself or one of its descendants. */
export function isWithin(root: string, target: string): boolean {
  const relativePath = relative(root, target);
  return (
    relativePath === "" ||
    (relativePath !== ".." &&
      !relativePath.startsWith(`..${sep}`) &&
      !isAbsolute(relativePath))
  );
}

function hasErrorCode(error: unknown, code: string): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  return (error as { readonly code?: unknown }).code === code;
}
