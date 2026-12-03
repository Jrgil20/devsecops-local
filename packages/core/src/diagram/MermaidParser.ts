import { fail, ok } from "../shared/result.js";
import type { Result } from "../shared/result.js";

export const MERMAID_DIRECTIONS = ["TD", "TB", "LR", "RL", "BT"] as const;
export type MermaidDirection = (typeof MERMAID_DIRECTIONS)[number];

export const MERMAID_NODE_SHAPES = [
  "rectangle",
  "rounded",
  "diamond",
  "cylinder",
  "subroutine",
  "circle",
  "flag",
] as const;
export type MermaidNodeShape = (typeof MERMAID_NODE_SHAPES)[number];

export type MermaidEdgeStyle = "arrow" | "line" | "dotted" | "thick";

export interface MermaidNode {
  readonly id: string;
  readonly label: string;
  readonly shape: MermaidNodeShape;
  readonly classes: readonly string[];
}

export interface MermaidEdge {
  readonly from: string;
  readonly to: string;
  readonly style: MermaidEdgeStyle;
  readonly label?: string;
}

export interface MermaidSubgraph {
  readonly id: string;
  readonly title: string;
  readonly nodeIds: readonly string[];
}

export interface MermaidDiagram {
  readonly direction: MermaidDirection;
  readonly nodes: readonly MermaidNode[];
  readonly edges: readonly MermaidEdge[];
  readonly subgraphs: readonly MermaidSubgraph[];
}

export type MermaidErrorKind =
  | "missing_header"
  | "invalid_direction"
  | "invalid_syntax"
  | "unexpected_end"
  | "unclosed_subgraph";

export interface MermaidError {
  readonly kind: MermaidErrorKind;
  readonly message: string;
  readonly line: number;
}

/**
 * A rule declares a forbidden dependency direction: an edge from a node in
 * layer `from` to a node in any layer listed in `to` is a violation.
 */
export interface LayerRule {
  readonly from: string;
  readonly to: readonly string[];
}

export interface LayerViolation {
  readonly from: string;
  readonly to: string;
  readonly fromLayer: string;
  readonly toLayer: string;
  readonly rule: LayerRule;
}

interface MutableNode {
  readonly id: string;
  label: string;
  shape: MermaidNodeShape;
  readonly classes: string[];
}

interface MutableSubgraph {
  readonly id: string;
  readonly title: string;
  readonly nodeIds: string[];
}

interface OpenSubgraph {
  readonly subgraph: MutableSubgraph;
  readonly line: number;
}

interface ParseContext {
  readonly nodes: Map<string, MutableNode>;
  readonly nodeOrder: string[];
  readonly pendingClasses: Map<string, string[]>;
  readonly edges: MermaidEdge[];
  readonly subgraphs: MutableSubgraph[];
  readonly openSubgraphs: OpenSubgraph[];
}

type Token =
  | { readonly kind: "node"; readonly text: string }
  | { readonly kind: "edge"; readonly style: MermaidEdgeStyle; readonly label?: string };

interface EdgeMatch {
  readonly style: MermaidEdgeStyle;
  readonly length: number;
  readonly label?: string;
}

interface ParsedShape {
  readonly shape: MermaidNodeShape;
  readonly label: string;
}

interface SplitLabel {
  readonly nodeText: string;
  readonly label?: string;
}

const NODE_ID = /^[A-Za-z_][A-Za-z0-9_]*/;
const NODE_ID_EXACT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const CLASS_NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/;

/**
 * Parses the Mermaid flowchart subset used to feed architecture analysis:
 * nodes, edges, classes and subgraphs. Text is the primary diagram input
 * because it avoids OCR/VLM transcription errors.
 */
export function parseMermaid(text: string): Result<MermaidDiagram, MermaidError> {
  const context: ParseContext = {
    nodes: new Map<string, MutableNode>(),
    nodeOrder: [],
    pendingClasses: new Map<string, string[]>(),
    edges: [],
    subgraphs: [],
    openSubgraphs: [],
  };
  let direction: MermaidDirection | null = null;

  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const rawLine = lines[index] ?? "";
    const line = index + 1;
    const statementLine = stripComment(rawLine);

    for (const statement of splitStatements(statementLine)) {
      const trimmed = statement.trim();
      if (trimmed.length === 0) {
        continue;
      }

      if (direction === null) {
        const header = parseHeader(trimmed, line);
        if (!header.ok) {
          return fail(header.error);
        }
        direction = header.value;
        continue;
      }

      const error = parseBodyStatement(context, trimmed, line);
      if (error !== null) {
        return fail(error);
      }
    }
  }

  if (direction === null) {
    return fail({
      kind: "missing_header",
      message: "expected a flowchart or graph header",
      line: 1,
    });
  }

  const open = context.openSubgraphs[context.openSubgraphs.length - 1];
  if (open !== undefined) {
    return fail({
      kind: "unclosed_subgraph",
      message: `subgraph "${open.subgraph.title}" is missing its end statement`,
      line: open.line,
    });
  }

  const nodes: MermaidNode[] = [];
  for (const id of context.nodeOrder) {
    const node = context.nodes.get(id);
    if (node !== undefined) {
      nodes.push({
        id: node.id,
        label: node.label,
        shape: node.shape,
        classes: [...node.classes],
      });
    }
  }

  return ok({
    direction,
    nodes,
    edges: context.edges,
    subgraphs: context.subgraphs,
  });
}

/**
 * Resolves each node to a layer using its classes first (when a class names a
 * declared layer), then an id prefix such as `domainEntity` or
 * `infrastructure_repository`. Rules are forbidden directions, so an edge is
 * reported only when the exact pair is declared in a rule.
 */
export function validateLayering(
  diagram: MermaidDiagram,
  rules: readonly LayerRule[],
): readonly LayerViolation[] {
  const knownLayers = new Set<string>();
  for (const rule of rules) {
    knownLayers.add(rule.from);
    for (const layer of rule.to) {
      knownLayers.add(layer);
    }
  }

  const prefixes = [...knownLayers].sort(
    (left, right) => right.length - left.length || left.localeCompare(right),
  );
  const nodesById = new Map(diagram.nodes.map((node) => [node.id, node]));
  const violations: LayerViolation[] = [];

  for (const edge of diagram.edges) {
    const fromNode = nodesById.get(edge.from);
    const toNode = nodesById.get(edge.to);
    if (fromNode === undefined || toNode === undefined) {
      continue;
    }

    const fromLayer = resolveLayer(fromNode, knownLayers, prefixes);
    const toLayer = resolveLayer(toNode, knownLayers, prefixes);
    if (fromLayer === null || toLayer === null) {
      continue;
    }

    for (const rule of rules) {
      if (rule.from === fromLayer && rule.to.includes(toLayer)) {
        violations.push({
          from: edge.from,
          to: edge.to,
          fromLayer,
          toLayer,
          rule,
        });
      }
    }
  }

  return violations;
}

function resolveLayer(
  node: MermaidNode,
  knownLayers: ReadonlySet<string>,
  prefixes: readonly string[],
): string | null {
  for (const className of node.classes) {
    if (knownLayers.has(className)) {
      return className;
    }
  }

  for (const prefix of prefixes) {
    if (matchesIdPrefix(node.id, prefix)) {
      return prefix;
    }
  }

  return null;
}

function matchesIdPrefix(id: string, prefix: string): boolean {
  if (id === prefix) {
    return true;
  }
  if (!id.startsWith(prefix)) {
    return false;
  }

  const next = id.charAt(prefix.length);
  return (
    next === "-" ||
    next === "_" ||
    next === "." ||
    next === "/" ||
    next === ":" ||
    (next >= "A" && next <= "Z")
  );
}

function parseHeader(statement: string, line: number): Result<MermaidDirection, MermaidError> {
  const match = /^(flowchart|graph)(?:\s+([A-Za-z]+))?$/.exec(statement);
  if (match === null) {
    return fail({
      kind: "missing_header",
      message: "expected a flowchart or graph header before any statement",
      line,
    });
  }

  const token = match[2];
  if (token === undefined) {
    return ok("TD");
  }
  if (isDirection(token)) {
    return ok(token);
  }

  return fail({
    kind: "invalid_direction",
    message: `unsupported direction "${token}"`,
    line,
  });
}

function isDirection(value: string): value is MermaidDirection {
  switch (value) {
    case "TD":
    case "TB":
    case "LR":
    case "RL":
    case "BT":
      return true;
    default:
      return false;
  }
}

function parseBodyStatement(
  context: ParseContext,
  statement: string,
  line: number,
): MermaidError | null {
  const keyword = /^([A-Za-z]+)(?:\s|$)/.exec(statement)?.[1]?.toLowerCase();

  switch (keyword) {
    case "classdef":
    case "style":
    case "linkstyle":
    case "click":
    case "direction":
      return null;

    case "class":
      return parseClassStatement(context, statement, line);

    case "subgraph":
      return parseSubgraphStatement(context, statement, line);

    case "end": {
      if (statement.toLowerCase() !== "end") {
        return syntaxError(line, `unexpected statement "${statement}"`);
      }
      if (context.openSubgraphs.pop() === undefined) {
        return {
          kind: "unexpected_end",
          message: "end found without an open subgraph",
          line,
        };
      }
      return null;
    }

    default:
      return parseGraphStatement(context, statement, line);
  }
}

function parseClassStatement(
  context: ParseContext,
  statement: string,
  line: number,
): MermaidError | null {
  const body = statement.slice("class".length).trim();
  const match = /^(.*?)\s+([A-Za-z_][A-Za-z0-9_-]*)$/.exec(body);
  if (match === null) {
    return syntaxError(line, `expected "class <nodeIds> <layerName>"`);
  }

  const idsPart = match[1];
  const className = match[2];
  if (idsPart === undefined || className === undefined || !CLASS_NAME.test(className)) {
    return syntaxError(line, `invalid class statement "${statement}"`);
  }

  const ids = idsPart
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id.length > 0);
  if (ids.length === 0) {
    return syntaxError(line, `class statement has no node ids`);
  }

  for (const id of ids) {
    if (!NODE_ID_EXACT.test(id)) {
      return syntaxError(line, `invalid node id "${id}" in class statement`);
    }
    applyClass(context, id, className);
  }

  return null;
}

function parseSubgraphStatement(
  context: ParseContext,
  statement: string,
  line: number,
): MermaidError | null {
  const body = statement.slice("subgraph".length).trim();
  if (body.length === 0) {
    return syntaxError(line, "subgraph requires an id or title");
  }

  const header = parseSubgraphHeader(body);
  if (header === null) {
    return syntaxError(line, `invalid subgraph header "${body}"`);
  }

  const subgraph: MutableSubgraph = {
    id: header.id,
    title: header.title,
    nodeIds: [],
  };
  context.subgraphs.push(subgraph);
  context.openSubgraphs.push({ subgraph, line });
  return null;
}

function parseSubgraphHeader(body: string): { readonly id: string; readonly title: string } | null {
  const explicit = /^([A-Za-z_][A-Za-z0-9_]*)\s*\[\s*(.*?)\s*\]$/.exec(body);
  if (explicit !== null) {
    const id = explicit[1];
    const rawTitle = explicit[2];
    if (id === undefined || rawTitle === undefined) {
      return null;
    }
    const title = unquote(rawTitle);
    return title.length === 0 ? null : { id, title };
  }

  const quoted = /^["'](.*)["']$/.exec(body);
  if (quoted !== null) {
    const title = quoted[1];
    if (title === undefined || title.length === 0) {
      return null;
    }
    return { id: title, title };
  }

  if (body.startsWith("[") || body.startsWith("{")) {
    return null;
  }
  return { id: body, title: body };
}

function parseGraphStatement(
  context: ParseContext,
  statement: string,
  line: number,
): MermaidError | null {
  const tokenized = tokenize(statement, line);
  if (!tokenized.ok) {
    return tokenized.error;
  }

  const tokens = tokenized.value;
  if (tokens.length === 0) {
    return null;
  }

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === undefined) {
      return syntaxError(line, "empty token");
    }
    const expected = index % 2 === 0 ? "node" : "edge";
    if (token.kind !== expected) {
      return syntaxError(line, `expected a ${expected} token`);
    }
  }

  const first = tokens[0];
  if (first === undefined || first.kind !== "node") {
    return syntaxError(line, "expected a node");
  }
  if (tokens.length === 1) {
    const single = parseNodeChunk(context, first.text, line);
    return single.ok ? null : single.error;
  }

  let left = first.text;
  for (let index = 1; index < tokens.length; index += 2) {
    const edge = tokens[index];
    const right = tokens[index + 1];
    if (edge === undefined || edge.kind !== "edge") {
      return syntaxError(line, "expected an edge");
    }
    if (right === undefined || right.kind !== "node") {
      return syntaxError(line, "expected a target node after the edge");
    }

    const from = parseNodeChunk(context, left, line);
    if (!from.ok) {
      return from.error;
    }

    const split = splitLeadingLabel(right.text, line);
    if (!split.ok) {
      return split.error;
    }

    const to = parseNodeChunk(context, split.value.nodeText, line);
    if (!to.ok) {
      return to.error;
    }

    const label = split.value.label ?? edge.label;
    context.edges.push(
      label === undefined
        ? { from: from.value.id, to: to.value.id, style: edge.style }
        : { from: from.value.id, to: to.value.id, style: edge.style, label },
    );
    left = split.value.nodeText;
  }

  return null;
}

function tokenize(statement: string, line: number): Result<readonly Token[], MermaidError> {
  const tokens: Token[] = [];
  let chunk = "";
  let depth = 0;
  let quote: '"' | "'" | null = null;

  const flush = (): void => {
    const text = chunk.trim();
    if (text.length > 0) {
      tokens.push({ kind: "node", text });
    }
    chunk = "";
  };

  for (let index = 0; index < statement.length; index += 1) {
    const character = statement.charAt(index);

    if (quote !== null) {
      chunk += character;
      if (character === quote && statement.charAt(index - 1) !== "\\") {
        quote = null;
      }
      continue;
    }

    if (character === '"' || character === "'") {
      quote = character;
      chunk += character;
      continue;
    }

    if (depth > 0) {
      chunk += character;
      if (character === "[" || character === "(" || character === "{") {
        depth += 1;
      } else if (character === "]" || character === ")" || character === "}") {
        depth -= 1;
      }
      continue;
    }

    if (character === "[" || character === "(" || character === "{") {
      depth = 1;
      chunk += character;
      continue;
    }

    if (character === "-" || character === "=") {
      const edge = matchEdgeOperator(statement.slice(index));
      if (edge === null) {
        return fail(syntaxError(line, `unrecognized edge syntax near "${statement.slice(index)}"`));
      }
      flush();
      tokens.push(
        edge.label === undefined
          ? { kind: "edge", style: edge.style }
          : { kind: "edge", style: edge.style, label: edge.label },
      );
      index += edge.length - 1;
      continue;
    }

    chunk += character;
  }

  flush();
  return ok(tokens);
}

function matchEdgeOperator(rest: string): EdgeMatch | null {
  if (rest.startsWith("-.->")) {
    return { style: "dotted", length: 4 };
  }
  const dotted = /^-\.(.+?)\.->/.exec(rest);
  if (dotted !== null) {
    const label = dotted[1];
    if (label !== undefined) {
      return { style: "dotted", length: dotted[0].length, label: unquote(label.trim()) };
    }
  }

  if (rest.startsWith("==>")) {
    return { style: "thick", length: 3 };
  }
  const thick = /^==(.+?)==>/.exec(rest);
  if (thick !== null) {
    const label = thick[1];
    if (label !== undefined) {
      return { style: "thick", length: thick[0].length, label: unquote(label.trim()) };
    }
  }

  if (rest.startsWith("-->")) {
    return { style: "arrow", length: 3 };
  }
  const arrow = /^--(.+?)-->/.exec(rest);
  if (arrow !== null) {
    const label = arrow[1];
    if (label !== undefined) {
      return { style: "arrow", length: arrow[0].length, label: unquote(label.trim()) };
    }
  }

  if (rest.startsWith("---")) {
    return { style: "line", length: 3 };
  }

  return null;
}

function splitLeadingLabel(text: string, line: number): Result<SplitLabel, MermaidError> {
  if (!text.startsWith("|")) {
    return ok({ nodeText: text });
  }

  let quote: '"' | "'" | null = null;
  for (let index = 1; index < text.length; index += 1) {
    const character = text.charAt(index);
    if (quote !== null) {
      if (character === quote && text.charAt(index - 1) !== "\\") {
        quote = null;
      }
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === "|") {
      const label = unquote(text.slice(1, index).trim());
      const nodeText = text.slice(index + 1).trim();
      return ok(label.length === 0 ? { nodeText } : { nodeText, label });
    }
  }

  return fail(syntaxError(line, "unterminated edge label"));
}

function parseNodeChunk(
  context: ParseContext,
  chunk: string,
  line: number,
): Result<MutableNode, MermaidError> {
  const match = NODE_ID.exec(chunk);
  if (match === null) {
    return fail(syntaxError(line, `expected a node id near "${chunk}"`));
  }

  const id = match[0];
  const node = ensureNode(context, id);
  const rest = chunk.slice(id.length).trim();
  if (rest.length === 0) {
    return ok(node);
  }

  const parsed = parseShape(rest);
  if (parsed === null) {
    return fail(syntaxError(line, `unsupported node syntax "${chunk}"`));
  }

  node.label = parsed.label;
  node.shape = parsed.shape;
  return ok(node);
}

function parseShape(value: string): ParsedShape | null {
  if (value.startsWith("[(") && value.endsWith(")]")) {
    return { shape: "cylinder", label: innerLabel(value, 2, 2) };
  }
  if (value.startsWith("[[") && value.endsWith("]]")) {
    return { shape: "subroutine", label: innerLabel(value, 2, 2) };
  }
  if (value.startsWith("((") && value.endsWith("))")) {
    return { shape: "circle", label: innerLabel(value, 2, 2) };
  }
  if (value.startsWith("[") && value.endsWith("]")) {
    return { shape: "rectangle", label: innerLabel(value, 1, 1) };
  }
  if (value.startsWith("(") && value.endsWith(")")) {
    return { shape: "rounded", label: innerLabel(value, 1, 1) };
  }
  if (value.startsWith("{") && value.endsWith("}")) {
    return { shape: "diamond", label: innerLabel(value, 1, 1) };
  }
  if (value.startsWith(">") && value.endsWith("]")) {
    return { shape: "flag", label: innerLabel(value, 1, 1) };
  }
  return null;
}

function innerLabel(value: string, prefix: number, suffix: number): string {
  return unquote(value.slice(prefix, value.length - suffix).trim());
}

function ensureNode(context: ParseContext, id: string): MutableNode {
  let node = context.nodes.get(id);
  if (node === undefined) {
    node = { id, label: id, shape: "rectangle", classes: [] };
    context.nodes.set(id, node);
    context.nodeOrder.push(id);

    const pending = context.pendingClasses.get(id);
    if (pending !== undefined) {
      node.classes.push(...pending);
      context.pendingClasses.delete(id);
    }
  }

  for (const open of context.openSubgraphs) {
    if (!open.subgraph.nodeIds.includes(id)) {
      open.subgraph.nodeIds.push(id);
    }
  }

  return node;
}

function applyClass(context: ParseContext, id: string, className: string): void {
  const node = context.nodes.get(id);
  if (node !== undefined) {
    if (!node.classes.includes(className)) {
      node.classes.push(className);
    }
    return;
  }

  const pending = context.pendingClasses.get(id) ?? [];
  if (!pending.includes(className)) {
    pending.push(className);
  }
  context.pendingClasses.set(id, pending);
}

function unquote(value: string): string {
  if (value.length < 2) {
    return value;
  }
  const first = value.charAt(0);
  const last = value.charAt(value.length - 1);
  if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
    return value.slice(1, -1);
  }
  return value;
}

function stripComment(line: string): string {
  let quote: '"' | "'" | null = null;
  let depth = 0;

  for (let index = 0; index < line.length - 1; index += 1) {
    const character = line.charAt(index);

    if (quote !== null) {
      if (character === quote && line.charAt(index - 1) !== "\\") {
        quote = null;
      }
      continue;
    }

    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === "[" || character === "(" || character === "{") {
      depth += 1;
      continue;
    }
    if (character === "]" || character === ")" || character === "}") {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (depth === 0 && character === "%" && line.charAt(index + 1) === "%") {
      return line.slice(0, index);
    }
  }

  return line;
}

function splitStatements(line: string): readonly string[] {
  const statements: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  let depth = 0;

  for (let index = 0; index < line.length; index += 1) {
    const character = line.charAt(index);

    if (quote !== null) {
      current += character;
      if (character === quote && line.charAt(index - 1) !== "\\") {
        quote = null;
      }
      continue;
    }

    if (character === '"' || character === "'") {
      quote = character;
      current += character;
      continue;
    }

    if (depth > 0) {
      current += character;
      if (character === "[" || character === "(" || character === "{") {
        depth += 1;
      } else if (character === "]" || character === ")" || character === "}") {
        depth -= 1;
      }
      continue;
    }

    if (character === "[" || character === "(" || character === "{") {
      depth = 1;
      current += character;
      continue;
    }

    if (character === ";") {
      statements.push(current);
      current = "";
      continue;
    }

    current += character;
  }

  statements.push(current);
  return statements;
}

function syntaxError(line: number, message: string): MermaidError {
  return { kind: "invalid_syntax", message, line };
}
