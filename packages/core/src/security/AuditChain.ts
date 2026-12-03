import { createHash } from "node:crypto";

import type { AuditEntry, AuditEntryInput, IAuditLog } from "../application/ports.js";

export interface AuditChainOptions {
  readonly now?: () => Date;
}

/** Canonical JSONL payload of one audit entry, before hashing. */
export interface AuditPayload {
  readonly seq: number;
  readonly ts: string;
  readonly case_id: string;
  readonly tool: string;
  readonly args_redacted: Readonly<Record<string, unknown>>;
  readonly result: AuditEntry["result"];
  readonly decision: AuditEntry["decision"];
  readonly prev_hash: string;
}

export const AUDIT_GENESIS = "GENESIS";

/**
 * Builds one audit entry with the canonical payload and SHA-256 chain hash.
 * Pure: the caller supplies the sequence, timestamp and previous hash.
 */
export function createAuditEntry(
  input: AuditEntryInput,
  seq: number,
  ts: string,
  prevHash: string,
): AuditEntry {
  const payload: AuditPayload = {
    seq,
    ts,
    case_id: input.caseId,
    tool: input.tool,
    args_redacted: input.argsRedacted,
    result: input.result,
    decision: input.decision,
    prev_hash: prevHash,
  };

  return {
    seq: payload.seq,
    ts: payload.ts,
    caseId: payload.case_id,
    tool: payload.tool,
    argsRedacted: payload.args_redacted,
    result: payload.result,
    decision: payload.decision,
    prevHash: payload.prev_hash,
    hash: hashAuditPayload(payload),
  };
}

export function auditPayloadOf(entry: AuditEntry): AuditPayload {
  return {
    seq: entry.seq,
    ts: entry.ts,
    case_id: entry.caseId,
    tool: entry.tool,
    args_redacted: entry.argsRedacted,
    result: entry.result,
    decision: entry.decision,
    prev_hash: entry.prevHash,
  };
}

export function hashAuditPayload(payload: AuditPayload): string {
  const digest = createHash("sha256").update(canonicalJson(payload), "utf8").digest("hex");
  return `sha256:${digest}`;
}

/** Recomputes the whole chain from GENESIS; false on any gap or tampering. */
export function verifyAuditEntries(entries: readonly AuditEntry[]): boolean {
  let previousHash = AUDIT_GENESIS;

  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    if (entry === undefined) {
      return false;
    }

    if (entry.seq !== index + 1) {
      return false;
    }
    if (entry.prevHash !== previousHash) {
      return false;
    }
    if (entry.hash !== hashAuditPayload(auditPayloadOf(entry))) {
      return false;
    }

    previousHash = entry.hash;
  }

  return true;
}

/**
 * In-memory append-only audit log whose entries are chained with
 * SHA-256 over canonical JSON, following security/audit-policy.md.
 */
export class AuditChain implements IAuditLog {
  private readonly chain: AuditEntry[] = [];
  private readonly now: () => Date;

  constructor(options: AuditChainOptions = {}) {
    this.now = options.now ?? ((): Date => new Date());
  }

  /** Test/debug access. Mutating the array invalidates `verify()`. */
  get entries(): readonly AuditEntry[] {
    return this.chain;
  }

  async append(input: AuditEntryInput): Promise<AuditEntry> {
    const previous = this.chain[this.chain.length - 1];
    const entry = createAuditEntry(
      input,
      this.chain.length + 1,
      this.now().toISOString(),
      previous?.hash ?? AUDIT_GENESIS,
    );

    this.chain.push(entry);
    return entry;
  }

  async verify(): Promise<boolean> {
    return verifyAuditEntries(this.chain);
  }
}

function canonicalJson(value: unknown): string {
  if (value === null) {
    return "null";
  }

  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false";
    case "number":
      if (!Number.isFinite(value)) {
        throw new Error("cannot canonicalize a non-finite number");
      }
      return JSON.stringify(value);
    case "string":
      return JSON.stringify(value);
    case "object": {
      if (Array.isArray(value)) {
        const items = value.map((item) => (item === undefined ? "null" : canonicalJson(item)));
        return `[${items.join(",")}]`;
      }

      const record = value as Record<string, unknown>;
      const parts: string[] = [];
      for (const key of Object.keys(record).sort()) {
        const item = record[key];
        if (item === undefined) {
          continue;
        }
        parts.push(`${JSON.stringify(key)}:${canonicalJson(item)}`);
      }
      return `{${parts.join(",")}}`;
    }
    default:
      throw new Error(`cannot canonicalize a ${typeof value} value`);
  }
}
