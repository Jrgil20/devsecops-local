import type { ISecretScanner, SecretMatch } from "../application/ports.js";
import { PRIVATE_KEY_TYPE, privateKeyEnd, redactedLines } from "./pemBlock.js";

export interface SecretPattern {
  readonly type: string;
  readonly regex: string;
}

export interface SecretEntropyConfig {
  readonly enabled: boolean;
  readonly minLength: number;
  readonly minEntropyBitsPerChar: number;
}

const HIGH_ENTROPY_TYPE = "high_entropy";
const ENTROPY_ALPHABET = "[A-Za-z0-9+/=_-]";

interface CompiledPattern {
  readonly type: string;
  readonly regex: RegExp;
}

/**
 * Detects and redacts secrets using the declared patterns plus a
 * Shannon-entropy heuristic for long opaque tokens.
 */
export class SecretScanner implements ISecretScanner {
  private readonly patterns: readonly CompiledPattern[];
  private readonly entropyToken: RegExp | null;
  private readonly minEntropyBitsPerChar: number;

  constructor(patterns: readonly SecretPattern[], entropy: SecretEntropyConfig) {
    this.patterns = patterns.map((pattern) => ({
      type: pattern.type,
      regex: compilePattern(pattern.regex),
    }));
    this.entropyToken = entropy.enabled
      ? new RegExp(`${ENTROPY_ALPHABET}{${entropy.minLength},}`, "g")
      : null;
    this.minEntropyBitsPerChar = entropy.minEntropyBitsPerChar;
  }

  scan(text: string): readonly SecretMatch[] {
    const patternMatches: SecretMatch[] = [];

    for (const pattern of this.patterns) {
      pattern.regex.lastIndex = 0;
      let match = pattern.regex.exec(text);
      while (match !== null) {
        if (match[0].length === 0) {
          pattern.regex.lastIndex += 1;
        } else {
          const end = match.index + match[0].length;
          patternMatches.push({
            type: pattern.type,
            start: match.index,
            end: pattern.type === PRIVATE_KEY_TYPE ? privateKeyEnd(text, end) : end,
          });
        }
        match = pattern.regex.exec(text);
      }
      pattern.regex.lastIndex = 0;
    }

    const matches = resolveOverlaps(patternMatches);

    if (this.entropyToken !== null) {
      this.entropyToken.lastIndex = 0;
      for (const token of text.matchAll(this.entropyToken)) {
        const value = token[0];
        if (shannonEntropy(value) < this.minEntropyBitsPerChar) {
          continue;
        }
        // Repository paths are long and random-looking. A candidate that
        // contains a path separator but no base64 marker (+ or =) is a path,
        // not a secret; this keeps diff headers readable for the reviewer.
        if (value.includes("/") && !/[+=]/.test(value)) {
          continue;
        }
        const candidate: SecretMatch = {
          type: HIGH_ENTROPY_TYPE,
          start: token.index,
          end: token.index + value.length,
        };
        if (!matches.some((existing) => overlaps(existing, candidate))) {
          matches.push(candidate);
        }
      }
      this.entropyToken.lastIndex = 0;
    }

    return matches.sort((left, right) => left.start - right.start);
  }

  redact(text: string): string {
    const matches = this.scan(text);
    let redacted = "";
    let cursor = 0;

    for (const match of matches) {
      redacted += text.slice(cursor, match.start);
      redacted += redactedLines(
        `[REDACTED:${match.type}]`,
        text,
        match.start,
        match.end,
      );
      cursor = match.end;
    }

    return redacted + text.slice(cursor);
  }
}

/**
 * JavaScript has no inline `(?i)` flag, so lift a leading or embedded
 * `(?i)` into the compiled flags. Scoped `(?i:...)` groups are left alone.
 */
function compilePattern(source: string): RegExp {
  if (!source.includes("(?i)")) {
    return new RegExp(source, "g");
  }
  return new RegExp(source.replaceAll("(?i)", ""), "gi");
}

function overlaps(left: SecretMatch, right: SecretMatch): boolean {
  return left.start < right.end && right.start < left.end;
}

/**
 * Keeps the leftmost, longest match on ties so a specific pattern always
 * wins over the entropy heuristic that follows it.
 */
function resolveOverlaps(matches: readonly SecretMatch[]): SecretMatch[] {
  const sorted = [...matches].sort(
    (left, right) =>
      left.start - right.start || right.end - right.start - (left.end - left.start),
  );
  const resolved: SecretMatch[] = [];

  for (const match of sorted) {
    const previous = resolved[resolved.length - 1];
    if (previous !== undefined && match.start < previous.end) {
      continue;
    }
    resolved.push(match);
  }

  return resolved;
}

function shannonEntropy(value: string): number {
  if (value.length === 0) {
    return 0;
  }

  const counts = new Map<string, number>();
  for (const character of value) {
    counts.set(character, (counts.get(character) ?? 0) + 1);
  }

  let entropy = 0;
  for (const count of counts.values()) {
    const probability = count / value.length;
    entropy -= probability * Math.log2(probability);
  }

  return entropy;
}
