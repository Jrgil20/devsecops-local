import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { relative, resolve as resolvePath } from "node:path";
import { promisify } from "node:util";

import { fail, ok, type Result } from "@devsecops/core";
import { isWithin } from "@devsecops/mcp";

const execFileAsync = promisify(execFile);

export const MAX_GITHUB_DIFF_BYTES = 2 * 1024 * 1024; // 2 MiB
export const GITHUB_FETCH_TIMEOUT_MS = 15_000;
export const GITHUB_CLONE_TIMEOUT_MS = 60_000;
const MAX_REDIRECT_HOPS = 2;

const ALLOWED_DIFF_HOSTS: ReadonlySet<string> = new Set([
  "github.com",
  "patch-diff.githubusercontent.com",
]);

const SEGMENT_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,98}[A-Za-z0-9])?$/;
const PR_NUMBER_RE = /^[1-9]\d{0,7}$/;

export interface GithubSourceError {
  readonly code:
    | "invalid_url"
    | "host_not_allowed"
    | "timeout"
    | "fetch_failed"
    | "too_large"
    | "already_exists"
    | "clone_failed"
    | "path_escape";
  readonly message: string;
}

export interface ParsedGithubPrUrl {
  readonly owner: string;
  readonly repo: string;
  readonly pullNumber: number;
  readonly canonicalUrl: string;
  readonly diffUrl: string;
}

export interface ParsedGithubRepoUrl {
  readonly owner: string;
  readonly repo: string;
  readonly canonicalUrl: string;
  readonly cloneDirName: string;
}

export interface FetchedGithubPrDiff {
  readonly owner: string;
  readonly repo: string;
  readonly pullNumber: number;
  readonly canonicalUrl: string;
  readonly diff: string;
  readonly bytes: number;
}

export interface ClonedGithubRepo {
  readonly owner: string;
  readonly repo: string;
  readonly canonicalUrl: string;
  readonly relativePath: string;
  readonly alreadyPresent: boolean;
}

function validateHostAndBase(rawUrl: string): Result<URL, GithubSourceError> {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return fail({
      code: "invalid_url",
      message: "La URL de GitHub no puede estar vacía.",
    });
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return fail({
      code: "invalid_url",
      message: "La URL no tiene un formato válido. Usa https://github.com/owner/repo...",
    });
  }

  if (parsed.protocol !== "https:") {
    return fail({
      code: "invalid_url",
      message: "Solo se permiten enlaces HTTPS hacia github.com.",
    });
  }

  if (parsed.username.length > 0 || parsed.password.length > 0) {
    return fail({
      code: "invalid_url",
      message: "No se permiten credenciales embebidas en la URL.",
    });
  }

  if (parsed.port.length > 0 && parsed.port !== "443") {
    return fail({
      code: "host_not_allowed",
      message: "Solo se permite el puerto HTTPS estándar (443).",
    });
  }

  if (parsed.hostname.toLowerCase() !== "github.com") {
    return fail({
      code: "host_not_allowed",
      message: `Host no permitido ("${parsed.hostname}"). Solo se acepta github.com.`,
    });
  }

  return ok(parsed);
}

function isValidSegment(segment: string): boolean {
  return (
    SEGMENT_RE.test(segment) &&
    segment !== "." &&
    segment !== ".." &&
    !segment.includes("..")
  );
}

/**
 * Strictly parses a GitHub PR URL (`https://github.com/<owner>/<repo>/pull/<number>`)
 * and reconstructs canonical URLs from validated tokens.
 */
export function parseGithubPrUrl(rawUrl: string): Result<ParsedGithubPrUrl, GithubSourceError> {
  const base = validateHostAndBase(rawUrl);
  if (!base.ok) {
    return base;
  }

  const parts = base.value.pathname.split("/").filter((part) => part.length > 0);
  if (parts.length < 4 || parts[2] !== "pull") {
    return fail({
      code: "invalid_url",
      message:
        "Formato inválido de PR. Usa https://github.com/<owner>/<repo>/pull/<numero>.",
    });
  }

  const owner = parts[0] ?? "";
  const repo = (parts[1] ?? "").replace(/\.git$/i, "");
  const prRaw = (parts[3] ?? "").replace(/\.(?:diff|patch)$/i, "");

  if (!isValidSegment(owner) || !isValidSegment(repo) || !PR_NUMBER_RE.test(prRaw)) {
    return fail({
      code: "invalid_url",
      message: "El propietario, repositorio o número de PR contiene caracteres no válidos.",
    });
  }

  const pullNumber = Number.parseInt(prRaw, 10);
  const canonicalUrl = `https://github.com/${owner}/${repo}/pull/${pullNumber}`;
  return ok({
    owner,
    repo,
    pullNumber,
    canonicalUrl,
    diffUrl: `${canonicalUrl}.diff`,
  });
}

/**
 * Strictly parses a GitHub repository URL (`https://github.com/<owner>/<repo>` or `owner/repo`)
 * and reconstructs a safe HTTPS clone URL.
 */
export function parseGithubRepoUrl(rawInput: string): Result<ParsedGithubRepoUrl, GithubSourceError> {
  const trimmed = rawInput.trim();
  const normalized =
    /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(trimmed) && !trimmed.includes("://")
      ? `https://github.com/${trimmed}`
      : trimmed;

  const base = validateHostAndBase(normalized);
  if (!base.ok) {
    return base;
  }

  const parts = base.value.pathname.split("/").filter((part) => part.length > 0);
  if (parts.length < 2) {
    return fail({
      code: "invalid_url",
      message: "Formato inválido. Usa https://github.com/<owner>/<repo> o owner/repo.",
    });
  }

  const owner = parts[0] ?? "";
  const repo = (parts[1] ?? "").replace(/\.git$/i, "");

  if (!isValidSegment(owner) || !isValidSegment(repo)) {
    return fail({
      code: "invalid_url",
      message: "El propietario o nombre del repositorio contiene caracteres no válidos.",
    });
  }

  return ok({
    owner,
    repo,
    canonicalUrl: `https://github.com/${owner}/${repo}.git`,
    cloneDirName: `${owner}--${repo}`.toLowerCase(),
  });
}

/**
 * Fetches a public GitHub PR diff with strict redirect host allowlisting,
 * timeout, and response size cap.
 */
export async function fetchGithubPrDiff(
  rawUrl: string,
  options?: { readonly timeoutMs?: number; readonly maxBytes?: number; readonly fetchFn?: typeof fetch },
): Promise<Result<FetchedGithubPrDiff, GithubSourceError>> {
  const parsed = parseGithubPrUrl(rawUrl);
  if (!parsed.ok) {
    return parsed;
  }

  const timeoutMs = options?.timeoutMs ?? GITHUB_FETCH_TIMEOUT_MS;
  const maxBytes = options?.maxBytes ?? MAX_GITHUB_DIFF_BYTES;
  const doFetch = options?.fetchFn ?? fetch;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let currentUrl = parsed.value.diffUrl;
    let response: Response | null = null;

    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
      const target = new URL(currentUrl);
      if (target.protocol !== "https:" || !ALLOWED_DIFF_HOSTS.has(target.hostname.toLowerCase())) {
        return fail({
          code: "host_not_allowed",
          message: `Redirección bloqueada hacia host no permitido: ${target.hostname}.`,
        });
      }

      response = await doFetch(target.toString(), {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          Accept: "text/plain, text/x-diff, */*",
          "User-Agent": "devsecops-local/0.1",
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (location === null || hop === MAX_REDIRECT_HOPS) {
          return fail({
            code: "fetch_failed",
            message: "Demasiadas redirecciones al descargar el diff desde GitHub.",
          });
        }
        currentUrl = new URL(location, target).toString();
        continue;
      }
      break;
    }

    if (response === null || !response.ok) {
      const status = response?.status ?? 0;
      return fail({
        code: "fetch_failed",
        message:
          status === 404
            ? "PR no encontrado o el repositorio es privado (HTTP 404)."
            : `No se pudo obtener el diff desde GitHub (HTTP ${status}).`,
      });
    }

    const bodyBuffer = await readCappedBuffer(response, maxBytes);
    if (!bodyBuffer.ok) {
      return bodyBuffer;
    }

    const diff = bodyBuffer.value.toString("utf8");
    return ok({
      owner: parsed.value.owner,
      repo: parsed.value.repo,
      pullNumber: parsed.value.pullNumber,
      canonicalUrl: parsed.value.canonicalUrl,
      diff,
      bytes: bodyBuffer.value.byteLength,
    });
  } catch (error: unknown) {
    if (error instanceof Error && error.name === "AbortError") {
      return fail({
        code: "timeout",
        message: `Tiempo de espera agotado (${Math.round(timeoutMs / 1000)}s) al consultar GitHub.`,
      });
    }
    const message = error instanceof Error ? error.message : "Error de red inesperado";
    return fail({
      code: "fetch_failed",
      message: `Error al descargar el PR desde GitHub: ${message}`,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function readCappedBuffer(
  response: Response,
  maxBytes: number,
): Promise<Result<Buffer, GithubSourceError>> {
  const declaredLen = response.headers.get("content-length");
  if (declaredLen !== null) {
    const parsedLen = Number.parseInt(declaredLen, 10);
    if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
      return fail({
        code: "too_large",
        message: `El diff del PR excede el límite máximo de ${Math.round(maxBytes / (1024 * 1024))} MiB.`,
      });
    }
  }

  const reader = response.body?.getReader();
  if (reader === undefined) {
    const arr = Buffer.from(await response.arrayBuffer());
    if (arr.byteLength > maxBytes) {
      return fail({
        code: "too_large",
        message: `El diff del PR excede el límite máximo de ${Math.round(maxBytes / (1024 * 1024))} MiB.`,
      });
    }
    return ok(arr);
  }

  const chunks: Buffer[] = [];
  let total = 0;
  for (;;) {
    const step = await reader.read();
    if (step.done) {
      break;
    }
    total += step.value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return fail({
        code: "too_large",
        message: `El diff del PR excede el límite máximo de ${Math.round(maxBytes / (1024 * 1024))} MiB.`,
      });
    }
    chunks.push(Buffer.from(step.value));
  }

  return ok(Buffer.concat(chunks));
}

function buildSanitizedGitEnv(envDenyPrefixes: readonly string[]): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env["PATH"] ?? "/usr/bin:/bin",
    HOME: process.env["HOME"] ?? "/tmp",
    LANG: process.env["LANG"] ?? "C.UTF-8",
    LC_ALL: process.env["LC_ALL"] ?? "C.UTF-8",
    GIT_TERMINAL_PROMPT: "0",
    GIT_ASKPASS: "",
    GIT_LFS_SKIP_SMUDGE: "1",
  };

  for (const key of Object.keys(env)) {
    const upper = key.toUpperCase();
    if (envDenyPrefixes.some((prefix) => upper.startsWith(prefix.toUpperCase()))) {
      delete env[key];
    }
  }
  return env;
}

/**
 * Shallow-clones a public GitHub repository into `<workspaceRoot>/repos/<owner>--<repo>`.
 * Uses `execFile` (no shell), disables hooks/submodules/prompts, and confines path within workspaceRoot.
 */
export async function cloneGithubRepo(
  workspaceRoot: string,
  rawUrl: string,
  envDenyPrefixes: readonly string[] = [],
): Promise<Result<ClonedGithubRepo, GithubSourceError>> {
  const parsed = parseGithubRepoUrl(rawUrl);
  if (!parsed.ok) {
    return parsed;
  }

  const reposRoot = resolvePath(workspaceRoot, "repos");
  const targetDir = resolvePath(reposRoot, parsed.value.cloneDirName);
  if (!isWithin(workspaceRoot, reposRoot) || !isWithin(reposRoot, targetDir)) {
    return fail({
      code: "path_escape",
      message: "La ruta de destino escapa fuera del workspace permitido.",
    });
  }

  const relativePath = relative(workspaceRoot, targetDir).replace(/\\/g, "/");
  if (existsSync(targetDir)) {
    return ok({
      owner: parsed.value.owner,
      repo: parsed.value.repo,
      canonicalUrl: parsed.value.canonicalUrl,
      relativePath,
      alreadyPresent: true,
    });
  }

  try {
    await mkdir(reposRoot, { recursive: true });
    await execFileAsync(
      "git",
      [
        "clone",
        "--depth",
        "1",
        "--single-branch",
        "--no-recurse-submodules",
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "protocol.file.allow=never",
        "--",
        parsed.value.canonicalUrl,
        targetDir,
      ],
      {
        cwd: reposRoot,
        timeout: GITHUB_CLONE_TIMEOUT_MS,
        maxBuffer: 512 * 1024,
        env: buildSanitizedGitEnv(envDenyPrefixes),
      },
    );

    return ok({
      owner: parsed.value.owner,
      repo: parsed.value.repo,
      canonicalUrl: parsed.value.canonicalUrl,
      relativePath,
      alreadyPresent: false,
    });
  } catch (error: unknown) {
    const stderr =
      typeof error === "object" && error !== null && "stderr" in error
        ? String((error as { readonly stderr?: unknown }).stderr ?? "").trim()
        : "";
    const detail = stderr.slice(0, 240) || (error instanceof Error ? error.message : "error desconocido");
    return fail({
      code: "clone_failed",
      message: `No se pudo clonar el repositorio público: ${detail}`,
    });
  }
}
