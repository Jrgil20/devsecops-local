import { appendFile, mkdir, readFile } from "node:fs/promises";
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

/**
 * Append-only JSONL audit log that persists and verifies the SHA-256 chain
 * defined in `security/audit-policy.md`.
 *
 * The file is loaded lazily on the first append or verification. Appends are
 * serialized so two concurrent calls cannot reuse the same sequence number,
 * and every write uses the same canonical payload as the in-memory AuditChain.
 */
export class FileAuditLog implements IAuditLog {
  readonly #filePath: string;
  readonly #now: () => Date;
  #queue: Promise<void> = Promise.resolve();
  #loaded = false;
  #loadError: FileAuditLogError | undefined;
  #lastSeq = 0;
  #lastHash = AUDIT_GENESIS;

  constructor(options: FileAuditLogOptions) {
    this.#filePath = options.filePath;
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
    const loaded = await loadChain(this.#filePath);
    return loaded.ok;
  }

  async #append(input: AuditEntryInput): Promise<AuditEntry> {
    await this.#ensureLoaded();

    const entry = createAuditEntry(
      input,
      this.#lastSeq + 1,
      this.#now().toISOString(),
      this.#lastHash,
    );

    await mkdir(dirname(this.#filePath), { recursive: true });
    await appendFile(this.#filePath, `${serializeEntry(entry)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });

    this.#lastSeq = entry.seq;
    this.#lastHash = entry.hash;
    return entry;
  }

  async #ensureLoaded(): Promise<void> {
    if (this.#loaded) {
      if (this.#loadError !== undefined) {
        throw this.#loadError;
      }
      return;
    }

    const loaded = await loadChain(this.#filePath);
    this.#loaded = true;

    if (!loaded.ok) {
      const error = new FileAuditLogError(loaded.code, loaded.reason);
      this.#loadError = error;
      throw error;
    }

    const last = loaded.entries[loaded.entries.length - 1];
    this.#lastSeq = last?.seq ?? 0;
    this.#lastHash = last?.hash ?? AUDIT_GENESIS;
  }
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
