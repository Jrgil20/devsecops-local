export interface MarkdownChunk {
  readonly id: string;
  readonly document: string;
  readonly section: string;
  readonly text: string;
}

interface Section {
  readonly heading: string | null;
  readonly title: string;
  readonly body: string;
}

const HEADING_PATTERN = /^ {0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;
const FENCE_PATTERN = /^ {0,3}(?:```|~~~)/;
const PARAGRAPH_PATTERN = /\n[ \t]*\n+/;

function slug(value: string): string {
  const normalized = value
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return normalized.length > 0 ? normalized : "section";
}

function parseSections(markdown: string): readonly Section[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const sections: Section[] = [];
  let heading: string | null = null;
  let title = "Preamble";
  let body: string[] = [];
  let inFence = false;

  const flush = (): void => {
    const text = body.join("\n").trim();
    if (text.length > 0) {
      sections.push({ heading, title, body: text });
    }
    body = [];
  };

  for (const line of lines) {
    if (FENCE_PATTERN.test(line)) {
      inFence = !inFence;
      body.push(line);
      continue;
    }

    if (!inFence) {
      const match = HEADING_PATTERN.exec(line);
      if (match) {
        flush();
        heading = line.trim();
        title = (match[2] ?? "").trim();
        body = [];
        continue;
      }
    }

    body.push(line);
  }

  flush();
  return sections;
}

function pack(units: readonly string[], separator: string, limit: number): readonly string[] {
  const pieces: string[] = [];
  let current = "";

  for (const unit of units) {
    if (unit.trim().length === 0) {
      continue;
    }

    if (current.length === 0) {
      current = unit;
    } else if (current.length + separator.length + unit.length <= limit) {
      current = `${current}${separator}${unit}`;
    } else {
      pieces.push(current);
      current = unit;
    }
  }

  if (current.length > 0) {
    pieces.push(current);
  }

  return pieces;
}

function splitLine(line: string, limit: number): readonly string[] {
  const pieces: string[] = [];
  const words = line.trim().split(/\s+/);
  let current = "";

  const pushHard = (word: string): void => {
    for (let start = 0; start < word.length; start += limit) {
      pieces.push(word.slice(start, start + limit));
    }
  };

  for (const word of words) {
    if (word.length === 0) {
      continue;
    }

    if (current.length === 0) {
      if (word.length <= limit) {
        current = word;
      } else {
        pushHard(word);
      }
      continue;
    }

    if (current.length + 1 + word.length <= limit) {
      current = `${current} ${word}`;
      continue;
    }

    pieces.push(current);
    if (word.length <= limit) {
      current = word;
    } else {
      pushHard(word);
      current = "";
    }
  }

  if (current.length > 0) {
    pieces.push(current);
  }

  return pieces;
}

function splitBlock(block: string, limit: number): readonly string[] {
  const pieces: string[] = [];
  let current = "";

  for (const line of block.split("\n")) {
    if (line.length > limit) {
      if (current.length > 0) {
        pieces.push(current);
        current = "";
      }
      pieces.push(...splitLine(line, limit));
      continue;
    }

    if (current.length === 0) {
      current = line;
    } else if (current.length + 1 + line.length <= limit) {
      current = `${current}\n${line}`;
    } else {
      pieces.push(current);
      current = line;
    }
  }

  if (current.length > 0) {
    pieces.push(current);
  }

  return pieces.filter((piece) => piece.trim().length > 0);
}

function splitText(text: string, limit: number): readonly string[] {
  const units: string[] = [];

  for (const paragraph of text.split(PARAGRAPH_PATTERN)) {
    const trimmed = paragraph.trim();
    if (trimmed.length === 0) {
      continue;
    }

    if (trimmed.length <= limit) {
      units.push(trimmed);
    } else {
      units.push(...splitBlock(trimmed, limit));
    }
  }

  return pack(units, "\n\n", limit);
}

export function chunkMarkdown(
  documentId: string,
  markdown: string,
  maxChars = 800,
): readonly MarkdownChunk[] {
  if (!Number.isFinite(maxChars) || maxChars < 1) {
    throw new RangeError("maxChars must be a positive finite number");
  }

  const limit = Math.max(1, Math.floor(maxChars));
  const chunks: MarkdownChunk[] = [];
  const slugCounts = new Map<string, number>();

  for (const section of parseSections(markdown)) {
    const baseSlug = slug(section.title);
    const occurrence = (slugCounts.get(baseSlug) ?? 0) + 1;
    slugCounts.set(baseSlug, occurrence);
    const sectionSlug = occurrence === 1 ? baseSlug : `${baseSlug}-${occurrence}`;

    const prefix = section.heading === null ? "" : `${section.heading}\n\n`;
    const bodyLimit = limit - prefix.length;
    const usePrefix = bodyLimit >= 1;
    const pieces = splitText(section.body, usePrefix ? bodyLimit : limit);

    pieces.forEach((piece, index) => {
      chunks.push({
        id: `${documentId}#${sectionSlug}#${index}`,
        document: documentId,
        section: section.title,
        text: usePrefix ? `${prefix}${piece}` : piece,
      });
    });
  }

  return chunks;
}
