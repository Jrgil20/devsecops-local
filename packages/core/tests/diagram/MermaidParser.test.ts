import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { parseMermaid } from "../../src/diagram/MermaidParser.js";
import type { MermaidDiagram, MermaidError } from "../../src/diagram/MermaidParser.js";

const FIXTURES = new URL("../../../../fixtures/diagrams/", import.meta.url);

function fixture(name: string): string {
  return readFileSync(new URL(name, FIXTURES), "utf8");
}

function parseOk(text: string): MermaidDiagram {
  const result = parseMermaid(text);
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error(`expected a diagram, got ${result.error.kind}: ${result.error.message}`);
  }
  return result.value;
}

function parseError(text: string): MermaidError {
  const result = parseMermaid(text);
  expect(result.ok).toBe(false);
  if (result.ok) {
    throw new Error("expected a parse error");
  }
  return result.error;
}

describe("MermaidParser fixtures", () => {
  it("parses chained links with inline labels", () => {
    const diagram = parseOk(fixture("01-links.mmd"));

    expect(diagram.direction).toBe("LR");
    expect(diagram.nodes.map((node) => node.id)).toEqual(["A", "B", "C"]);
    expect(diagram.edges).toEqual([
      { from: "A", to: "B", style: "arrow", label: "text" },
      { from: "B", to: "C", style: "arrow", label: "text2" },
    ]);
  });

  it("parses three subgraphs and their node membership", () => {
    const diagram = parseOk(fixture("02-subgraphs.mmd"));

    expect(diagram.direction).toBe("TB");
    expect(diagram.nodes.map((node) => node.id)).toEqual(["c1", "a2", "a1", "b1", "b2", "c2"]);
    expect(diagram.edges).toEqual([
      { from: "c1", to: "a2", style: "arrow" },
      { from: "a1", to: "a2", style: "arrow" },
      { from: "b1", to: "b2", style: "arrow" },
      { from: "c1", to: "c2", style: "arrow" },
    ]);
    expect(diagram.subgraphs).toEqual([
      { id: "one", title: "one", nodeIds: ["a1", "a2"] },
      { id: "two", title: "two", nodeIds: ["b1", "b2"] },
      { id: "three", title: "three", nodeIds: ["c1", "c2"] },
    ]);
  });

  it("parses an explicit subgraph id", () => {
    const diagram = parseOk(fixture("03-subgraph-id.mmd"));

    expect(diagram.subgraphs).toEqual([
      { id: "ide1", title: "one", nodeIds: ["a1", "a2"] },
    ]);
  });

  it("parses every supported node shape", () => {
    const diagram = parseOk(fixture("04-node-shapes.mmd"));

    expect(diagram.nodes).toEqual([
      {
        id: "rectangle",
        label: "This is the text in the box",
        shape: "rectangle",
        classes: [],
      },
      {
        id: "rounded",
        label: "This is the text in the box",
        shape: "rounded",
        classes: [],
      },
      {
        id: "subroutine",
        label: "This is the text in the subroutine",
        shape: "subroutine",
        classes: [],
      },
      { id: "database", label: "Database", shape: "cylinder", classes: [] },
      {
        id: "circle",
        label: "This is the text in the circle",
        shape: "circle",
        classes: [],
      },
      {
        id: "flag",
        label: "This is the text in the box",
        shape: "flag",
        classes: [],
      },
      {
        id: "diamond",
        label: "This is the text in the box",
        shape: "diamond",
        classes: [],
      },
    ]);
  });

  it("ignores style statements while keeping structure", () => {
    const diagram = parseOk(fixture("05-node-styling.mmd"));

    expect(diagram.nodes).toEqual([
      { id: "id1", label: "Start", shape: "rounded", classes: [] },
      { id: "id2", label: "Stop", shape: "rounded", classes: [] },
    ]);
    expect(diagram.edges).toEqual([{ from: "id1", to: "id2", style: "arrow" }]);
  });

  it("parses classes, ignored directives and every edge style", () => {
    const diagram = parseOk(fixture("06-layering.mmd"));

    expect(diagram.direction).toBe("LR");
    expect(diagram.nodes).toEqual([
      { id: "entity", label: "Entity", shape: "rectangle", classes: ["domain"] },
      { id: "useCase", label: "Use case", shape: "rectangle", classes: ["application"] },
      {
        id: "repository",
        label: "Repository",
        shape: "rectangle",
        classes: ["infrastructure"],
      },
    ]);
    expect(diagram.edges).toEqual([
      { from: "entity", to: "useCase", style: "arrow" },
      { from: "useCase", to: "entity", style: "arrow" },
      { from: "useCase", to: "repository", style: "dotted" },
      { from: "entity", to: "repository", style: "thick" },
    ]);
    expect(diagram.subgraphs).toEqual([
      { id: "domain", title: "Domain", nodeIds: ["entity"] },
      { id: "application", title: "Application", nodeIds: ["useCase"] },
      { id: "infrastructure", title: "Infrastructure", nodeIds: ["repository"] },
    ]);
  });
});

describe("MermaidParser directions", () => {
  it.each(["TD", "TB", "LR", "RL", "BT"] as const)("accepts direction %s", (direction) => {
    const diagram = parseOk(`flowchart ${direction}\nA --> B`);

    expect(diagram.direction).toBe(direction);
  });

  it("accepts the graph keyword", () => {
    const diagram = parseOk("graph LR\nA --> B");

    expect(diagram.direction).toBe("LR");
  });

  it("defaults to TD when the direction is omitted", () => {
    const diagram = parseOk("flowchart\nA --> B");

    expect(diagram.direction).toBe("TD");
  });

  it("rejects an unknown direction", () => {
    const error = parseError("flowchart XY\nA --> B");

    expect(error.kind).toBe("invalid_direction");
    expect(error.line).toBe(1);
  });

  it("rejects a missing header", () => {
    const error = parseError("A --> B");

    expect(error.kind).toBe("missing_header");
    expect(error.line).toBe(1);
  });

  it("rejects an empty document", () => {
    expect(parseError("").kind).toBe("missing_header");
    expect(parseError("  \n  %% only a comment\n").kind).toBe("missing_header");
  });
});

describe("MermaidParser syntax errors", () => {
  it("rejects an edge without a target", () => {
    const error = parseError("flowchart TD\nA -->");

    expect(error.kind).toBe("invalid_syntax");
    expect(error.line).toBe(2);
  });

  it("rejects a target without a source", () => {
    expect(parseError("flowchart TD\n--> B").kind).toBe("invalid_syntax");
  });

  it("rejects an unknown node delimiter", () => {
    expect(parseError("flowchart TD\nA[unclosed --> B").kind).toBe("invalid_syntax");
  });

  it("rejects two nodes without an edge", () => {
    expect(parseError("flowchart TD\nA B").kind).toBe("invalid_syntax");
  });

  it("rejects an end without a subgraph", () => {
    const error = parseError("flowchart TD\nend");

    expect(error.kind).toBe("unexpected_end");
    expect(error.line).toBe(2);
  });

  it("rejects a subgraph without end", () => {
    const error = parseError("flowchart TD\nsubgraph one\nA --> B");

    expect(error.kind).toBe("unclosed_subgraph");
    expect(error.line).toBe(2);
  });
});

describe("MermaidParser directives", () => {
  it("ignores comments, classDef, style, linkStyle and click", () => {
    const diagram = parseOk(
      [
        "flowchart LR",
        "%% A --> B",
        "classDef foo fill:#fff,stroke:#333",
        "style A fill:#eee",
        "linkStyle 0 stroke:#000",
        "click A callback",
        "A --> B",
      ].join("\n"),
    );

    expect(diagram.nodes.map((node) => node.id)).toEqual(["A", "B"]);
    expect(diagram.edges).toEqual([{ from: "A", to: "B", style: "arrow" }]);
  });

  it("applies class statements to several ids and deduplicates", () => {
    const diagram = parseOk(
      [
        "flowchart TD",
        "A --> B",
        "class A,B service",
        "class A service",
      ].join("\n"),
    );

    expect(diagram.nodes.map((node) => node.classes)).toEqual([["service"], ["service"]]);
  });

  it("keeps a class assigned before the node is declared", () => {
    const diagram = parseOk(["flowchart TD", "class A domain", "A --> B"].join("\n"));

    expect(diagram.nodes[0]?.classes).toEqual(["domain"]);
  });

  it("does not overwrite an explicit label with a later bare reference", () => {
    const diagram = parseOk(["flowchart TD", "A[Label] --> B", "B --> A"].join("\n"));

    expect(diagram.nodes).toEqual([
      { id: "A", label: "Label", shape: "rectangle", classes: [] },
      { id: "B", label: "B", shape: "rectangle", classes: [] },
    ]);
  });
});

describe("MermaidParser edge syntax", () => {
  it("parses every documented edge style and both label forms", () => {
    const diagram = parseOk(
      [
        "flowchart LR",
        "A --> B",
        "B --- C",
        "C -.-> D",
        "D ==> E",
        "E -->|yes| F",
        "F -- no --> G",
        "G ---|plain| H",
      ].join("\n"),
    );

    expect(diagram.edges).toEqual([
      { from: "A", to: "B", style: "arrow" },
      { from: "B", to: "C", style: "line" },
      { from: "C", to: "D", style: "dotted" },
      { from: "D", to: "E", style: "thick" },
      { from: "E", to: "F", style: "arrow", label: "yes" },
      { from: "F", to: "G", style: "arrow", label: "no" },
      { from: "G", to: "H", style: "line", label: "plain" },
    ]);
  });

  it("parses dotted and thick inline labels", () => {
    const diagram = parseOk(
      ["flowchart LR", "A -. async .-> B", "B == fast ==> C"].join("\n"),
    );

    expect(diagram.edges).toEqual([
      { from: "A", to: "B", style: "dotted", label: "async" },
      { from: "B", to: "C", style: "thick", label: "fast" },
    ]);
  });

  it("accepts semicolon-separated statements", () => {
    const diagram = parseOk("flowchart LR\nA-->B; B-->C");

    expect(diagram.edges).toHaveLength(2);
  });
});
