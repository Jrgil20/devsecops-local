import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { SecretScanner } from "../../src/security/SecretScanner.js";

interface PatternConfig {
  readonly type: string;
  readonly regex: string;
}

interface EntropyConfigJson {
  readonly enabled: boolean;
  readonly min_length: number;
  readonly min_entropy_bits_per_char: number;
}

interface SecretPatternsFile {
  readonly patterns: readonly PatternConfig[];
  readonly entropy: EntropyConfigJson;
}

function loadConfig(): SecretPatternsFile {
  const raw: unknown = JSON.parse(
    readFileSync(new URL("../../../../security/secret-patterns.json", import.meta.url), "utf8"),
  );
  return raw as SecretPatternsFile;
}

const config = loadConfig();

const scanner = new SecretScanner(config.patterns, {
  enabled: config.entropy.enabled,
  minLength: config.entropy.min_length,
  minEntropyBitsPerChar: config.entropy.min_entropy_bits_per_char,
});

interface PemCase {
  readonly name: string;
  readonly input: string;
  readonly expected: string;
  readonly secrets: readonly string[];
}

const pemCases = JSON.parse(
  readFileSync(new URL("../../../../security/pem-redaction-cases.json", import.meta.url), "utf8"),
) as readonly PemCase[];

const SAMPLES: Readonly<Record<string, string>> = {
  aws_access_key: "AKIAIOSFODNN7EXAMPLE",
  aws_secret_key: "aws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
  github_pat: "ghp_1234567890abcdefghijklmnopqrstuvwxyz",
  openai_key: "sk-abcdefghijklmnopqrstuvwxyz012345",
  anthropic_key: "sk-ant-api03-abcdefghijklmnopqrstuvwxyz",
  google_api_key: "AIzaSyA1234567890abcdefghijklmnopqrstuv",
  slack_token: "xoxb-123456789012-abcdefghij",
  private_key: "-----BEGIN RSA PRIVATE KEY-----",
  jwt: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U",
  generic_bearer: "Authorization: Bearer abcdefghijklmnopqrstuvwxyz.123456",
};

function sample(type: string): string {
  const value = SAMPLES[type];
  if (value === undefined) {
    throw new Error(`missing sample for pattern ${type}`);
  }
  return value;
}

const HIGH_ENTROPY_TOKEN = "Zx9Qm2Lp7Rv4Kt8Wn3Bc6Hd1Gs5Jf0YaEeIuO";

describe("SecretScanner", () => {
  it("loads the ten declared patterns", () => {
    expect(config.patterns).toHaveLength(10);
  });

  it.each(config.patterns.map((pattern) => pattern.type))("redacts %s without leaking it", (type) => {
    const secret = sample(type);
    const matches = scanner.scan(secret);
    const own = matches.filter((match) => match.type === type);

    expect(own.length).toBeGreaterThan(0);
    for (const match of matches) {
      expect(match.start).toBeLessThan(match.end);
    }

    const redacted = scanner.redact(secret);

    expect(redacted).toContain(`[REDACTED:${type}]`);
    expect(redacted).not.toContain(secret);
  });

  it.each(pemCases)("handles private keys: $name", ({ input, expected, secrets }) => {
    const redacted = scanner.redact(input);

    expect(redacted).toBe(expected);
    expect(redacted.split("\n")).toHaveLength(input.split("\n").length);
    for (const secret of secrets) {
      expect(redacted).not.toContain(secret);
    }
  });

  it("leaves no body line visible in random private keys", () => {
    for (let round = 0; round < 200; round += 1) {
      const body = randomBytes(1190).toString("base64").match(/.{1,64}/g) ?? [];
      const pem = ["-----BEGIN PRIVATE KEY-----", ...body, "-----END PRIVATE KEY-----"];

      expect(scanner.redact(pem.join("\n"))).toBe(
        `[REDACTED:private_key]${"\n".repeat(pem.length - 1)}`,
      );
      expect(scanner.redact(pem.map((line) => `+${line}`).join("\n"))).toBe(
        `+[REDACTED:private_key]${"\n+".repeat(pem.length - 1)}`,
      );
    }
  });

  it("scans long separator runs after a key marker in linear time", () => {
    const marker = "-----BEGIN PRIVATE KEY-----";
    const tail = "\\".repeat(200_000);

    expect(scanner.redact(marker + tail)).toBe(`[REDACTED:private_key]${tail}`);
  }, 2_000);

  it("redacts labeled AWS secret keys in assignment, YAML and JSON forms", () => {
    const value = "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY";
    const samples = [
      `aws_secret_access_key = ${value}`,
      `aws_secret_access_key: ${value}`,
      `"aws_secret_access_key": "${value}"`,
    ];

    for (const text of samples) {
      const redacted = scanner.redact(text);

      expect(redacted).toContain("[REDACTED:aws_secret_key]");
      expect(redacted).not.toContain(value);
    }
  });

  it("detects a long high-entropy token", () => {
    const matches = scanner.scan(HIGH_ENTROPY_TOKEN);

    expect(matches).toEqual([{ type: "high_entropy", start: 0, end: HIGH_ENTROPY_TOKEN.length }]);
    expect(scanner.redact(HIGH_ENTROPY_TOKEN)).toBe("[REDACTED:high_entropy]");
  });

  it("keeps repository paths out of the entropy heuristic", () => {
    const path = "packages/core/src/domain/review/ReviewPolicy.ts";
    const diffHeader = `diff --git a/${path} b/${path}`;

    expect(scanner.scan(diffHeader)).toEqual([]);
    expect(scanner.redact(diffHeader)).toBe(diffHeader);
  });

  it("still detects base64-shaped tokens with plus and padding", () => {
    const token = "Zx9Qm2Lp7Rv4Kt8Wn3Bc6Hd1Gs5Jf0YaEeIuO+Qw==";

    expect(scanner.redact(`value: ${token}`)).toBe("value: [REDACTED:high_entropy]");
  });

  it("ignores long low-entropy and short strings", () => {
    const lowEntropy = "ab".repeat(16);
    const shortToken = "Zx9Qm2Lp7";

    expect(scanner.scan(lowEntropy)).toEqual([]);
    expect(scanner.redact(lowEntropy)).toBe(lowEntropy);
    expect(scanner.scan(shortToken)).toEqual([]);
  });

  it("can disable entropy detection", () => {
    const withoutEntropy = new SecretScanner(config.patterns, {
      enabled: false,
      minLength: config.entropy.min_length,
      minEntropyBitsPerChar: config.entropy.min_entropy_bits_per_char,
    });

    expect(withoutEntropy.scan(HIGH_ENTROPY_TOKEN)).toEqual([]);
  });

  it("redacts several secrets while keeping the surrounding text", () => {
    const text = `before ${sample("github_pat")} middle ${sample("aws_access_key")} after`;
    const redacted = scanner.redact(text);

    expect(redacted.startsWith("before ")).toBe(true);
    expect(redacted.endsWith(" after")).toBe(true);
    expect(redacted).toContain("[REDACTED:github_pat]");
    expect(redacted).toContain("[REDACTED:aws_access_key]");
    expect(redacted).not.toContain(sample("github_pat"));
    expect(redacted).not.toContain(sample("aws_access_key"));
  });

  it("leaves plain prose untouched", () => {
    const text = "The quick brown fox jumps over the lazy dog.";

    expect(scanner.scan(text)).toEqual([]);
    expect(scanner.redact(text)).toBe(text);
  });
});
