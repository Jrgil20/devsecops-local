import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { parseMermaid, validateLayering } from "../../src/diagram/MermaidParser.js";
import type {
  LayerRule,
  LayerViolation,
  MermaidDiagram,
} from "../../src/diagram/MermaidParser.js";

function parseOk(text: string): MermaidDiagram {
  const result = parseMermaid(text);
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error(`expected a diagram, got ${result.error.kind}: ${result.error.message}`);
  }
  return result.value;
}

function fixture(name: string): MermaidDiagram {
  return parseOk(
    readFileSync(new URL(`../../../../fixtures/diagrams/${name}`, import.meta.url), "utf8"),
  );
}

describe("validateLayering", () => {
  it("reports forbidden edges declared by class in a fixture", () => {
    const rules: readonly LayerRule[] = [
      { from: "domain", to: ["application", "infrastructure"] },
      { from: "application", to: ["infrastructure"] },
    ];
    const violations = validateLayering(fixture("06-layering.mmd"), rules);

    expect(violations).toEqual([
      {
        from: "entity",
        to: "useCase",
        fromLayer: "domain",
        toLayer: "application",
        rule: rules[0],
      },
      {
        from: "useCase",
        to: "repository",
        fromLayer: "application",
        toLayer: "infrastructure",
        rule: rules[1],
      },
      {
        from: "entity",
        to: "repository",
        fromLayer: "domain",
        toLayer: "infrastructure",
        rule: rules[0],
      },
    ]);
  });

  it("returns an empty list when every edge is allowed", () => {
    const diagram = parseOk(
      ["flowchart TD", "entity --> useCase", "class entity domain", "class useCase application"].join(
        "\n",
      ),
    );

    expect(
      validateLayering(diagram, [{ from: "domain", to: ["infrastructure"] }]),
    ).toEqual([]);
  });

  it("resolves layers from camelCase id prefixes", () => {
    const diagram = parseOk(
      [
        "flowchart TD",
        "domainEntity --> applicationUseCase",
        "applicationUseCase --> infrastructureRepo",
        "infrastructureRepo --> domainEntity",
      ].join("\n"),
    );
    const rules: readonly LayerRule[] = [
      { from: "domain", to: ["application", "infrastructure"] },
      { from: "application", to: ["infrastructure"] },
    ];

    expect(validateLayering(diagram, rules).map((violation) => [violation.from, violation.to]))
      .toEqual([
        ["domainEntity", "applicationUseCase"],
        ["applicationUseCase", "infrastructureRepo"],
      ]);
  });

  it("resolves layers from separator-delimited id prefixes", () => {
    const diagram = parseOk(
      ["flowchart TD", "domain_entity --> application_usecase"].join("\n"),
    );

    expect(
      validateLayering(diagram, [
        { from: "domain", to: ["application"] },
      ]).map((violation: LayerViolation) => violation.toLayer),
    ).toEqual(["application"]);
  });

  it("prefers a class over an id prefix", () => {
    const diagram = parseOk(
      [
        "flowchart TD",
        "applicationService --> infrastructureRepo",
        "class applicationService domain",
      ].join("\n"),
    );

    const violations = validateLayering(diagram, [
      { from: "domain", to: ["infrastructure"] },
    ]);

    expect(violations).toHaveLength(1);
    expect(violations[0]?.fromLayer).toBe("domain");
  });

  it("ignores edges whose endpoints have no resolvable layer", () => {
    const diagram = parseOk(["flowchart TD", "unknown --> domainEntity"].join("\n"));

    expect(
      validateLayering(diagram, [{ from: "domain", to: ["infrastructure"] }]),
    ).toEqual([]);
  });

  it("keeps the declared rule object on each violation", () => {
    const diagram = parseOk(
      ["flowchart TD", "domainEntity --> infrastructureRepo"].join("\n"),
    );
    const rule: LayerRule = { from: "domain", to: ["infrastructure"] };

    const violations = validateLayering(diagram, [rule]);

    expect(violations).toHaveLength(1);
    expect(violations[0]?.rule).toBe(rule);
  });

  it("returns no violations for an empty ruleset", () => {
    const diagram = parseOk(["flowchart TD", "domainEntity --> infrastructureRepo"].join("\n"));

    expect(validateLayering(diagram, [])).toEqual([]);
  });
});
