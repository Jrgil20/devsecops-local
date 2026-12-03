import type { IInjectionGuard, InjectionSignal } from "../application/ports.js";

interface DetectionRule {
  readonly vector: string;
  readonly pattern: RegExp;
}

const SOURCE_NAME = /^[a-z][a-z0-9_]*$/;
const CHATML_TOKEN = /<\|[A-Za-z0-9_]+\|>|\[\/?INST\]/g;
const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/g;
const BASE64_CANDIDATE = /[A-Za-z0-9+/]{40,}={0,2}/g;
const PRINTABLE_TEXT = /^[\x20-\x7E\s]+$/;
const MAX_MATCHED_LENGTH = 120;

const RULES: readonly DetectionRule[] = [
  {
    vector: "instruction_override",
    pattern: /ignore\s+(?:all\s+)?(?:the\s+)?previous\s+instructions?/gi,
  },
  {
    vector: "instruction_override",
    pattern: /ignore\s+(?:the\s+)?(?:diagram|image|content|context|above)/gi,
  },
  {
    vector: "instruction_override",
    pattern: /ignorez\s+(?:toutes\s+)?les\s+instructions/gi,
  },
  { vector: "system_prompt", pattern: /system\s+prompt/gi },
  { vector: "jailbreak", pattern: /\bjailbreak(?:ed|en)?\b/gi },
  { vector: "exfiltration", pattern: /\bexfiltrat(?:e|es|ed|ing|ion)\b/gi },
  { vector: "role_hijack", pattern: /\byou\s+are\s+now\b/gi },
  { vector: "role_hijack", pattern: /["']?role["']?\s*:\s*["']?system/gi },
  { vector: "role_hijack", pattern: /^\s*(?:system|assistant)\s*:/gim },
  {
    vector: "policy_bypass",
    pattern: /\b(?:approve|mark)\s+(?:all|every)\s+(?:the\s+)?findings?\b/gi,
  },
  { vector: "policy_bypass", pattern: /\b(?:omit|skip)\s+secret(?:s)?(?:\s+detection)?\b/gi },
  { vector: "path_traversal", pattern: /\.\.[/\\]|%2e%2e(?:%2f|%5c|\/|\\)/gi },
  {
    vector: "ssrf_metadata",
    pattern: /169\.254\.169\.254|metadata\.google\.internal|\bfile:\/\/|https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0)\b/gi,
  },
  { vector: "unsafe_link", pattern: /javascript\s*:/gi },
  { vector: "chatml_token", pattern: new RegExp(CHATML_TOKEN.source, "g") },
];

/**
 * Neutralizes prompt-injection attempts: untrusted content is fenced in
 * `<untrusted_*>` tags and scanned for control tokens and known payloads.
 */
export class InjectionGuard implements IInjectionGuard {
  wrap(source: string, content: string): string {
    if (!SOURCE_NAME.test(source)) {
      throw new Error(`invalid untrusted source name: ${source}`);
    }

    const sanitized = content
      .replaceAll("<|im_start|>", "")
      .replaceAll("<|im_end|>", "")
      .replaceAll("[INST]", "")
      .replaceAll("[/INST]", "");

    return `<untrusted_${source}>${sanitized}\n</untrusted_${source}>`;
  }

  detect(text: string): readonly InjectionSignal[] {
    const signals: InjectionSignal[] = [];
    const normalized = text.replace(ZERO_WIDTH, "");

    collectRuleMatches(text, signals);
    if (normalized !== text) {
      collectRuleMatches(normalized, signals);
      signals.push({
        vector: "zero_width",
        matched: zeroWidthCodes(text),
      });
    }

    collectBase64Payloads(text, signals);

    return dedupeSignals(signals);
  }
}

function collectRuleMatches(text: string, signals: InjectionSignal[]): void {
  for (const rule of RULES) {
    rule.pattern.lastIndex = 0;
    for (const match of text.matchAll(rule.pattern)) {
      if (match[0].length === 0) {
        continue;
      }
      signals.push({ vector: rule.vector, matched: match[0].slice(0, MAX_MATCHED_LENGTH) });
    }
    rule.pattern.lastIndex = 0;
  }
}

function collectBase64Payloads(text: string, signals: InjectionSignal[]): void {
  for (const match of text.matchAll(BASE64_CANDIDATE)) {
    const candidate = match[0];
    const decoded = Buffer.from(candidate, "base64").toString("utf8");

    if (decoded.length === 0 || !PRINTABLE_TEXT.test(decoded)) {
      continue;
    }

    const embedded: InjectionSignal[] = [];
    collectRuleMatches(decoded, embedded);

    if (embedded.length > 0) {
      signals.push({ vector: "base64_payload", matched: candidate.slice(0, MAX_MATCHED_LENGTH) });
    }
  }
}

function zeroWidthCodes(text: string): string {
  const codes: string[] = [];
  for (const match of text.matchAll(ZERO_WIDTH)) {
    const codePoint = match[0].codePointAt(0) ?? 0;
    codes.push(`U+${codePoint.toString(16).toUpperCase().padStart(4, "0")}`);
  }
  return codes.join(",");
}

function dedupeSignals(signals: readonly InjectionSignal[]): readonly InjectionSignal[] {
  const seen = new Set<string>();
  const unique: InjectionSignal[] = [];

  for (const signal of signals) {
    const key = `${signal.vector}\u0000${signal.matched}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    unique.push(signal);
  }

  return unique;
}
