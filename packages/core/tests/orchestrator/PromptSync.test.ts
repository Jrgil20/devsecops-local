import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { SYSTEM_PROMPT } from "../../src/index.js";

const promptPath = fileURLToPath(
  new URL("../../../../training/prompts/review-system-prompt.txt", import.meta.url),
);

describe("training prompt snapshot", () => {
  it("matches the orchestrator system prompt byte for byte", () => {
    const onDisk = readFileSync(promptPath, "utf8")
      .replace(/\r\n?/g, "\n")
      .trimEnd();

    expect(onDisk).toBe(SYSTEM_PROMPT);
  });
});
