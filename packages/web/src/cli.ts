import { resolve as resolvePath } from "node:path";

import { DEFAULT_HOST, DEFAULT_PORT, startWebServer } from "./server.js";
import { ReviewWorkspaceService } from "./service/ReviewWorkspaceService.js";

interface CliOptions {
  readonly host: string;
  readonly port: number;
  readonly mock: boolean;
  readonly workspaceRoot: string;
  readonly llmUrl: string;
  readonly vlmUrl: string;
  readonly embeddingsUrl: string;
  readonly routerUrl: string;
  readonly rerankerUrl: string;
  readonly retriever: "hybrid" | "fused";
  readonly allowGithub: boolean;
  readonly auditFilePath?: string;
}

function parseArgs(argv: readonly string[]): CliOptions {
  let host = DEFAULT_HOST;
  let port = DEFAULT_PORT;
  let mock = false;
  let workspaceRoot = process.cwd();
  let llmUrl = "http://127.0.0.1:8080";
  let vlmUrl = "http://127.0.0.1:8081";
  let embeddingsUrl = "http://127.0.0.1:8082";
  let routerUrl = "";
  let rerankerUrl = "http://127.0.0.1:8083";
  let retriever: "hybrid" | "fused" = "hybrid";
  let allowGithub = process.env["DEVSECOPS_ALLOW_GITHUB"] === "1";
  let auditFilePath: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === undefined) {
      continue;
    }
    const next = (): string => {
      i += 1;
      const value = argv[i];
      if (value === undefined) {
        throw new Error(`Missing value for flag ${arg}`);
      }
      return value;
    };

    switch (arg) {
      case "--mock":
        mock = true;
        break;
      case "--allow-github":
        allowGithub = true;
        break;
      case "--host":
        host = next();
        break;
      case "--port": {
        const parsed = Number.parseInt(next(), 10);
        if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
          throw new Error("Invalid --port value");
        }
        port = parsed;
        break;
      }
      case "--workspace":
        workspaceRoot = resolvePath(next());
        break;
      case "--llm-url":
        llmUrl = next();
        break;
      case "--vlm-url":
        vlmUrl = next();
        break;
      case "--embeddings-url":
        embeddingsUrl = next();
        break;
      case "--router-url":
        routerUrl = next();
        break;
      case "--reranker-url":
        rerankerUrl = next();
        break;
      case "--retriever": {
        const value = next();
        if (value !== "hybrid" && value !== "fused") {
          throw new Error(`Invalid --retriever value "${value}": expected "hybrid" or "fused"`);
        }
        retriever = value;
        break;
      }
      case "--audit-file":
        auditFilePath = resolvePath(next());
        break;
      default:
        throw new Error(`Unknown CLI flag: ${arg}`);
    }
  }

  return {
    host,
    port,
    mock,
    workspaceRoot,
    llmUrl,
    vlmUrl,
    embeddingsUrl,
    routerUrl: routerUrl.length > 0 ? routerUrl : llmUrl,
    rerankerUrl,
    retriever,
    allowGithub,
    ...(auditFilePath !== undefined ? { auditFilePath } : {}),
  };
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const service = new ReviewWorkspaceService({
    workspaceRoot: options.workspaceRoot,
    mock: options.mock,
    llmUrl: options.llmUrl,
    vlmUrl: options.vlmUrl,
    embeddingsUrl: options.embeddingsUrl,
    routerUrl: options.routerUrl,
    rerankerUrl: options.rerankerUrl,
    retriever: options.retriever,
    allowGithub: options.allowGithub,
    ...(options.auditFilePath !== undefined
      ? { auditFilePath: options.auditFilePath }
      : {}),
  });

  const running = await startWebServer({
    service,
    host: options.host,
    port: options.port,
  });

  process.stdout.write(
    `DevSecOps Local escuchando en ${running.url} (modo=${options.mock ? "mock" : "live"}, retriever=${options.retriever}, red=${options.allowGithub ? "github-opt-in" : "deshabilitada"})\n`,
  );

  const shutdown = (): void => {
    void running.close().finally(() => {
      process.exit(0);
    });
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Error fatal al iniciar DevSecOps Local: ${message}\n`);
  process.exit(1);
});
