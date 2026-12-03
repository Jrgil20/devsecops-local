import { appendFile, mkdir, open, readFile, rm, stat } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { dirname } from "node:path";

import {
  AUDIT_GENESIS,
  auditPayloadOf,
  createAuditEntry,
  hashAuditPayload,
  verifyAuditEntries,
  type AuditEntry,
  type AuditEntryInput,
  type AuditPayload,
  type IAuditLog,
} from "@devsecops/core";

export interface FileAuditLogOptions {
  /** Path of the JSONL file; its parent directories are created on append. */
  readonly filePath: string;
  readonly now?: () => Date;
}

export type FileAuditLogErrorCode = "io" | "corrupt";

/**
 * Raised when the existing JSONL file cannot be read or does not verify.
 * `IAuditLog.append` has no Result channel, so the adapter rejects the write
 * instead of silently continuing a broken chain.
 */
export class FileAuditLogError extends Error {
  public readonly code: FileAuditLogErrorCode;

  constructor(code: FileAuditLogErrorCode, message: string) {
    super(message);
    this.name = "FileAuditLogError";
    this.code = code;
  }
}

type LoadResult =
  | { readonly ok: true; readonly entries: readonly AuditEntry[] }
  | { readonly ok: false; readonly code: FileAuditLogErrorCode; readonly reason: string };

const AUDIT_LINE_KEYS: ReadonlySet<string> = new Set([
  "seq",
  "ts",
  "case_id",
  "tool",
  "args_redacted",
  "result",
  "decision",
  "prev_hash",
  "hash",
]);

const AUDIT_RESULTS: ReadonlySet<string> = new Set(["ok", "blocked", "error", "timeout"]);
const AUDIT_DECISIONS: ReadonlySet<string> = new Set(["allow", "deny"]);

const LOCK_RETRY_MS = 10;
const LOCK_TIMEOUT_MS = 5_000;
const STALE_LOCK_MS = 120_000;

/**
 * Append-only JSONL audit log that persists and verifies the SHA-256 chain
 * defined in `security/audit-policy.md`.
 *
 * Every read-append-write cycle runs under an exclusive per-file lock and
 * re-reads the chain before assigning the next sequence number. Multiple
 * instances and processes therefore share one chain instead of forking it.
 * A failed append rejects with `FileAuditLogError` because the `IAuditLog`
 * port has no Result channel; callers must treat that rejection as fail-closed.
 */
export class FileAuditLog implements IAuditLog {
  readonly #filePath: string;
  readonly #lockPath: string;
  readonly #now: () => Date;
  #queue: Promise<void> = Promise.resolve();

  constructor(options: FileAuditLogOptions) {
    this.#filePath = options.filePath;
    this.#lockPath = `${options.filePath}.lock`;
    this.#now = options.now ?? ((): Date => new Date());
  }

  async append(input: AuditEntryInput): Promise<AuditEntry> {
    const task = this.#queue.then(
      async () => this.#append(input),
      async () => this.#append(input),
    );
    this.#queue = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  }

  async verify(): Promise<boolean> {
    await this.#queue;

    try {
      await mkdir(dirname(this.#filePath), { recursive: true });
      return await this.#withLock(async () => {
        const loaded = await loadChain(this.#filePath);
        return loaded.ok;
      });
    } catch {
      return false;
    }
  }

  async #append(input: AuditEntryInput): Promise<AuditEntry> {
    await mkdir(dirname(this.#filePath), { recursive: true });

    return this.#withLock(async () => {
      const loaded = await loadChain(this.#filePath);
      if (!loaded.ok) {
        throw new FileAuditLogError(loaded.code, loaded.reason);
      }

      const last = loaded.entries[loaded.entries.length - 1];
      const entry = createAuditEntry(
        input,
        (last?.seq ?? 0) + 1,
        this.#now().toISOString(),
        last?.hash ?? AUDIT_GENESIS,
      );

      await appendFile(this.#filePath, `${serializeEntry(entry)}\n`, {
        encoding: "utf8",
        mode: 0o600,
      });

      return entry;
    });
  }

  async #withLock<T>(action: () => Promise<T>): Promise<T> {
    const handle = await acquireLock(this.#lockPath);
    try {
      return await action();
    } finally {
      await releaseLock(handle, this.#lockPath);
    }
  }
}

async function acquireLock(lockPath: string): Promise<FileHandle> {
  const deadline = Date.now() + LOCK_TIMEOUT_MS;

  for (;;) {
    try {
      const handle = await open(lockPath, "wx", 0o600);
      try {
        await handle.writeFile(`${process.pid}\n`, "utf8");
        return handle;
      } catch {
        await releaseLock(handle, lockPath);
        throw new FileAuditLogError("io", "cannot write the audit log lock");
      }
    } catch (error) {
      if (error instanceof FileAuditLogError) {
        throw error;
      }
      if (!isNodeErrorCode(error, "EEXIST")) {
        throw new FileAuditLogError("io", "cannot create the audit log lock");
      }

      if (await isStaleLock(lockPath)) {
        await rm(lockPath, { force: true });
        continue;
      }
      if (Date.now() >= deadline) {
        throw new FileAuditLogError("io", "timed out waiting for the audit log lock");
      }
      await delay(LOCK_RETRY_MS);
    }
  }
}

async function releaseLock(handle: FileHandle, lockPath: string): Promise<void> {
  try {
    await handle.close();
  } catch {
    // The handle may already be closed; the lock file still must be removed.
  }
  try {
    await rm(lockPath, { force: true });
  } catch {
    // A missing lock file is already released.
  }
}

async function isStaleLock(lockPath: string): Promise<boolean> {
  let owner: number | undefined;
  try {
    const content = await readFile(lockPath, "utf8");
    const parsed = Number.parseInt(content.trim(), 10);
    if (Number.isInteger(parsed) && parsed > 0) {
      owner = parsed;
    }
  } catch (error) {
    return isNodeErrorCode(error, "ENOENT");
  }

  if (owner !== undefined) {
    if (owner === process.pid) {
      return false;
    }
    return !isProcessAlive(owner);
  }

  try {
    const info = await stat(lockPath);
    return Date.now() - info.mtimeMs > STALE_LOCK_MS;
  } catch (error) {
    return isNodeErrorCode(error, "ENOENT");
  }
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return !isNodeErrorCode(error, "ESRCH");
  }
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

function serializeEntry(entry: AuditEntry): string {
  const payload: AuditPayload = auditPayloadOf(entry);
  return JSON.stringify({ ...payload, hash: entry.hash });
}

async function loadChain(filePath: string): Promise<LoadResult> {
  let content: string;
  try {
    content = await readFile(filePath, "utf8");
  } catch (error) {
    if (isNodeErrorCode(error, "ENOENT")) {
      return { ok: true, entries: [] };
    }
    return {
      ok: false,
      code: "io",
      reason: "cannot read the audit log file",
    };
  }

  if (content.length === 0) {
    return { ok: true, entries: [] };
  }

  const lines = content.split("\n");
  if (lines[lines.length - 1] === "") {
    lines.pop();
  }

  const entries: AuditEntry[] = [];
  for (const line of lines) {
    const entry = parseAuditLine(line);
    if (entry === undefined) {
      return {
        ok: false,
        code: "corrupt",
        reason: "audit log contains a corrupt or modified line",
      };
    }
    entries.push(entry);
  }

  if (!verifyAuditEntries(entries)) {
    return {
      ok: false,
      code: "corrupt",
      reason: "audit log chain verification failed",
    };
  }

  return { ok: true, entries };
}

function parseAuditLine(line: string): AuditEntry | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return undefined;
  }

  if (!isRecord(parsed)) {
    return undefined;
  }
  if (Object.keys(parsed).some((key) => !AUDIT_LINE_KEYS.has(key))) {
    return undefined;
  }

  const seq = parsed["seq"];
  const ts = parsed["ts"];
  const caseId = parsed["case_id"];
  const tool = parsed["tool"];
  const argsRedacted = parsed["args_redacted"];
  const result = parsed["result"];
  const decision = parsed["decision"];
  const prevHash = parsed["prev_hash"];
  const hash = parsed["hash"];

  if (typeof seq !== "number" || !Number.isInteger(seq) || seq < 1) {
    return undefined;
  }
  if (typeof ts !== "string" || ts.length === 0) {
    return undefined;
  }
  if (typeof caseId !== "string" || typeof tool !== "string") {
    return undefined;
  }
  if (!isRecord(argsRedacted)) {
    return undefined;
  }
  if (typeof result !== "string" || !AUDIT_RESULTS.has(result)) {
    return undefined;
  }
  if (typeof decision !== "string" || !AUDIT_DECISIONS.has(decision)) {
    return undefined;
  }
  if (typeof prevHash !== "string" || typeof hash !== "string") {
    return undefined;
  }

  const payload: AuditPayload = {
    seq,
    ts,
    case_id: caseId,
    tool,
    args_redacted: argsRedacted,
    result: result as AuditEntry["result"],
    decision: decision as AuditEntry["decision"],
    prev_hash: prevHash,
  };

  if (hash !== hashAuditPayload(payload)) {
    return undefined;
  }

  return {
    seq,
    ts,
    caseId,
    tool,
    argsRedacted,
    result: payload.result,
    decision: payload.decision,
    prevHash,
    hash,
  };
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNodeErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { readonly code?: unknown }).code === code
  );
}
