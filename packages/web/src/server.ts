import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join, resolve as resolvePath } from "node:path";
import { fileURLToPath } from "node:url";

import type { ReviewImage } from "@devsecops/core";

import { buildDsoError } from "./errors.js";
import { exportReportJson, exportReportMarkdown } from "./minimizer/OutputMinimizer.js";
import type { ReviewWorkspaceService } from "./service/ReviewWorkspaceService.js";
import type { ReviewProgressEvent } from "./types.js";

export const DEFAULT_HOST = "127.0.0.1";
export const DEFAULT_PORT = 8091;
export const MAX_BODY_BYTES = 10 * 1024 * 1024; // 10 MiB

const CONTENT_SECURITY_POLICY =
  "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

export interface WebServerOptions {
  readonly service: ReviewWorkspaceService;
  readonly host?: string;
  readonly port?: number;
  readonly publicDir?: string;
}

export interface RunningWebServer {
  readonly server: Server;
  readonly host: string;
  readonly port: number;
  readonly url: string;
  close(): Promise<void>;
}

const PACKAGE_ROOT = resolvePath(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_PUBLIC_DIR = join(PACKAGE_ROOT, "public");

export function assertLoopbackHost(host: string): void {
  if (host !== "127.0.0.1") {
    throw new Error(
      `Refusing to bind to "${host}": DevSecOps Local must bind strictly to 127.0.0.1.`,
    );
  }
}

export function createWebServer(options: WebServerOptions): Server {
  const host = options.host ?? DEFAULT_HOST;
  assertLoopbackHost(host);

  const publicDir = resolvePath(options.publicDir ?? DEFAULT_PUBLIC_DIR);
  const service = options.service;

  return createServer((req, res) => {
    void handleRequest(req, res, service, publicDir).catch((error: unknown) => {
      if (!res.headersSent) {
        const message =
          error instanceof Error
            ? error.message
            : "Ocurrió un fallo inesperado procesando la solicitud local.";
        sendDsoError(res, 500, "internal_error", message);
      } else if (!res.writableEnded) {
        res.end();
      }
    });
  });
}

export async function startWebServer(
  options: WebServerOptions,
): Promise<RunningWebServer> {
  const host = options.host ?? DEFAULT_HOST;
  assertLoopbackHost(host);

  const requestedPort = options.port ?? DEFAULT_PORT;
  await options.service.init();

  const server = createWebServer(options);

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(requestedPort, host, () => {
      server.off("error", reject);
      resolve();
    });
  });

  const address = server.address() as AddressInfo | null;
  const boundPort = address?.port ?? requestedPort;

  return {
    server,
    host,
    port: boundPort,
    url: `http://${host}:${boundPort}`,
    close(): Promise<void> {
      return new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err !== undefined) {
            reject(err);
            return;
          }
          resolve();
        });
      });
    },
  };
}

function applySecurityHeaders(res: ServerResponse): void {
  res.setHeader("Content-Security-Policy", CONTENT_SECURITY_POLICY);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  applySecurityHeaders(res);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function sendDsoError(
  res: ServerResponse,
  status: number,
  slug: string,
  message: string,
  hintOverride?: string,
): void {
  sendJson(res, status, buildDsoError(slug, message, hintOverride));
}

function sendText(
  res: ServerResponse,
  status: number,
  contentType: string,
  body: string,
): void {
  applySecurityHeaders(res);
  res.statusCode = status;
  res.setHeader("Content-Type", contentType);
  res.end(body);
}

async function serveStatic(
  res: ServerResponse,
  publicDir: string,
  fileName: string,
  contentType: string,
): Promise<void> {
  try {
    const content = await readFile(join(publicDir, fileName), "utf8");
    sendText(res, 200, contentType, content);
  } catch {
    sendDsoError(
      res,
      404,
      "static_asset_not_found",
      `Recurso estático no encontrado: ${fileName}`,
    );
  }
}

class PayloadTooLargeError extends Error {
  constructor() {
    super(`El cuerpo de la solicitud excede el límite máximo de ${MAX_BODY_BYTES} bytes.`);
    this.name = "PayloadTooLargeError";
  }
}

class InvalidJsonError extends Error {
  constructor() {
    super("El cuerpo de la solicitud no es un JSON válido.");
    this.name = "InvalidJsonError";
  }
}

async function readJsonBody(req: IncomingMessage): Promise<Readonly<Record<string, unknown>>> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    totalBytes += buffer.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new PayloadTooLargeError();
    }
    chunks.push(buffer);
  }

  if (totalBytes === 0) {
    return {};
  }

  const text = Buffer.concat(chunks).toString("utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new InvalidJsonError();
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new InvalidJsonError();
  }

  return parsed as Readonly<Record<string, unknown>>;
}

async function handleRequest(
  req: IncomingMessage,
  res: ServerResponse,
  service: ReviewWorkspaceService,
  publicDir: string,
): Promise<void> {
  const method = req.method ?? "GET";
  const parsedUrl = new URL(req.url ?? "/", "http://127.0.0.1");
  const pathname = parsedUrl.pathname;

  // Static assets
  if (method === "GET" && pathname === "/") {
    await serveStatic(res, publicDir, "index.html", "text/html; charset=utf-8");
    return;
  }
  if (method === "GET" && pathname === "/app.js") {
    await serveStatic(res, publicDir, "app.js", "application/javascript; charset=utf-8");
    return;
  }
  if (method === "GET" && pathname === "/styles.css") {
    await serveStatic(res, publicDir, "styles.css", "text/css; charset=utf-8");
    return;
  }
  if (method === "GET" && pathname === "/favicon.svg") {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">' +
      '<rect width="32" height="32" rx="8" fill="#0d1520"/>' +
      '<path d="M16 5l9 4v6.5c0 5.6-3.8 10.7-9 12.2-5.2-1.5-9-6.6-9-12.2V9l9-4z" fill="none" stroke="#3fb950" stroke-width="2.2" stroke-linejoin="round"/>' +
      '<path d="M12.2 16.3l2.6 2.6 5.2-5.4" fill="none" stroke="#38a8ff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>' +
      "</svg>";
    sendText(res, 200, "image/svg+xml; charset=utf-8", svg);
    return;
  }

  // Health
  if (method === "GET" && pathname === "/api/health") {
    await service.init();
    const audit = await service.getAudit();
    sendJson(res, 200, {
      status: "ok",
      network: service.allowGithub ? "github-opt-in" : "disabled",
      allowGithub: service.allowGithub,
      mode: service.isMock ? "mock" : "live",
      corpus: service.corpusStats,
      auditChainValid: audit.chainValid,
      modelConfig: service.modelConfig,
    });
    return;
  }

  // Workspace directory browser (100% local, confined by PathGuard)
  if (method === "GET" && pathname === "/api/workspace/dirs") {
    const requestedPath = parsedUrl.searchParams.get("path") ?? ".";
    const listing = await service.listWorkspaceDirs(requestedPath);
    if (!listing.ok) {
      sendDsoError(res, 400, listing.error.code, listing.error.message);
      return;
    }
    sendJson(res, 200, listing.value);
    return;
  }

  // Local git metadata (branch, dirty flags, recent refs)
  if (method === "GET" && pathname === "/api/workspace/git-info") {
    const requestedPath = parsedUrl.searchParams.get("path") ?? ".";
    const info = await service.getGitInfo(requestedPath);
    if (!info.ok) {
      sendDsoError(res, 400, info.error.code, info.error.message);
      return;
    }
    sendJson(res, 200, info.value);
    return;
  }

  // Local git diff (working tree, staged, or compare refs)
  if (method === "POST" && pathname === "/api/workspace/git-diff") {
    const body = await parseBodyOrRespond(req, res);
    if (body === null) {
      return;
    }
    const pathValue = typeof body["path"] === "string" ? body["path"] : ".";
    const rawMode = body["mode"];
    const mode = rawMode === "staged" || rawMode === "compare" ? rawMode : "working";
    const baseRef = typeof body["baseRef"] === "string" ? body["baseRef"] : undefined;
    const headRef = typeof body["headRef"] === "string" ? body["headRef"] : undefined;

    const result = await service.runLocalGitDiff({
      path: pathValue,
      mode,
      ...(baseRef !== undefined ? { baseRef } : {}),
      ...(headRef !== undefined ? { headRef } : {}),
    });
    if (!result.ok) {
      sendDsoError(res, 400, result.error.code, result.error.message);
      return;
    }
    sendJson(res, 200, result.value);
    return;
  }

  // Opt-in GitHub PR diff import (requires --allow-github)
  if (method === "POST" && pathname === "/api/github/pr-diff") {
    const body = await parseBodyOrRespond(req, res);
    if (body === null) {
      return;
    }
    const url = typeof body["url"] === "string" ? body["url"] : "";
    const result = await service.importGithubPrDiff(url);
    if (!result.ok) {
      const status =
        result.error.code === "github_disabled" || result.error.code === "host_not_allowed"
          ? 403
          : result.error.code === "timeout"
            ? 504
            : 400;
      sendDsoError(res, status, result.error.code, result.error.message);
      return;
    }
    sendJson(res, 200, result.value);
    return;
  }

  // Opt-in GitHub public repo shallow clone into <workspace>/repos/ (requires --allow-github)
  if (method === "POST" && pathname === "/api/github/clone") {
    const body = await parseBodyOrRespond(req, res);
    if (body === null) {
      return;
    }
    const url = typeof body["url"] === "string" ? body["url"] : "";
    const result = await service.cloneGithubRepository(url);
    if (!result.ok) {
      const status =
        result.error.code === "github_disabled" ||
        result.error.code === "host_not_allowed" ||
        result.error.code === "path_escape"
          ? 403
          : 400;
      sendDsoError(res, status, result.error.code, result.error.message);
      return;
    }
    sendJson(res, 200, result.value);
    return;
  }

  // Presets
  if (method === "GET" && pathname === "/api/presets") {
    const presets = await service.getPresets();
    sendJson(res, 200, { presets });
    return;
  }

  // MCP metadata (tools, allowlist commands, sandbox config, offline CVE snapshot summary)
  if (method === "GET" && pathname === "/api/mcp/meta") {
    const meta = await service.getMcpMetadata();
    sendJson(res, 200, meta);
    return;
  }

  // Reindex corpus (idempotent)
  if (method === "POST" && pathname === "/api/corpus/reindex") {
    await service.init();
    const stats = await service.reindex();
    sendJson(res, 200, stats);
    return;
  }

  // Create case
  if (method === "POST" && pathname === "/api/cases") {
    const body = await parseBodyOrRespond(req, res);
    if (body === null) {
      return;
    }

    const repositoryPath =
      typeof body["repositoryPath"] === "string" ? body["repositoryPath"] : ".";
    const id = typeof body["id"] === "string" ? body["id"] : undefined;
    const diff = typeof body["diff"] === "string" ? body["diff"] : "";
    const mermaid = typeof body["mermaid"] === "string" ? body["mermaid"] : "";
    const images = parseImagesField(body["images"]);

    if (images === null) {
      sendDsoError(
        res,
        400,
        "invalid_image",
        "El campo images debe ser un arreglo de objetos { kind, mimeType, base64 }.",
      );
      return;
    }

    const created = service.createCase({
      ...(id !== undefined ? { id } : {}),
      repositoryPath,
      diff,
      mermaid,
      images,
    });

    if (!created.ok) {
      const isEscape =
        created.error.code === "invalid_path" && /workspace/i.test(created.error.message);
      if (isEscape) {
        const escapeMeta = buildDsoError("path_escape", created.error.message);
        sendJson(res, 400, { ...escapeMeta, error: "invalid_path" });
      } else {
        sendDsoError(res, 400, created.error.code, created.error.message);
      }
      return;
    }

    sendJson(res, 201, {
      id: created.value.id,
      repositoryPath: "<workspace>",
      imageCount: created.value.images.length,
      createdAt: created.value.createdAt,
    });
    return;
  }

  // Review case (JSON)
  const reviewMatch = /^\/api\/cases\/([^/]+)\/review$/.exec(pathname);
  if (method === "POST" && reviewMatch !== null) {
    const caseId = decodeURIComponent(reviewMatch[1] ?? "");
    const result = await service.runReview(caseId);
    if (!result.ok) {
      const status = result.error.code === "not_found" ? 404 : 400;
      sendDsoError(res, status, result.error.code, result.error.message);
      return;
    }
    sendJson(res, 200, result.value);
    return;
  }

  // Review case (SSE stream)
  const streamMatch = /^\/api\/cases\/([^/]+)\/stream$/.exec(pathname);
  if (method === "GET" && streamMatch !== null) {
    const caseId = decodeURIComponent(streamMatch[1] ?? "");
    if (service.getCase(caseId) === undefined) {
      sendDsoError(res, 404, "not_found", `Caso no encontrado: ${caseId}`);
      return;
    }

    applySecurityHeaders(res);
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");

    const writeSse = (event: string, data: unknown): void => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    const result = await service.runReview(caseId, (progress: ReviewProgressEvent) => {
      writeSse("progress", progress);
    });

    if (result.ok) {
      writeSse("report", result.value);
    } else {
      writeSse("error", buildDsoError(result.error.code, result.error.message));
    }
    res.end();
    return;
  }

  // Export JSON
  const exportJsonMatch = /^\/api\/cases\/([^/]+)\/export\.json$/.exec(pathname);
  if (method === "GET" && exportJsonMatch !== null) {
    const caseId = decodeURIComponent(exportJsonMatch[1] ?? "");
    const report = service.getReport(caseId);
    if (report === undefined) {
      sendDsoError(
        res,
        404,
        "report_not_found",
        `No existe reporte generado para el caso: ${caseId}`,
      );
      return;
    }
    applySecurityHeaders(res);
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="devsecops-${safeFilenamePart(caseId)}.json"`,
    );
    res.end(JSON.stringify(exportReportJson(report), null, 2));
    return;
  }

  // Export Markdown
  const exportMdMatch = /^\/api\/cases\/([^/]+)\/export\.md$/.exec(pathname);
  if (method === "GET" && exportMdMatch !== null) {
    const caseId = decodeURIComponent(exportMdMatch[1] ?? "");
    const report = service.getReport(caseId);
    if (report === undefined) {
      sendDsoError(
        res,
        404,
        "report_not_found",
        `No existe reporte generado para el caso: ${caseId}`,
      );
      return;
    }
    applySecurityHeaders(res);
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/markdown; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="devsecops-${safeFilenamePart(caseId)}.md"`,
    );
    res.end(exportReportMarkdown(report));
    return;
  }

  // MCP tool execute
  if (method === "POST" && pathname === "/api/mcp/execute") {
    const body = await parseBodyOrRespond(req, res);
    if (body === null) {
      return;
    }

    const tool = body["tool"];
    const args = body["args"];
    const caseId = typeof body["caseId"] === "string" ? body["caseId"] : "interactive";

    if (typeof tool !== "string" || tool.trim().length === 0) {
      sendDsoError(res, 400, "mcp_missing_tool", "El campo tool es obligatorio.");
      return;
    }

    if (
      args !== undefined &&
      (typeof args !== "object" || args === null || Array.isArray(args))
    ) {
      sendDsoError(res, 400, "mcp_invalid_args", "El campo args debe ser un objeto JSON.");
      return;
    }

    const summary = await service.executeTool(
      tool,
      (args as Readonly<Record<string, unknown>> | undefined) ?? {},
      caseId,
    );
    sendJson(res, 200, summary);
    return;
  }

  // Audit chain
  if (method === "GET" && pathname === "/api/audit") {
    const audit = await service.getAudit();
    sendJson(res, 200, audit);
    return;
  }

  sendDsoError(
    res,
    404,
    "api_route_not_found",
    `Ruta no encontrada: ${method} ${pathname}`,
  );
}

async function parseBodyOrRespond(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<Readonly<Record<string, unknown>> | null> {
  try {
    return await readJsonBody(req);
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      sendDsoError(res, 413, "payload_too_large", error.message);
      return null;
    }
    if (error instanceof InvalidJsonError) {
      sendDsoError(res, 400, "invalid_json", error.message);
      return null;
    }
    throw error;
  }
}

function parseImagesField(raw: unknown): readonly ReviewImage[] | null {
  if (raw === undefined) {
    return [];
  }
  if (!Array.isArray(raw)) {
    return null;
  }
  const images: ReviewImage[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      return null;
    }
    const record = item as Readonly<Record<string, unknown>>;
    const kind = record["kind"];
    const mimeType = record["mimeType"];
    const base64 = record["base64"];
    if (
      (kind !== "diagram" && kind !== "screenshot") ||
      typeof mimeType !== "string" ||
      typeof base64 !== "string"
    ) {
      return null;
    }
    images.push({ kind, mimeType, base64 });
  }
  return images;
}

function safeFilenamePart(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 64) || "report";
}
