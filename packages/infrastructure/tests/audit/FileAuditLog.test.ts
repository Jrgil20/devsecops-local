import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { AuditEntryInput } from "@devsecops/core";
import { afterEach, describe, expect, it } from "vitest";

import { FileAuditLog } from "../../src/audit/FileAuditLog.js";

const FIXED_NOW = new Date("2026-12-03T15:00:00.000Z");
const fixedClock = (): Date => FIXED_NOW;

const directories: string[] = [];

async function temporaryLogPath(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "devsecops-audit-"));
  directories.push(directory);
  return join(directory, "nested", "audit.jsonl");
}

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map(async (directory) => {
      await rm(directory, { recursive: true, force: true });
    }),
  );
});

function input(overrides: Partial<AuditEntryInput> = {}): AuditEntryInput {
  return {
    caseId: "case-01",
    tool: "checks.run",
    argsRedacted: { command: "tsc-noemit", path: "src/" },
    result: "ok",
    decision: "allow",
    ...overrides,
  };
}

describe("FileAuditLog", () => {
  it("recovers the last seq and hash from disk in a second instance", async () => {
    const filePath = await temporaryLogPath();
    const first = new FileAuditLog({ filePath, now: fixedClock });

    const firstEntry = await first.append(input());
    const secondEntry = await first.append(input({ tool: "repo.read" }));
    const second = new FileAuditLog({ filePath, now: fixedClock });
    const thirdEntry = await second.append(input({ tool: "cve.lookup" }));

    expect(firstEntry.seq).toBe(1);
    expect(firstEntry.prevHash).toBe("GENESIS");
    expect(secondEntry.seq).toBe(2);
    expect(secondEntry.prevHash).toBe(firstEntry.hash);
    expect(thirdEntry.seq).toBe(3);
    expect(thirdEntry.prevHash).toBe(secondEntry.hash);

    const lines = (await readFile(filePath, "utf8")).trimEnd().split("\n");
    expect(lines).toHaveLength(3);

    const firstLine: unknown = JSON.parse(lines[0] ?? "{}");
    expect(firstLine).toMatchObject({
      seq: 1,
      ts: "2026-12-03T15:00:00.000Z",
      case_id: "case-01",
      tool: "checks.run",
      args_redacted: { command: "tsc-noemit", path: "src/" },
      result: "ok",
      decision: "allow",
      prev_hash: "GENESIS",
    });
    expect(
      typeof firstLine === "object" && firstLine !== null && "hash" in firstLine
        ? firstLine.hash
        : undefined,
    ).toMatch(/^sha256:[0-9a-f]{64}$/);

    expect(await second.verify()).toBe(true);
    expect(await first.verify()).toBe(true);
  });

  it("accepts an empty or missing file as a valid chain", async () => {
    const filePath = await temporaryLogPath();
    const log = new FileAuditLog({ filePath, now: fixedClock });

    expect(await log.verify()).toBe(true);
  });

  it("keeps one chain when two live instances append interleaved", async () => {
    const filePath = await temporaryLogPath();
    const first = new FileAuditLog({ filePath, now: fixedClock });
    const second = new FileAuditLog({ filePath, now: fixedClock });

    const firstEntry = await first.append(input());
    const secondEntry = await second.append(input({ tool: "repo.read" }));
    const thirdEntry = await first.append(input({ tool: "cve.lookup" }));
    const fourthEntry = await second.append(input({ tool: "report.create" }));

    expect(thirdEntry.seq).toBe(3);
    expect(thirdEntry.prevHash).toBe(secondEntry.hash);
    expect(fourthEntry.seq).toBe(4);
    expect(fourthEntry.prevHash).toBe(thirdEntry.hash);
    expect(firstEntry.seq).toBe(1);
    expect(await first.verify()).toBe(true);
    expect(await second.verify()).toBe(true);
  });

  it("serializes concurrent appends from two live instances", async () => {
    const filePath = await temporaryLogPath();
    const first = new FileAuditLog({ filePath, now: fixedClock });
    const second = new FileAuditLog({ filePath, now: fixedClock });

    await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        (index % 2 === 0 ? first : second).append(input({ caseId: `case-${index}` })),
      ),
    );

    expect(await first.verify()).toBe(true);
    const lines = (await readFile(filePath, "utf8")).trimEnd().split("\n");
    expect(lines).toHaveLength(10);

    const entries = lines.map((line) => JSON.parse(line) as {
      readonly seq: number;
      readonly prev_hash: string;
      readonly hash: string;
    });
    expect(entries.map((entry) => entry.seq)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
    for (let index = 1; index < entries.length; index += 1) {
      expect(entries[index]?.prev_hash).toBe(entries[index - 1]?.hash);
    }
  });

  it("detects tampering when one character of the JSONL file changes", async () => {
    const filePath = await temporaryLogPath();
    const log = new FileAuditLog({ filePath, now: fixedClock });
    await log.append(input());
    await log.append(input({ tool: "repo.read" }));
    expect(await log.verify()).toBe(true);

    const original = await readFile(filePath, "utf8");
    const tampered = original.replace("checks.run", "checks.run!");
    expect(tampered).not.toBe(original);
    await writeFile(filePath, tampered, "utf8");

    expect(await log.verify()).toBe(false);
    expect(await new FileAuditLog({ filePath, now: fixedClock }).verify()).toBe(false);
  });

  it("detects a corrupt line appended to the JSONL file", async () => {
    const filePath = await temporaryLogPath();
    const log = new FileAuditLog({ filePath, now: fixedClock });
    await log.append(input());
    await writeFile(filePath, "{not-json}\n", { encoding: "utf8", flag: "a" });

    expect(await log.verify()).toBe(false);
  });
});
