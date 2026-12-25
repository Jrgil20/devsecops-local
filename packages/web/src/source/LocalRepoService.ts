import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join, relative, resolve as resolvePath } from "node:path";
import { promisify } from "node:util";

import { fail, ok, type Result } from "@devsecops/core";
import { PathGuard } from "@devsecops/mcp";

const execFileAsync = promisify(execFile);

const MAX_LOCAL_DIFF_BYTES = 2 * 1024 * 1024; // 2 MiB
const GIT_TIMEOUT_MS = 15_000;
const GIT_REF_RE = /^[A-Za-z0-9][A-Za-z0-9._/~^-]{0,99}$/;
const HIDDEN_DIRS: ReadonlySet<string> = new Set([".git", "node_modules", ".pnpm-store"]);

export interface WorkspaceDirEntry {
  readonly name: string;
  readonly relativePath: string;
  readonly isGitRepo: boolean;
}

export interface WorkspaceDirListing {
  readonly path: string;
  readonly parentPath: string | null;
  readonly isGitRepo: boolean;
  readonly directories: readonly WorkspaceDirEntry[];
  readonly patchFiles: readonly string[];
}

export interface WorkspaceGitInfo {
  readonly path: string;
  readonly isGitRepo: boolean;
  readonly branch: string | null;
  readonly hasUnstaged: boolean;
  readonly hasStaged: boolean;
  readonly refs: readonly string[];
}

export type LocalGitDiffMode = "working" | "staged" | "compare";

export interface LocalGitDiffRequest {
  readonly path: string;
  readonly mode: LocalGitDiffMode;
  readonly baseRef?: string;
  readonly headRef?: string;
}

export interface LocalGitDiffResult {
  readonly path: string;
  readonly mode: LocalGitDiffMode;
  readonly diff: string;
  readonly truncated: boolean;
}

export interface LocalRepoError {
  readonly code: "invalid_path" | "invalid_ref" | "not_git_repo" | "git_failed";
  readonly message: string;
}

function normalizeRel(workspaceRoot: string, absPath: string): string {
  const rel = relative(workspaceRoot, absPath).replace(/\\/g, "/");
  return rel.length === 0 ? "." : rel;
}

/**
 * Lists subdirectories and `.diff`/`.patch`/`.mmd` files safely inside `workspaceRoot`.
 */
export async function listWorkspaceDirectories(
  workspaceRoot: string,
  requestedPath = ".",
): Promise<Result<WorkspaceDirListing, LocalRepoError>> {
  const resolved = PathGuard.resolve(workspaceRoot, requestedPath);
  if (!resolved.ok) {
    return fail({
      code: "invalid_path",
      message: `Ruta rechazada por PathGuard: ${resolved.error.message}`,
    });
  }

  try {
    const info = await stat(resolved.value);
    if (!info.isDirectory()) {
      return fail({
        code: "invalid_path",
        message: "La ruta indicada no es un directorio.",
      });
    }

    const entries = await readdir(resolved.value, { withFileTypes: true });
    const directories: WorkspaceDirEntry[] = [];
    const patchFiles: string[] = [];

    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (HIDDEN_DIRS.has(entry.name)) {
          continue;
        }
        const childAbs = join(resolved.value, entry.name);
        directories.push({
          name: entry.name,
          relativePath: normalizeRel(workspaceRoot, childAbs),
          isGitRepo: existsSync(join(childAbs, ".git")),
        });
      } else if (
        entry.isFile() &&
        /\.(?:diff|patch|mmd|mermaid)$/i.test(entry.name)
      ) {
        patchFiles.push(entry.name);
      }
    }

    directories.sort((a, b) => a.name.localeCompare(b.name));
    patchFiles.sort((a, b) => a.localeCompare(b));

    const currentRel = normalizeRel(workspaceRoot, resolved.value);
    const parentAbs = resolvePath(resolved.value, "..");
    const parentPath =
      currentRel === "." ? null : normalizeRel(workspaceRoot, parentAbs);

    return ok({
      path: currentRel,
      parentPath,
      isGitRepo: existsSync(join(resolved.value, ".git")),
      directories,
      patchFiles,
    });
  } catch (error: unknown) {
    return fail({
      code: "invalid_path",
      message: error instanceof Error ? error.message : "No se pudo listar el directorio.",
    });
  }
}

export function isValidGitRef(ref: string): boolean {
  return GIT_REF_RE.test(ref) && !ref.includes("..") && !ref.startsWith("-");
}

/**
 * Inspects git metadata (current branch, dirty state, recent refs) for a workspace directory.
 */
export async function getWorkspaceGitInfo(
  workspaceRoot: string,
  requestedPath = ".",
): Promise<Result<WorkspaceGitInfo, LocalRepoError>> {
  const resolved = PathGuard.resolve(workspaceRoot, requestedPath);
  if (!resolved.ok) {
    return fail({
      code: "invalid_path",
      message: `Ruta rechazada por PathGuard: ${resolved.error.message}`,
    });
  }

  const relPath = normalizeRel(workspaceRoot, resolved.value);
  try {
    const { stdout: topCheck } = await execFileAsync(
      "git",
      ["rev-parse", "--is-inside-work-tree"],
      { cwd: resolved.value, timeout: GIT_TIMEOUT_MS },
    );
    if (topCheck.trim() !== "true") {
      return ok({
        path: relPath,
        isGitRepo: false,
        branch: null,
        hasUnstaged: false,
        hasStaged: false,
        refs: [],
      });
    }
  } catch {
    return ok({
      path: relPath,
      isGitRepo: false,
      branch: null,
      hasUnstaged: false,
      hasStaged: false,
      refs: [],
    });
  }

  let branch: string | null = null;
  let hasUnstaged = false;
  let hasStaged = false;
  const refs: string[] = [];

  try {
    const { stdout } = await execFileAsync(
      "git",
      ["rev-parse", "--abbrev-ref", "HEAD"],
      { cwd: resolved.value, timeout: GIT_TIMEOUT_MS },
    );
    branch = stdout.trim() || null;
  } catch {
    branch = null;
  }

  try {
    const { stdout } = await execFileAsync(
      "git",
      ["status", "--porcelain"],
      { cwd: resolved.value, timeout: GIT_TIMEOUT_MS },
    );
    for (const line of stdout.split(/\r?\n/)) {
      if (line.length < 2) {
        continue;
      }
      if (line[0] !== " " && line[0] !== "?") {
        hasStaged = true;
      }
      if (line[1] !== " ") {
        hasUnstaged = true;
      }
    }
  } catch {
    // Ignore status failure on bare/empty repos
  }

  try {
    const { stdout } = await execFileAsync(
      "git",
      ["for-each-ref", "--format=%(refname:short)", "--sort=-committerdate", "--count=20", "refs/heads", "refs/tags"],
      { cwd: resolved.value, timeout: GIT_TIMEOUT_MS },
    );
    for (const line of stdout.split(/\r?\n/)) {
      const cleaned = line.trim();
      if (cleaned.length > 0 && isValidGitRef(cleaned)) {
        refs.push(cleaned);
      }
    }
  } catch {
    // Ignore ref enumeration failure
  }

  return ok({
    path: relPath,
    isGitRepo: true,
    branch,
    hasUnstaged,
    hasStaged,
    refs,
  });
}

/**
 * Computes a local git diff safely using `execFile` (no shell, no external diff drivers).
 */
export async function computeLocalGitDiff(
  workspaceRoot: string,
  request: LocalGitDiffRequest,
): Promise<Result<LocalGitDiffResult, LocalRepoError>> {
  const resolved = PathGuard.resolve(workspaceRoot, request.path);
  if (!resolved.ok) {
    return fail({
      code: "invalid_path",
      message: `Ruta rechazada por PathGuard: ${resolved.error.message}`,
    });
  }

  const relPath = normalizeRel(workspaceRoot, resolved.value);
  const args: string[] = ["diff", "--no-ext-diff", "--no-color"];

  if (request.mode === "staged") {
    args.push("--cached");
  } else if (request.mode === "compare") {
    const baseRef = (request.baseRef ?? "").trim();
    const headRef = (request.headRef ?? "HEAD").trim();
    if (!isValidGitRef(baseRef) || !isValidGitRef(headRef)) {
      return fail({
        code: "invalid_ref",
        message: "Referencia git inválida. Usa nombres de rama, tag o commit sin '..' ni flags.",
      });
    }
    args.push(`${baseRef}...${headRef}`);
  }

  try {
    const { stdout } = await execFileAsync("git", args, {
      cwd: resolved.value,
      timeout: GIT_TIMEOUT_MS,
      maxBuffer: MAX_LOCAL_DIFF_BYTES,
    });

    const truncated = Buffer.byteLength(stdout, "utf8") >= MAX_LOCAL_DIFF_BYTES;
    return ok({
      path: relPath,
      mode: request.mode,
      diff: stdout,
      truncated,
    });
  } catch (error: unknown) {
    const stderr =
      typeof error === "object" && error !== null && "stderr" in error
        ? String((error as { readonly stderr?: unknown }).stderr ?? "").trim()
        : "";
    return fail({
      code: "git_failed",
      message: `No se pudo ejecutar git diff: ${stderr.slice(0, 200) || (error instanceof Error ? error.message : "error")}`,
    });
  }
}
