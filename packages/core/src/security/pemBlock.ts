/**
 * Private-key block handling shared by detection and redaction.
 *
 * The named pattern only finds the BEGIN marker. The body is consumed token by
 * token instead of with a `BEGIN[\s\S]*END` regex, so code placed between two
 * markers stays visible to the reviewer and truncated keys are still covered.
 *
 * `SecretRedactor` in training/generate_dataset.py mirrors this logic; both are
 * checked against security/pem-redaction-cases.json.
 */
export const PRIVATE_KEY_TYPE = "private_key";

const MIN_BODY_TOKEN = 16;
/** Short last line plus the PGP checksum. */
const MAX_SHORT_TOKENS = 2;

const END_MARKER = /-----END (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/y;
const DIFF_BOUNDARY = /diff --git |@@ |\+\+\+ |--- |index [0-9a-f]+\.\./y;
const METADATA =
  /(?:Proc-Type|DEK-Info|Version|Comment|Hash|Charset|MessageID): [^\r\n\\"'`]*/y;
const BODY_TOKEN = /(?:[A-Za-z0-9+/=]|\\\/)+(?=$|[\s\\"'`,;)]|-----)/y;
/** Whitespace, escaped newlines, diff prefixes, quotes and concatenation. */
const SEPARATOR = /\\+[rnt]?|[\s"'`,.+\-#*>|]/y;

/** Returns the end offset of the key block whose BEGIN marker ends at `from`. */
export function privateKeyEnd(text: string, from: number): number {
  let cursor = from;
  let end = from;
  let shortTokens = 0;

  while (cursor < text.length) {
    const marker = matchAt(END_MARKER, text, cursor);
    if (marker !== null) {
      return cursor + marker.length;
    }
    if (text[cursor - 1] === "\n" && matchAt(DIFF_BOUNDARY, text, cursor) !== null) {
      return end;
    }
    const skipped = matchAt(METADATA, text, cursor) ?? matchAt(SEPARATOR, text, cursor);
    if (skipped !== null) {
      cursor += skipped.length;
      continue;
    }
    const token = matchAt(BODY_TOKEN, text, cursor);
    if (token === null) {
      return end;
    }
    cursor += token.length;
    if (token.length >= MIN_BODY_TOKEN) {
      end = cursor;
      shortTokens = 0;
    } else {
      shortTokens += 1;
      if (shortTokens > MAX_SHORT_TOKENS) {
        return end;
      }
    }
  }

  return end;
}

/**
 * Replaces `text[start, end)` keeping its line breaks, so line numbers in the
 * reviewed diff do not shift. Line prefixes are kept only when the span itself
 * starts on a prefixed line; elsewhere a leading `+` may belong to the secret.
 */
export function redactedLines(
  marker: string,
  text: string,
  start: number,
  end: number,
): string {
  const [, ...rest] = text.slice(start, end).split("\n");
  const lineStart = text.slice(0, start).lastIndexOf("\n") + 1;
  const prefixed = lineStart < start && /[ +-]/.test(text.charAt(lineStart));
  const prefixes = rest.map((line) =>
    prefixed ? (/^[ +-]/.exec(line)?.[0] ?? "") : "",
  );
  return [marker, ...prefixes].join("\n");
}

function matchAt(regex: RegExp, text: string, index: number): string | null {
  regex.lastIndex = index;
  return regex.exec(text)?.[0] ?? null;
}
