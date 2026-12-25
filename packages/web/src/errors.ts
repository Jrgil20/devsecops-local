/**
 * Unified custom error code catalog for DevSecOps Local Web API & UI.
 * Every error returned by the server carries:
 * - `error`: stable machine-readable slug (backwards-compatible)
 * - `errorCode`: unique custom identifier (`DSO-<AREA>-<NNN>`)
 * - `title`: concise user-facing headline (Spanish)
 * - `message`: clear explanation of what happened
 * - `hint`: actionable next step for the user
 */

export interface DsoErrorPayload {
  readonly error: string;
  readonly errorCode: string;
  readonly title: string;
  readonly message: string;
  readonly hint: string;
}

interface DsoErrorMeta {
  readonly errorCode: string;
  readonly title: string;
  readonly defaultHint: string;
}

const ERROR_CATALOG: Readonly<Record<string, DsoErrorMeta>> = {
  // Cases
  empty_case: {
    errorCode: "DSO-CASE-001",
    title: "Caso de revisión vacío",
    defaultHint:
      "Carga un escenario, pega un diff, añade un diagrama Mermaid o adjunta una captura de error antes de ejecutar.",
  },
  invalid_case_id: {
    errorCode: "DSO-CASE-002",
    title: "Identificador de caso inválido",
    defaultHint:
      "Usa entre 1 y 64 caracteres: letras, dígitos, puntos, guiones o guiones bajos.",
  },
  not_found: {
    errorCode: "DSO-CASE-003",
    title: "Caso no encontrado",
    defaultHint:
      "El caso pudo haber expirado al reiniciar el servidor. Crea o ejecuta la revisión nuevamente.",
  },
  report_not_found: {
    errorCode: "DSO-CASE-004",
    title: "Reporte aún no generado",
    defaultHint:
      "Ejecuta primero la revisión del caso para poder exportar el reporte en JSON o Markdown.",
  },

  // Paths & Workspace
  invalid_path: {
    errorCode: "DSO-PATH-001",
    title: "Ruta de workspace inválida",
    defaultHint:
      "Usa el botón «Explorar carpeta» para seleccionar un directorio relativo dentro del workspace.",
  },
  path_escape: {
    errorCode: "DSO-PATH-002",
    title: "Ruta fuera del workspace bloqueada",
    defaultHint:
      "PathGuard prohíbe rutas absolutas, '..' o enlaces simbólicos fuera del directorio permitido.",
  },
  not_a_directory: {
    errorCode: "DSO-PATH-003",
    title: "La ruta no es un directorio",
    defaultHint: "Selecciona una carpeta (no un archivo) para usar como workspace activo.",
  },

  // Images & VLM
  too_many_images: {
    errorCode: "DSO-IMG-001",
    title: "Límite de imágenes excedido",
    defaultHint: "Adjunta como máximo 4 imágenes (PNG, JPEG o WebP) por cada caso de revisión.",
  },
  invalid_image: {
    errorCode: "DSO-IMG-002",
    title: "Imagen inválida o rechazada",
    defaultHint:
      "Asegúrate de subir archivos PNG, JPEG o WebP íntegros y elegir el tipo correcto (diagrama o captura de error).",
  },
  invalid_image_kind: {
    errorCode: "DSO-IMG-003",
    title: "Tipo de imagen no reconocido",
    defaultHint: 'Indica "diagram" para diagramas de arquitectura o "screenshot" para capturas de error.',
  },
  vlm_analysis_failed: {
    errorCode: "DSO-VLM-001",
    title: "Fallo en el análisis visual (VLM)",
    defaultHint:
      "Verifica que el servidor VLM local (puerto 8088) esté disponible o prueba en modo --mock.",
  },

  // Mermaid Diagrams
  mermaid_syntax_error: {
    errorCode: "DSO-DIAG-001",
    title: "Sintaxis de diagrama Mermaid inválida",
    defaultHint:
      "Inicia el diagrama con `flowchart LR` o `flowchart TD` y cierra cada bloque `subgraph` con `end`.",
  },

  // Local Git
  invalid_ref: {
    errorCode: "DSO-GIT-001",
    title: "Referencia Git inválida o insegura",
    defaultHint:
      "Usa nombres de rama, tag o commit sin '..' ni flags (por ejemplo: main, HEAD~1 o feature/auth).",
  },
  not_git_repo: {
    errorCode: "DSO-GIT-002",
    title: "La carpeta no es un repositorio Git",
    defaultHint:
      "Usa «Explorar carpeta» para elegir un directorio que contenga `.git` o sube un archivo `.diff`.",
  },
  git_failed: {
    errorCode: "DSO-GIT-003",
    title: "Error al ejecutar git diff local",
    defaultHint:
      "Confirma que ambas referencias existan localmente y que el directorio tenga un historial Git válido.",
  },

  // GitHub opt-in
  github_disabled: {
    errorCode: "DSO-GH-001",
    title: "GitHub deshabilitado (modo offline)",
    defaultHint:
      "Reinicia el servidor con `--allow-github` para habilitar importación pública, o usa los comandos locales mostrados.",
  },
  invalid_url: {
    errorCode: "DSO-GH-002",
    title: "URL de GitHub inválida",
    defaultHint:
      "Usa `https://github.com/owner/repo/pull/N` para PRs o `https://github.com/owner/repo` para clonar.",
  },
  host_not_allowed: {
    errorCode: "DSO-GH-003",
    title: "Host o redirección externa bloqueada",
    defaultHint:
      "Por seguridad solo se permiten enlaces HTTPS hacia `github.com` y redirecciones a `patch-diff.githubusercontent.com`.",
  },
  timeout: {
    errorCode: "DSO-GH-004",
    title: "Tiempo de espera agotado con GitHub",
    defaultHint:
      "Comprueba tu conexión o descarga el archivo `.diff` manualmente y súbelo con «Subir .diff / .mmd».",
  },
  too_large: {
    errorCode: "DSO-GH-005",
    title: "Diff del PR demasiado grande",
    defaultHint:
      "El límite es 2 MiB por revisión. Divide el PR o analiza un subconjunto de archivos con `git diff`.",
  },
  fetch_failed: {
    errorCode: "DSO-GH-006",
    title: "No se pudo descargar el PR desde GitHub",
    defaultHint:
      "Verifica que el repositorio sea público y que el número de PR exista, o sube el `.diff` localmente.",
  },
  clone_failed: {
    errorCode: "DSO-GH-007",
    title: "No se pudo clonar el repositorio público",
    defaultHint:
      "Confirma que el repositorio sea público, que `git` esté instalado y que no exista conflicto en `repos/`.",
  },

  // MCP API validation
  mcp_missing_tool: {
    errorCode: "DSO-MCP-001",
    title: "Herramienta MCP no especificada",
    defaultHint:
      "Selecciona una herramienta del catálogo: repo.list, repo.read, checks.run, cve.lookup o report.create.",
  },
  mcp_invalid_args: {
    errorCode: "DSO-MCP-002",
    title: "Argumentos MCP inválidos",
    defaultHint:
      "Los argumentos deben enviarse como un objeto JSON válido o desde el formulario visual guiado.",
  },

  // HTTP / Parsing / Server
  static_asset_not_found: {
    errorCode: "DSO-HTTP-001",
    title: "Recurso estático no encontrado",
    defaultHint: "Recarga la página principal desde `http://127.0.0.1:8091/`.",
  },
  api_route_not_found: {
    errorCode: "DSO-HTTP-002",
    title: "Endpoint de API no encontrado",
    defaultHint: "Verifica el método HTTP y la ruta solicitada contra el servidor local.",
  },
  invalid_json: {
    errorCode: "DSO-HTTP-003",
    title: "JSON malformado en la solicitud",
    defaultHint: "Revisa la sintaxis JSON (llaves, comillas dobles y comas) e inténtalo de nuevo.",
  },
  payload_too_large: {
    errorCode: "DSO-HTTP-004",
    title: "Solicitud excede el tamaño máximo",
    defaultHint: "El límite del servidor es 10 MiB. Reduce el tamaño del diff o de las imágenes adjuntas.",
  },
  internal_error: {
    errorCode: "DSO-SYS-001",
    title: "Fallo inesperado en DevSecOps Local",
    defaultHint:
      "Revisa la salida del servidor local para diagnóstico y verifica el estado en `/api/health`.",
  },
};

export function buildDsoError(
  slug: string,
  message: string,
  hintOverride?: string,
): DsoErrorPayload {
  const meta = ERROR_CATALOG[slug] ?? ERROR_CATALOG["internal_error"]!;
  return {
    error: slug,
    errorCode: meta.errorCode,
    title: meta.title,
    message,
    hint: hintOverride ?? meta.defaultHint,
  };
}
