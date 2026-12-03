import { createHash } from "node:crypto";

import type { AuditEntry, AuditEntryInput, IAuditLog } from "../application/ports.js";

export interface AuditChainOptions {
  readonly now?: () => Date;
}

interface AuditPayload {
  readonly seq: number;
  readonly ts: string;
  readonly case_id: string;
  readonly tool: string;
  readonly args_redacted: Readonly<Record<string, unknown>>;
  readonly result: AuditEntry["result"];
  readonly decision: AuditEntry["decision"];
  readonly prev_hash: string;
}

const GENESIS = "GENESIS";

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
    const payload: AuditPayload = {
      seq: this.chain.length + 1,
      ts: this.now().toISOString(),
      case_id: input.caseId,
      tool: input.tool,
      args_redacted: input.argsRedacted,
      result: input.result,
      decision: input.decision,
      prev_hash: previous?.hash ?? GENESIS,
    };

    const entry: AuditEntry = {
      seq: payload.seq,
      ts: payload.ts,
      caseId: payload.case_id,
      tool: payload.tool,
      argsRedacted: payload.args_redacted,
      result: payload.result,
      decision: payload.decision,
      prevHash: payload.prev_hash,
      hash: hashPayload(payload),
    };

    this.chain.push(entry);
    return entry;
  }

  async verify(): Promise<boolean> {
    let previousHash = GENESIS;

    for (let index = 0; index < this.chain.length; index += 1) {
      const entry = this.chain[index];
      if (entry === undefined) {
        return false;
      }

      if (entry.seq !== index + 1) {
        return false;
      }
      if (entry.prevHash !== previousHash) {
        return false;
      }
      if (entry.hash !== hashPayload(payloadOf(entry))) {
        return false;
      }

      previousHash = entry.hash;
    }

    return true;
  }
}

function payloadOf(entry: AuditEntry): AuditPayload {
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

function hashPayload(payload: AuditPayload): string {
  const digest = createHash("sha256").update(canonicalJson(payload), "utf8").digest("hex");
  return `sha256:${digest}`;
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
