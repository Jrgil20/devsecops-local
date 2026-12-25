"use strict";

/**
 * DevSecOps Local — Visual Engineering Workbench Client.
 * Security invariant: build every DOM and SVG node via createElement /
 * createElementNS and populate text strictly via textContent. Zero unsafe
 * HTML sinks, zero inline style attributes, zero external network calls.
 */

const SVG_NS = "http://www.w3.org/2000/svg";

const PIPELINE_STEPS = [
  { key: "corpus", label: "Corpus local" },
  { key: "diff", label: "Diff y RAG" },
  { key: "diagram", label: "Diagrama Mermaid" },
  { key: "vision", label: "Visión VLM" },
  { key: "cve", label: "CVE offline" },
  { key: "minimize", label: "Minimización" },
  { key: "audit", label: "Auditoría SHA-256" },
];

const SEVERITY_ORDER = ["blocker", "major", "minor", "nit"];
const SEVERITY_LABELS = {
  blocker: "Blocker",
  major: "Major",
  minor: "Minor",
  nit: "Nit",
};

const SOURCE_LABELS = {
  diff: "Diff / LLM",
  diagram: "Diagrama",
  screenshot: "Captura VLM",
  tool: "CVE / Tool",
  rag: "RAG",
  code: "Código",
};

const TOOL_CATALOG = [
  {
    name: "repo.list",
    title: "Explorar archivos",
    badge: "Lectura",
    badgeClass: "badge-allow",
    description: "Navega directorios dentro del workspace confinado por PathGuard.",
    defaultArgs: { path: ".", limit: 60 },
  },
  {
    name: "repo.read",
    title: "Leer archivo",
    badge: "Lectura",
    badgeClass: "badge-allow",
    description: "Lee archivos UTF-8 (máx. 64 KiB) bloqueando binarios y symlinks externos.",
    defaultArgs: { path: "corpus/adr/ADR-001.md" },
  },
  {
    name: "checks.run",
    title: "Ejecutar check",
    badge: "Sandbox",
    badgeClass: "pill-accent",
    description: "Corre únicamente comandos declarados en el allowlist en modo aislado.",
    defaultArgs: { check: "git-diff", args: ["diff", "--no-ext-diff", "--no-color", "--"] },
  },
  {
    name: "cve.lookup",
    title: "Buscar CVE",
    badge: "Offline",
    badgeClass: "badge-minor",
    description: "Consulta el snapshot local de vulnerabilidades sin salir a internet.",
    defaultArgs: { package: "lodash", version: "4.17.20" },
  },
  {
    name: "report.create",
    title: "Crear issue",
    badge: "Escritura",
    badgeClass: "badge-major",
    description: "Genera issues/<id>.md; única escritura permitida y confinada a issues/.",
    defaultArgs: {
      id: "demo-hallazgo",
      title: "Revisar hallazgo de arquitectura",
      body: "Detalle del hallazgo y recomendación técnica.",
    },
  },
];

const QUICK_READ_FILES = [
  "corpus/adr/ADR-001.md",
  "corpus/architecture/ARCH-001.md",
  "corpus/owasp/OWASP-LLM-01.md",
  "security/allowlist.json",
  "package.json",
];

const QUICK_LIST_DIRS = [".", "corpus", "corpus/adr", "packages", "security", "fixtures/real"];

const LAYER_META = {
  main: { label: "Main / Composition", color: "var(--layer-main)", bg: "var(--layer-main-soft)" },
  presentation: { label: "Presentation", color: "var(--layer-presentation)", bg: "var(--layer-presentation-soft)" },
  application: { label: "Application", color: "var(--layer-application)", bg: "var(--layer-application-soft)" },
  domain: { label: "Domain", color: "var(--layer-domain)", bg: "var(--layer-domain-soft)" },
  infrastructure: { label: "Infrastructure", color: "var(--layer-infrastructure)", bg: "var(--layer-infrastructure-soft)" },
  other: { label: "Componentes", color: "var(--text-muted)", bg: "var(--surface)" },
};

const LAYER_ORDER = ["main", "presentation", "application", "domain", "infrastructure", "other"];

const state = {
  activeView: "review",
  activeSubtab: "diff",
  presets: [],
  activePresetId: null,
  attachedImages: [],
  activeCaseId: null,
  activeReport: null,
  activeEventSource: null,
  pipelineSteps: {},
  diffMode: "visual",
  mermaidMode: "visual",
  findingsSeverityFilter: "all",
  findingsSourceFilter: "all",
  findingsSearch: "",
  mcpMeta: null,
  mcpActiveTool: "repo.list",
  mcpArgMode: "form",
  mcpOutputMode: "visual",
  mcpLastResult: null,
  mcpLastArgs: {},
  auditSnapshot: { chainValid: true, count: 0, entries: [] },
  auditFilter: "all",
  auditSearch: "",
};

const els = {
  badgeMode: document.getElementById("badge-mode"),
  badgeCorpus: document.getElementById("badge-corpus"),
  badgeAuditTop: document.getElementById("badge-audit-top"),
  badgeAuditText: document.getElementById("badge-audit-text"),
  btnReindex: document.getElementById("btn-reindex"),
  btnTheme: document.getElementById("btn-theme"),
  navTabs: Array.from(document.querySelectorAll(".nav-tab")),
  viewPanels: {
    review: document.getElementById("panel-review"),
    findings: document.getElementById("panel-findings"),
    mcp: document.getElementById("panel-mcp"),
    audit: document.getElementById("panel-audit"),
    evidence: document.getElementById("panel-evidence"),
  },
  navFindingsCount: document.getElementById("nav-findings-count"),
  navMcpCount: document.getElementById("nav-mcp-count"),
  navAuditCount: document.getElementById("nav-audit-count"),
  liveRunBar: document.getElementById("live-run-bar"),
  liveRunText: document.getElementById("live-run-text"),
  liveRunProgress: document.getElementById("live-run-progress"),

  // Review view
  presetContainer: document.getElementById("preset-container"),
  activeScenarioChip: document.getElementById("active-scenario-chip"),
  caseSummaryLine: document.getElementById("case-summary-line"),
  inputStats: document.getElementById("input-stats"),
  subtabs: Array.from(document.querySelectorAll(".inner-tab")),
  subpanels: {
    diff: document.getElementById("subpanel-diff"),
    mermaid: document.getElementById("subpanel-mermaid"),
    images: document.getElementById("subpanel-images"),
  },
  dotDiff: document.getElementById("dot-diff"),
  dotMermaid: document.getElementById("dot-mermaid"),
  countImages: document.getElementById("count-images"),
  btnDiffVisual: document.getElementById("btn-diff-mode-visual"),
  btnDiffEdit: document.getElementById("btn-diff-mode-edit"),
  diffMetaLabel: document.getElementById("diff-meta-label"),
  diffVisualViewer: document.getElementById("diff-visual-viewer"),
  inputDiff: document.getElementById("input-diff"),
  btnMermaidVisual: document.getElementById("btn-mermaid-mode-visual"),
  btnMermaidEdit: document.getElementById("btn-mermaid-mode-edit"),
  mermaidMetaLabel: document.getElementById("mermaid-meta-label"),
  mermaidPreviewWrap: document.getElementById("mermaid-preview-wrap"),
  inputMermaid: document.getElementById("input-mermaid"),
  inputImageKind: document.getElementById("input-image-kind"),
  imageDropzone: document.getElementById("image-dropzone"),
  inputImages: document.getElementById("input-images"),
  imageList: document.getElementById("image-list"),
  caseForm: document.getElementById("case-form"),
  inputRepoPath: document.getElementById("input-repo-path"),
  btnRunReview: document.getElementById("btn-run-review"),
  btnClearForm: document.getElementById("btn-clear-form"),
  formStatus: document.getElementById("form-status"),

  // Results column
  btnExportJson: document.getElementById("btn-export-json"),
  btnExportMd: document.getElementById("btn-export-md"),
  verdictBanner: document.getElementById("verdict-banner"),
  verdictIcon: document.getElementById("verdict-icon"),
  verdictTitle: document.getElementById("verdict-title"),
  verdictDesc: document.getElementById("verdict-desc"),
  btnJumpFindings: document.getElementById("btn-jump-findings"),
  metricTtft: document.getElementById("metric-ttft"),
  metricLatency: document.getElementById("metric-latency"),
  metricFindings: document.getElementById("metric-findings"),
  metricAudit: document.getElementById("metric-audit"),
  severityChartPanel: document.getElementById("severity-chart-panel"),
  severityDonut: document.getElementById("severity-donut"),
  severityLegend: document.getElementById("severity-legend"),
  abstentionBanner: document.getElementById("abstention-banner"),
  pipelineStatusTag: document.getElementById("pipeline-status-tag"),
  sseTimeline: document.getElementById("sse-timeline"),
  diagramPanel: document.getElementById("diagram-panel"),
  visionPanel: document.getElementById("vision-panel"),
  resultsQuickActions: document.getElementById("results-quick-actions"),
  btnCreateSummaryIssue: document.getElementById("btn-create-summary-issue"),
  btnGoAudit: document.getElementById("btn-go-audit"),

  // Findings view
  findingsBarWrap: document.getElementById("findings-bar-wrap"),
  findingsStackedBar: document.getElementById("findings-stacked-bar"),
  findingsSeverityFilters: document.getElementById("findings-severity-filters"),
  findingsSourceFilter: document.getElementById("findings-source-filter"),
  findingsSearch: document.getElementById("findings-search"),
  findingsAbstentionBanner: document.getElementById("findings-abstention-banner"),
  findingsContainer: document.getElementById("findings-container"),
  btnFindingsSummaryIssue: document.getElementById("btn-findings-summary-issue"),
  btnFindingsExportMd: document.getElementById("btn-findings-export-md"),
  btnEmptyGoReview: document.getElementById("btn-empty-go-review"),

  // MCP view
  mcpSandboxBadges: document.getElementById("mcp-sandbox-badges"),
  mcpToolCatalog: document.getElementById("mcp-tool-catalog"),
  suggestedToolsWrap: document.getElementById("suggested-tools-wrap"),
  suggestedTools: document.getElementById("suggested-tools"),
  mcpActiveToolDesc: document.getElementById("mcp-active-tool-desc"),
  btnMcpModeForm: document.getElementById("btn-mcp-mode-form"),
  btnMcpModeJson: document.getElementById("btn-mcp-mode-json"),
  mcpGuidedForm: document.getElementById("mcp-guided-form"),
  mcpJsonWrap: document.getElementById("mcp-json-wrap"),
  mcpToolSelect: document.getElementById("mcp-tool-select"),
  mcpArgsInput: document.getElementById("mcp-args-input"),
  btnMcpRun: document.getElementById("btn-mcp-run"),
  btnMcpOutVisual: document.getElementById("btn-mcp-out-visual"),
  btnMcpOutRaw: document.getElementById("btn-mcp-out-raw"),
  mcpDecisionBanner: document.getElementById("mcp-decision-banner"),
  mcpVisualOutput: document.getElementById("mcp-visual-output"),
  mcpOutput: document.getElementById("mcp-output"),
  mcpAllowlistGrid: document.getElementById("mcp-allowlist-grid"),

  // Audit view
  auditHero: document.getElementById("audit-hero"),
  auditHeroIcon: document.getElementById("audit-hero-icon"),
  auditHeroTitle: document.getElementById("audit-hero-title"),
  auditHeroDesc: document.getElementById("audit-hero-desc"),
  auditChainBadge: document.getElementById("audit-chain-badge"),
  btnRefreshAudit: document.getElementById("btn-refresh-audit"),
  auditChainStrip: document.getElementById("audit-chain-strip"),
  auditFilterBtns: Array.from(document.querySelectorAll("[data-audit-filter]")),
  auditSearch: document.getElementById("audit-search"),
  auditTbody: document.getElementById("audit-tbody"),

  // Modals & Toasts
  lightboxDialog: document.getElementById("lightbox-dialog"),
  lightboxTitle: document.getElementById("lightbox-title"),
  lightboxImg: document.getElementById("lightbox-img"),
  btnCloseLightbox: document.getElementById("btn-close-lightbox"),
  auditDialog: document.getElementById("audit-dialog"),
  auditDialogTitle: document.getElementById("audit-dialog-title"),
  auditDialogBody: document.getElementById("audit-dialog-body"),
  btnCloseAuditDialog: document.getElementById("btn-close-audit-dialog"),
  toastRegion: document.getElementById("toast-region"),
};

/* ==================== Safe DOM & SVG Helpers ==================== */

function createEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined && text !== null) {
    node.textContent = String(text);
  }
  return node;
}

function svgEl(tag, attrs, text) {
  const node = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      node.setAttribute(key, String(value));
    }
  }
  if (text !== undefined && text !== null) {
    node.textContent = String(text);
  }
  return node;
}

function icon(name, size = 15) {
  const svg = svgEl("svg", {
    viewBox: "0 0 16 16",
    width: size,
    height: size,
    fill: "none",
    "aria-hidden": "true",
  });
  const paths = {
    diff: [
      ["path", { d: "M3 2.5h10v11H3zM8 5v3.5M6.2 6.8h3.6M6.2 10.6h3.6", stroke: "currentColor", "stroke-width": "1.4", "stroke-linecap": "round" }],
    ],
    layers: [
      ["path", { d: "M8 2L14 5.2 8 8.4 2 5.2 8 2Z", stroke: "currentColor", "stroke-width": "1.4", "stroke-linejoin": "round" }],
      ["path", { d: "M2 8.2L8 11.4l6-3.2M2 11.2L8 14.4l6-3.2", stroke: "currentColor", "stroke-width": "1.4", "stroke-linecap": "round", "stroke-linejoin": "round" }],
    ],
    shield: [
      ["path", { d: "M8 1.8l5.5 2.4v4.1c0 3.3-2.3 5.9-5.5 6.8-3.2-.9-5.5-3.5-5.5-6.8V4.2L8 1.8Z", stroke: "currentColor", "stroke-width": "1.4", "stroke-linejoin": "round" }],
    ],
    shieldCheck: [
      ["path", { d: "M8 1.8l5.5 2.4v4.1c0 3.3-2.3 5.9-5.5 6.8-3.2-.9-5.5-3.5-5.5-6.8V4.2L8 1.8Z", stroke: "currentColor", "stroke-width": "1.4", "stroke-linejoin": "round" }],
      ["path", { d: "M5.6 8.1l1.7 1.7 3.2-3.4", stroke: "currentColor", "stroke-width": "1.5", "stroke-linecap": "round", "stroke-linejoin": "round" }],
    ],
    shieldAlert: [
      ["path", { d: "M8 1.8l5.5 2.4v4.1c0 3.3-2.3 5.9-5.5 6.8-3.2-.9-5.5-3.5-5.5-6.8V4.2L8 1.8Z", stroke: "currentColor", "stroke-width": "1.4", "stroke-linejoin": "round" }],
      ["path", { d: "M8 5.2v3.3M8 10.8h.01", stroke: "currentColor", "stroke-width": "1.6", "stroke-linecap": "round" }],
    ],
    check: [
      ["path", { d: "M3 8.5l3.2 3.2L13 4.8", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round" }],
    ],
    x: [
      ["path", { d: "M4 4l8 8M12 4l-8 8", stroke: "currentColor", "stroke-width": "1.6", "stroke-linecap": "round" }],
    ],
    alert: [
      ["path", { d: "M8 2.2l6.2 11.1H1.8L8 2.2Z", stroke: "currentColor", "stroke-width": "1.4", "stroke-linejoin": "round" }],
      ["path", { d: "M8 6.4v3.1M8 11.4h.01", stroke: "currentColor", "stroke-width": "1.5", "stroke-linecap": "round" }],
    ],
    info: [
      ["circle", { cx: "8", cy: "8", r: "6", stroke: "currentColor", "stroke-width": "1.4" }],
      ["path", { d: "M8 7.2v3.8M8 4.9h.01", stroke: "currentColor", "stroke-width": "1.5", "stroke-linecap": "round" }],
    ],
    folder: [
      ["path", { d: "M2 4.2A1.2 1.2 0 0 1 3.2 3h3l1.3 1.5h5.3A1.2 1.2 0 0 1 14 5.7v6.6a1.2 1.2 0 0 1-1.2 1.2H3.2A1.2 1.2 0 0 1 2 12.3V4.2Z", stroke: "currentColor", "stroke-width": "1.4", "stroke-linejoin": "round" }],
    ],
    file: [
      ["path", { d: "M4 2h5.2L12.5 5.3V13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Z", stroke: "currentColor", "stroke-width": "1.4", "stroke-linejoin": "round" }],
      ["path", { d: "M9 2v3.5h3.5", stroke: "currentColor", "stroke-width": "1.4" }],
    ],
    terminal: [
      ["path", { d: "M2.5 4.2l3.8 3.8-3.8 3.8M7.8 11.8h5.7", stroke: "currentColor", "stroke-width": "1.5", "stroke-linecap": "round", "stroke-linejoin": "round" }],
    ],
    bug: [
      ["circle", { cx: "8", cy: "8.8", r: "3.5", stroke: "currentColor", "stroke-width": "1.4" }],
      ["path", { d: "M6.2 5.4V4.2a1.8 1.8 0 0 1 3.6 0v1.2M2.5 8.8h2M11.5 8.8h2M3.2 5.4l1.8 1.2M12.8 5.4L11 6.6M3.2 12.2l1.8-1.2M12.8 12.2L11 11", stroke: "currentColor", "stroke-width": "1.3", "stroke-linecap": "round" }],
    ],
    plusDoc: [
      ["path", { d: "M4 2h5.2L12.5 5.3V13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Z", stroke: "currentColor", "stroke-width": "1.4", "stroke-linejoin": "round" }],
      ["path", { d: "M7.8 7v4M5.8 9h4", stroke: "currentColor", "stroke-width": "1.4", "stroke-linecap": "round" }],
    ],
    spark: [
      ["path", { d: "M8 1.8l1.6 4.1 4.1 1.6-4.1 1.6L8 13.2l-1.6-4.1-4.1-1.6 4.1-1.6L8 1.8Z", stroke: "currentColor", "stroke-width": "1.4", "stroke-linejoin": "round" }],
    ],
    copy: [
      ["rect", { x: "5.5", y: "5.5", width: "7.5", height: "7.5", rx: "1.2", stroke: "currentColor", "stroke-width": "1.3" }],
      ["path", { d: "M10.5 5.5V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v5.5a1 1 0 0 0 1 1h1.5", stroke: "currentColor", "stroke-width": "1.3" }],
    ],
  };

  for (const [tag, attrs] of paths[name] || paths.info) {
    svg.appendChild(svgEl(tag, attrs));
  }
  return svg;
}

function isSafeHref(rawUrl) {
  if (typeof rawUrl !== "string") {
    return false;
  }
  const trimmed = rawUrl.trim().toLowerCase();
  if (trimmed.startsWith("javascript:") || trimmed.startsWith("data:")) {
    return false;
  }
  return trimmed.startsWith("/") || trimmed.startsWith("http://127.0.0.1");
}

function safeImageDataUrl(mimeType, base64) {
  const allowed = new Set(["image/png", "image/jpeg", "image/webp"]);
  if (!allowed.has(mimeType) || typeof base64 !== "string" || base64.length === 0) {
    return null;
  }
  const cleaned = base64.replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/=]+$/.test(cleaned)) {
    return null;
  }
  return `data:${mimeType};base64,${cleaned}`;
}

function showToast(message, kind = "neutral") {
  const toast = createEl("div", `toast is-${kind}`);
  toast.appendChild(icon(kind === "ok" ? "check" : kind === "error" ? "alert" : "info", 14));
  toast.appendChild(createEl("span", "", message));
  els.toastRegion.appendChild(toast);
  window.setTimeout(() => {
    toast.remove();
  }, 2600);
}

async function copyText(text, label = "Copiado al portapapeles") {
  try {
    await navigator.clipboard.writeText(text);
    showToast(label, "ok");
  } catch {
    showToast("No se pudo copiar automáticamente.", "error");
  }
}

function buildClientError(status, data, rawText) {
  const errorCode =
    data && typeof data.errorCode === "string"
      ? data.errorCode
      : status === 403
        ? "DSO-HTTP-403"
        : status === 404
          ? "DSO-HTTP-404"
          : status >= 500
            ? "DSO-SYS-001"
            : "DSO-NET-001";
  const title =
    data && typeof data.title === "string" ? data.title : `Solicitud rechazada (HTTP ${status})`;
  const message =
    data && typeof data.message === "string"
      ? data.message
      : rawText
        ? rawText.slice(0, 160)
        : `El servidor respondió con código HTTP ${status}.`;
  const hint = data && typeof data.hint === "string" ? data.hint : "";
  const err = new Error(`[${errorCode}] ${title}: ${message}`);
  err.errorCode = errorCode;
  err.title = title;
  err.detail = message;
  err.hint = hint;
  err.status = status;
  return err;
}

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  const rawText = await response.text();
  let data = null;
  try {
    data = rawText ? JSON.parse(rawText) : {};
  } catch {
    data = null;
  }
  if (!response.ok) {
    throw buildClientError(response.status, data, rawText);
  }
  if (data === null) {
    throw buildClientError(
      response.status,
      {
        errorCode: "DSO-HTTP-003",
        title: "Respuesta JSON inválida",
        message: "El servidor local devolvió una respuesta no estructurada.",
        hint: "Verifica que http://127.0.0.1:8091 corresponda a DevSecOps Local.",
      },
      rawText,
    );
  }
  return data;
}

/* ==================== Theme Management ==================== */

function applyTheme(theme) {
  const resolved = theme === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", resolved);
  els.btnTheme.setAttribute(
    "aria-label",
    resolved === "dark" ? "Cambiar a tema claro" : "Cambiar a tema oscuro",
  );
  els.btnTheme.title = resolved === "dark" ? "Cambiar a tema claro" : "Cambiar a tema oscuro";
}

function initTheme() {
  let saved = null;
  try {
    saved = window.localStorage.getItem("devsecops-theme");
  } catch {
    saved = null;
  }
  if (saved === "light" || saved === "dark") {
    applyTheme(saved);
  } else {
    const prefersLight =
      window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches;
    applyTheme(prefersLight ? "light" : "dark");
  }
}

/* ==================== Navigation & Tabs ==================== */

function switchView(viewName) {
  if (!els.viewPanels[viewName]) {
    return;
  }
  state.activeView = viewName;
  for (const tab of els.navTabs) {
    const active = tab.dataset.view === viewName;
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
  }
  for (const [key, panel] of Object.entries(els.viewPanels)) {
    panel.hidden = key !== viewName;
  }
  if (viewName === "audit") {
    void loadAudit();
  }
}

function switchSubtab(subtabName) {
  if (!els.subpanels[subtabName]) {
    return;
  }
  state.activeSubtab = subtabName;
  for (const tab of els.subtabs) {
    const active = tab.dataset.subtab === subtabName;
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
  }
  for (const [key, panel] of Object.entries(els.subpanels)) {
    panel.hidden = key !== subtabName;
  }
}

function bindTablistKeyboard(tabs, onSelect) {
  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => onSelect(tab));
    tab.addEventListener("keydown", (event) => {
      let nextIdx = -1;
      if (event.key === "ArrowRight") {
        nextIdx = (index + 1) % tabs.length;
      } else if (event.key === "ArrowLeft") {
        nextIdx = (index - 1 + tabs.length) % tabs.length;
      } else if (event.key === "Home") {
        nextIdx = 0;
      } else if (event.key === "End") {
        nextIdx = tabs.length - 1;
      }
      if (nextIdx >= 0) {
        event.preventDefault();
        const target = tabs[nextIdx];
        target.focus();
        onSelect(target);
      }
    });
  });
}

/* ==================== Data Loading ==================== */

async function loadHealth() {
  try {
    const health = await fetchJson("/api/health");
    state.allowGithub = health.allowGithub === true;
    const netBadge = document.getElementById("badge-network");
    const netText = document.getElementById("badge-network-text");
    if (netBadge && netText) {
      if (state.allowGithub) {
        netBadge.className = "pill pill-warn";
        netBadge.title = "Modo híbrido: red habilitada solo para importar PRs/repos públicos de github.com bajo demanda.";
        netText.textContent = "127.0.0.1 · GitHub opt-in";
      } else {
        netBadge.className = "pill pill-emerald";
        netBadge.title = "Sin conexiones externas; bind exclusivo en 127.0.0.1.";
        netText.textContent = "127.0.0.1 · Offline";
      }
    }
    const modeLabel = health.mode === "mock" ? "Mock local" : "Live Spark";
    els.badgeMode.textContent = modeLabel;
    els.badgeMode.className = health.mode === "mock" ? "pill pill-neutral" : "pill pill-accent";
    els.badgeCorpus.textContent = `${health.corpus.documents} docs · ${health.corpus.chunks} chunks`;
    updateTopAuditBadge(health.auditChainValid, state.auditSnapshot.count);
  } catch (err) {
    els.badgeMode.textContent = "Sin conexión local";
    showToast(`Error de estado: ${err.message}`, "error");
  }
}

function updateTopAuditBadge(valid, count, isFetchError = false) {
  if (isFetchError) {
    els.badgeAuditText.textContent = "Auditoría error";
    els.badgeAuditTop.className = "pill pill-blocker pill-btn";
    els.navAuditCount.textContent = String(count);
    return;
  }
  els.badgeAuditText.textContent =
    count > 0
      ? valid
        ? `Auditoría OK (${count})`
        : `Auditoría alerta (${count})`
      : valid
        ? "Auditoría lista"
        : "Auditoría corrupta";
  els.badgeAuditTop.className = valid ? "pill pill-emerald pill-btn" : "pill pill-blocker pill-btn";
  els.navAuditCount.textContent = String(count);
}

async function loadPresets() {
  try {
    const data = await fetchJson("/api/presets");
    state.presets = Array.isArray(data.presets) ? data.presets : [];
    renderPresets();
  } catch (err) {
    els.presetContainer.replaceChildren(
      createEl("p", "hint", `No se pudieron cargar los escenarios: ${err.message}`),
    );
  }
}

async function loadMcpMeta() {
  try {
    state.mcpMeta = await fetchJson("/api/mcp/meta");
    els.navMcpCount.textContent = String((state.mcpMeta.tools || []).length || 5);
    renderSandboxBadges();
    renderAllowlistGrid();
    renderMcpGuidedForm();
  } catch {
    renderSandboxBadges();
  }
}

/* ==================== Scenario Cards ==================== */

function describePreset(preset) {
  const map = {
    "pr-review": {
      kind: "pr",
      iconName: "diff",
      shortTitle: "Revisión PR + CVE offline",
      tags: ["Diff", "RAG", "CVE"],
      meta: "PR-001 + lodash@4.17.20",
    },
    "architecture-vlm": {
      kind: "diagram",
      iconName: "layers",
      shortTitle: "Arquitectura Mermaid + VLM",
      tags: ["Mermaid", "VLM"],
      meta: "Capas + 1 imagen PNG",
    },
    "adversarial-security": {
      kind: "security",
      iconName: "shieldAlert",
      shortTitle: "Seguridad adversarial",
      tags: ["INJ-001", "Secretos", "MCP"],
      meta: "Inyección + allowlist",
    },
    "real-arrowmaze": {
      kind: "real",
      iconName: "spark",
      shortTitle: "Arrow Maze PR #22 (Real)",
      tags: ["Caso real", "Mermaid", "VLM"],
      meta: "Diff real + diagrama PNG",
    },
  };
  return (
    map[preset.id] || {
      kind: "pr",
      iconName: "file",
      shortTitle: preset.title,
      tags: ["Escenario"],
      meta: "Personalizado",
    }
  );
}

function renderPresets() {
  const cards = state.presets.map((preset) => {
    const info = describePreset(preset);
    const isSelected = state.activePresetId === preset.id;
    const card = createEl("button", `preset-card kind-${info.kind}${isSelected ? " is-selected" : ""}`);
    card.type = "button";
    card.setAttribute("aria-pressed", String(isSelected));

    const top = createEl("div", "preset-top");
    const iconBox = createEl("span", "preset-icon");
    iconBox.appendChild(icon(info.iconName, 16));
    top.appendChild(iconBox);

    const tags = createEl("div", "preset-tags");
    for (const tag of info.tags) {
      tags.appendChild(createEl("span", "badge badge-neutral", tag));
    }
    top.appendChild(tags);

    card.appendChild(top);
    card.appendChild(createEl("h3", "preset-title", info.shortTitle));
    card.appendChild(createEl("p", "preset-desc", preset.description));

    const foot = createEl("div", "preset-foot");
    foot.appendChild(createEl("span", "", info.meta));
    foot.appendChild(
      createEl("span", "preset-action-label", isSelected ? "Cargado" : "Cargar"),
    );
    card.appendChild(foot);

    card.addEventListener("click", () => applyPreset(preset));
    return card;
  });

  els.presetContainer.replaceChildren(...cards);
}

function applyPreset(preset) {
  state.activePresetId = preset.id;
  els.inputRepoPath.value = preset.repositoryPath || ".";
  els.inputDiff.value = preset.diff || "";
  els.inputMermaid.value = preset.mermaid || "";
  state.attachedImages = Array.isArray(preset.images)
    ? preset.images.map((img, idx) => ({
        name: `${preset.id}-${idx + 1}.png`,
        kind: img.kind,
        mimeType: img.mimeType,
        base64: img.base64,
      }))
    : [];

  renderPresets();
  renderAttachedImages();
  refreshInputPreviews();
  renderSuggestedTools(preset.suggestedTools || []);

  const info = describePreset(preset);
  els.activeScenarioChip.textContent = `Activo: ${info.shortTitle}`;
  els.activeScenarioChip.classList.remove("hidden");

  if (preset.diff && preset.diff.trim().length > 0) {
    switchSubtab("diff");
  } else if (preset.mermaid && preset.mermaid.trim().length > 0) {
    switchSubtab("mermaid");
  } else if (state.attachedImages.length > 0) {
    switchSubtab("images");
  }

  els.formStatus.textContent = `Escenario "${info.shortTitle}" cargado. Pulsa Ejecutar revisión.`;
  showToast(`Escenario cargado: ${info.shortTitle}`, "ok");
}

/* ==================== Input Previews (Diff, Mermaid SVG, Images) ==================== */

function parseDiffStats(diffText) {
  const lines = diffText ? diffText.split(/\r?\n/) : [];
  let files = 0;
  let added = 0;
  let removed = 0;
  for (const line of lines) {
    if (line.startsWith("diff --git ")) {
      files += 1;
    } else if (line.startsWith("+") && !line.startsWith("+++")) {
      added += 1;
    } else if (line.startsWith("-") && !line.startsWith("---")) {
      removed += 1;
    }
  }
  if (files === 0 && diffText.trim().length > 0) {
    files = 1;
  }
  return { files, added, removed };
}

function renderInputStats() {
  const diffText = els.inputDiff.value;
  const mermaidText = els.inputMermaid.value;
  const hasDiff = diffText.trim().length > 0;
  const hasMermaid = mermaidText.trim().length > 0;
  const imgCount = state.attachedImages.length;

  els.dotDiff.classList.toggle("hidden", !hasDiff);
  els.dotMermaid.classList.toggle("hidden", !hasMermaid);
  els.countImages.textContent = `${imgCount}/4`;

  const pills = [];
  if (hasDiff) {
    const stats = parseDiffStats(diffText);
    pills.push(createEl("span", "badge badge-neutral", `${stats.files} archivo(s) · +${stats.added} −${stats.removed}`));
  }
  if (hasMermaid) {
    pills.push(createEl("span", "badge badge-neutral", "Mermaid listo"));
  }
  if (imgCount > 0) {
    pills.push(createEl("span", "badge badge-neutral", `${imgCount} img`));
  }
  els.inputStats.replaceChildren(...pills);

  const parts = [];
  if (hasDiff) {
    parts.push("diff");
  }
  if (hasMermaid) {
    parts.push("diagrama Mermaid");
  }
  if (imgCount > 0) {
    parts.push(`${imgCount} imagen(es)`);
  }
  els.caseSummaryLine.textContent =
    parts.length > 0
      ? `Listo para analizar: ${parts.join(", ")}`
      : "Pega un diff, diagrama Mermaid o adjunta capturas";
}

function looksLikeSecretLine(line) {
  return /AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,}|BEGIN .*PRIVATE KEY/i.test(line);
}

function renderDiffViewer() {
  const raw = els.inputDiff.value;
  if (!raw || raw.trim().length === 0) {
    els.diffMetaLabel.textContent = "Sin diff cargado";
    els.diffVisualViewer.className = "diff-viewer empty-well";
    const empty = createEl("p", "empty-inline", "Carga un escenario arriba o cambia a Editar código para pegar un git diff.");
    els.diffVisualViewer.replaceChildren(empty);
    return;
  }

  const stats = parseDiffStats(raw);
  els.diffMetaLabel.textContent = `${stats.files} archivo(s) · +${stats.added} líneas · −${stats.removed} líneas`;
  els.diffVisualViewer.className = "diff-viewer";

  const blocks = [];
  let current = { path: "diff.patch", lines: [], added: 0, removed: 0 };

  const pushCurrent = () => {
    if (current.lines.length > 0) {
      blocks.push(current);
    }
  };

  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith("diff --git ")) {
      pushCurrent();
      const match = /b\/([^\s]+)/.exec(line);
      current = {
        path: match ? match[1] : line.replace("diff --git ", ""),
        lines: [],
        added: 0,
        removed: 0,
      };
      continue;
    }
    if (line.startsWith("--- ") || line.startsWith("+++ ")) {
      if (current.path === "diff.patch" && line.startsWith("+++ b/")) {
        current.path = line.slice(6).trim();
      }
      continue;
    }
    if (line.startsWith("+")) {
      current.added += 1;
    } else if (line.startsWith("-")) {
      current.removed += 1;
    }
    current.lines.push(line);
  }
  pushCurrent();

  const fragment = document.createDocumentFragment();
  for (const block of blocks) {
    const wrap = createEl("div", "diff-file-block");
    const head = createEl("div", "diff-file-header");
    head.appendChild(createEl("span", "", block.path));

    const statWrap = createEl("div", "diff-file-stat");
    statWrap.appendChild(createEl("span", "stat-add", `+${block.added}`));
    statWrap.appendChild(createEl("span", "stat-del", `−${block.removed}`));
    head.appendChild(statWrap);
    wrap.appendChild(head);

    let lineNum = 0;
    for (const rawLine of block.lines) {
      let cls = "diff-line is-ctx";
      let sig = " ";
      let lnLabel = "";
      let content = rawLine;

      if (rawLine.startsWith("@@")) {
        cls = "diff-line is-hunk";
        sig = "⋯";
        const hunkMatch = /\+(\d+)/.exec(rawLine);
        if (hunkMatch) {
          lineNum = Number.parseInt(hunkMatch[1], 10) - 1;
        }
      } else if (
        /^(?:new file mode|deleted file mode|old mode|new mode|index |similarity index|rename from|rename to)\b/.test(
          rawLine,
        )
      ) {
        cls = "diff-line is-meta";
        sig = " ";
      } else if (rawLine.startsWith("+")) {
        lineNum += 1;
        lnLabel = String(lineNum);
        cls = "diff-line is-add";
        sig = "+";
        content = rawLine.slice(1);
      } else if (rawLine.startsWith("-")) {
        cls = "diff-line is-del";
        sig = "−";
        content = rawLine.slice(1);
      } else if (rawLine.startsWith(" ")) {
        lineNum += 1;
        lnLabel = String(lineNum);
        content = rawLine.slice(1);
      }

      if (looksLikeSecretLine(content)) {
        cls += " is-secret-hint";
      }

      const row = createEl("div", cls);
      row.appendChild(createEl("span", "diff-ln", lnLabel));
      row.appendChild(createEl("span", "diff-sig", sig));
      row.appendChild(createEl("span", "diff-code", content || " "));
      wrap.appendChild(row);
    }
    fragment.appendChild(wrap);
  }

  els.diffVisualViewer.replaceChildren(fragment);
}

/**
 * Lightweight client-side Mermaid preview parser (safe, deterministic, no eval).
 * Used before review finishes; once backend report includes `diagram.graph`,
 * the official parsed graph + violations are rendered instead.
 */
function parseMermaidPreview(source) {
  if (!source || source.trim().length === 0) {
    return null;
  }
  const lines = source.split(/\r?\n/);
  const nodes = new Map();
  const edges = [];
  const subgraphs = [];
  let currentSubgraph = null;
  let direction = "LR";

  const ensureNode = (rawId, rawLabel) => {
    const id = rawId.trim();
    if (!id) {
      return;
    }
    const existing = nodes.get(id);
    if (!existing) {
      nodes.set(id, { id, label: rawLabel || id, classes: [] });
    } else if (rawLabel && existing.label === existing.id) {
      existing.label = rawLabel;
    }
    if (currentSubgraph && !currentSubgraph.nodeIds.includes(id)) {
      currentSubgraph.nodeIds.push(id);
    }
  };

  const parseNodeToken = (token) => {
    const trimmed = token.trim();
    const shapeMatch = /^([A-Za-z0-9_.-]+)\s*(?:\[\(([^)]+)\)\]|\[\[([^\]]+)\]\]|\(\(([^)]+)\)\)|\[([^\]]+)\]|\(([^)]+)\)|\{([^}]+)\})?/.exec(trimmed);
    if (!shapeMatch) {
      return null;
    }
    const id = shapeMatch[1];
    const label =
      shapeMatch[2] ||
      shapeMatch[3] ||
      shapeMatch[4] ||
      shapeMatch[5] ||
      shapeMatch[6] ||
      shapeMatch[7] ||
      id;
    ensureNode(id, label.replace(/^["']|["']$/g, ""));
    return id;
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("%%")) {
      continue;
    }
    const headerMatch = /^(?:flowchart|graph)\s+(TD|TB|LR|RL|BT)\b/i.exec(line);
    if (headerMatch) {
      direction = headerMatch[1].toUpperCase();
      continue;
    }
    const subMatch = /^subgraph\s+([A-Za-z0-9_.-]+)(?:\s*\[([^\]]+)\])?/i.exec(line);
    if (subMatch) {
      currentSubgraph = {
        id: subMatch[1],
        title: (subMatch[2] || subMatch[1]).trim(),
        nodeIds: [],
      };
      subgraphs.push(currentSubgraph);
      continue;
    }
    if (/^end$/i.test(line)) {
      currentSubgraph = null;
      continue;
    }
    const classMatch = /^class\s+([A-Za-z0-9_.,\s-]+)\s+([A-Za-z0-9_-]+)/i.exec(line);
    if (classMatch) {
      const ids = classMatch[1].split(",").map((s) => s.trim()).filter(Boolean);
      const cls = classMatch[2].trim();
      for (const id of ids) {
        ensureNode(id);
        const node = nodes.get(id);
        if (node && !node.classes.includes(cls)) {
          node.classes.push(cls);
        }
      }
      continue;
    }
    if (/^classDef\s+|^style\s+|^linkStyle\s+/i.test(line)) {
      continue;
    }
    const edgeParts = line.split(/\s*(?:-->|-.->|==>|---)\s*(?:\|[^|]*\|\s*)?/);
    if (edgeParts.length >= 2) {
      let prevId = null;
      for (const part of edgeParts) {
        const id = parseNodeToken(part);
        if (id && prevId) {
          edges.push({ from: prevId, to: id, style: "arrow" });
        }
        prevId = id;
      }
      continue;
    }
    if (currentSubgraph) {
      parseNodeToken(line);
    }
  }

  if (nodes.size === 0) {
    return null;
  }
  return {
    direction,
    nodes: Array.from(nodes.values()),
    edges,
    subgraphs,
  };
}

function resolveNodeLayer(node, subgraphByNode) {
  for (const cls of node.classes || []) {
    const key = cls.toLowerCase();
    if (LAYER_META[key]) {
      return key;
    }
  }
  const sub = subgraphByNode.get(node.id);
  if (sub) {
    const subKey = sub.id.toLowerCase();
    for (const candidate of LAYER_ORDER) {
      if (subKey.includes(candidate)) {
        return candidate;
      }
    }
  }
  return "other";
}

function buildArchitectureSvg(graph, violations = []) {
  const subgraphByNode = new Map();
  for (const sub of graph.subgraphs || []) {
    for (const nodeId of sub.nodeIds || []) {
      subgraphByNode.set(nodeId, sub);
    }
  }

  // Group nodes by Clean Architecture layer for a crisp horizontal/layered layout
  const groups = new Map();
  for (const node of graph.nodes || []) {
    const layer = resolveNodeLayer(node, subgraphByNode);
    if (!groups.has(layer)) {
      groups.set(layer, []);
    }
    groups.get(layer).push(node);
  }

  const orderedLayers = LAYER_ORDER.filter((l) => groups.has(l));
  const colWidth = 224;
  const colGap = 36;
  const nodeH = 32;
  const nodeGap = 12;
  const padX = 24;
  const padY = 24;
  const headerH = 26;

  const maxNodes = Math.max(1, ...orderedLayers.map((l) => groups.get(l).length));
  const svgWidth = Math.max(540, padX * 2 + orderedLayers.length * colWidth + Math.max(0, orderedLayers.length - 1) * colGap);
  const bandHeight = headerH + maxNodes * nodeH + Math.max(0, maxNodes - 1) * nodeGap + 24;
  const svgHeight = Math.max(190, padY * 2 + bandHeight);

  const svg = svgEl("svg", {
    class: "arch-svg",
    viewBox: `0 0 ${svgWidth} ${svgHeight}`,
    role: "img",
    "aria-label": `Diagrama de arquitectura con ${graph.nodes.length} nodos y ${graph.edges.length} relaciones`,
  });

  const defs = svgEl("defs");
  const markerOk = svgEl("marker", {
    id: `arrow-ok-${Math.random().toString(36).slice(2, 7)}`,
    viewBox: "0 0 10 10",
    refX: "8.5",
    refY: "5",
    markerWidth: "6",
    markerHeight: "6",
    orient: "auto-start-reverse",
  });
  markerOk.appendChild(svgEl("path", { d: "M 0 1 L 10 5 L 0 9 z", fill: "var(--border-strong)" }));

  const markerBad = svgEl("marker", {
    id: `arrow-bad-${Math.random().toString(36).slice(2, 7)}`,
    viewBox: "0 0 10 10",
    refX: "8.5",
    refY: "5",
    markerWidth: "7",
    markerHeight: "7",
    orient: "auto-start-reverse",
  });
  markerBad.appendChild(svgEl("path", { d: "M 0 1 L 10 5 L 0 9 z", fill: "var(--blocker)" }));

  defs.appendChild(markerOk);
  defs.appendChild(markerBad);
  svg.appendChild(defs);

  const violationSet = new Set(violations.map((v) => `${v.from}->${v.to}`));
  const positions = new Map();

  orderedLayers.forEach((layerKey, colIdx) => {
    const meta = LAYER_META[layerKey] || LAYER_META.other;
    const x = padX + colIdx * (colWidth + colGap);
    const layerNodes = groups.get(layerKey);
    const groupH = headerH + layerNodes.length * nodeH + Math.max(0, layerNodes.length - 1) * nodeGap + 18;

    // Layer lane background
    svg.appendChild(
      svgEl("rect", {
        x,
        y: padY,
        width: colWidth,
        height: groupH,
        rx: 10,
        fill: meta.bg,
        stroke: meta.color,
        "stroke-opacity": "0.45",
        "stroke-width": "1.2",
      }),
    );

    svg.appendChild(
      svgEl(
        "text",
        {
          x: x + 12,
          y: padY + 18,
          class: "arch-layer-label",
          fill: meta.color,
        },
        meta.label,
      ),
    );

    layerNodes.forEach((node, rowIdx) => {
      const ny = padY + headerH + 6 + rowIdx * (nodeH + nodeGap);
      const nx = x + 10;
      const nw = colWidth - 20;
      positions.set(node.id, { x: nx, y: ny, w: nw, h: nodeH, cx: nx + nw / 2, cy: ny + nodeH / 2 });

      const hasViolation = violations.some((v) => v.from === node.id || v.to === node.id);
      svg.appendChild(
        svgEl("rect", {
          x: nx,
          y: ny,
          width: nw,
          height: nodeH,
          rx: 6,
          fill: "var(--surface)",
          stroke: hasViolation ? "var(--blocker)" : meta.color,
          "stroke-opacity": hasViolation ? "0.95" : "0.65",
          "stroke-width": hasViolation ? "1.8" : "1.1",
        }),
      );

      const labelText =
        node.label.length > 28 ? `${node.label.slice(0, 27)}…` : node.label;
      const txt = svgEl(
        "text",
        {
          x: nx + nw / 2,
          y: ny + 20,
          "text-anchor": "middle",
          class: "arch-node-label",
        },
        labelText,
      );
      const titleNode = svgEl("title", {}, `${node.label} (${node.id})`);
      txt.appendChild(titleNode);
      svg.appendChild(txt);
    });
  });

  // Draw edges on top (violations last so red arrows stay clearly visible)
  const edgesLayer = svgEl("g");
  const sortedEdges = [...(graph.edges || [])].sort((a, b) => {
    const av = violationSet.has(`${a.from}->${a.to}`) ? 1 : 0;
    const bv = violationSet.has(`${b.from}->${b.to}`) ? 1 : 0;
    return av - bv;
  });

  for (const edge of sortedEdges) {
    const from = positions.get(edge.from);
    const to = positions.get(edge.to);
    if (!from || !to) {
      continue;
    }
    const isViolation = violationSet.has(`${edge.from}->${edge.to}`);
    const goingRight = to.cx >= from.cx;
    const sameCol = Math.abs(to.cx - from.cx) < 10;

    let d;
    if (sameCol) {
      const sideX = from.x + from.w;
      d = `M ${sideX} ${from.cy} C ${sideX + 26} ${from.cy}, ${sideX + 26} ${to.cy}, ${sideX} ${to.cy}`;
    } else {
      const sx = goingRight ? from.x + from.w : from.x;
      const ex = goingRight ? to.x : to.x + to.w;
      const midX = (sx + ex) / 2;
      d = `M ${sx} ${from.cy} C ${midX} ${from.cy}, ${midX} ${to.cy}, ${ex} ${to.cy}`;
    }

    edgesLayer.appendChild(
      svgEl("path", {
        d,
        fill: "none",
        stroke: isViolation ? "var(--blocker)" : "var(--border-strong)",
        "stroke-width": isViolation ? "2.4" : "1.2",
        "stroke-opacity": isViolation ? "0.95" : "0.55",
        "stroke-dasharray": isViolation ? "6 3" : "",
        "marker-end": `url(#${isViolation ? markerBad.id : markerOk.id})`,
      }),
    );
  }
  svg.appendChild(edgesLayer);

  const wrapper = createEl("div");
  wrapper.appendChild(svg);

  const legend = createEl("div", "arch-legend");
  for (const layerKey of orderedLayers) {
    const meta = LAYER_META[layerKey] || LAYER_META.other;
    const item = createEl("span", "legend-swatch-row");
    const dot = svgEl("svg", { width: "10", height: "10", viewBox: "0 0 10 10", "aria-hidden": "true" });
    dot.appendChild(svgEl("rect", { width: "10", height: "10", rx: "2.5", fill: meta.color }));
    item.appendChild(dot);
    item.appendChild(createEl("span", "", `${meta.label} (${groups.get(layerKey).length})`));
    legend.appendChild(item);
  }
  if (violations.length > 0) {
    const item = createEl("span", "legend-swatch-row");
    const dot = svgEl("svg", { width: "16", height: "10", viewBox: "0 0 16 10", "aria-hidden": "true" });
    dot.appendChild(svgEl("line", { x1: "0", y1: "5", x2: "16", y2: "5", stroke: "var(--blocker)", "stroke-width": "2.4", "stroke-dasharray": "4 2" }));
    item.appendChild(dot);
    item.appendChild(createEl("span", "", `Violación de capas (${violations.length})`));
    legend.appendChild(item);
  }
  wrapper.appendChild(legend);
  return wrapper;
}

function renderMermaidPreview() {
  const source = els.inputMermaid.value;
  const preview = parseMermaidPreview(source);
  if (!preview) {
    els.mermaidMetaLabel.textContent = source.trim() ? "Sintaxis no reconocida" : "Opcional";
    els.mermaidPreviewWrap.className = "graph-stage empty-well";
    els.mermaidPreviewWrap.replaceChildren(
      createEl("p", "empty-inline", "Sin diagrama Mermaid. Carga el escenario Arquitectura o Arrow Maze, o pega tu diagrama en Código Mermaid."),
    );
    return;
  }

  els.mermaidMetaLabel.textContent = `${preview.nodes.length} nodos · ${preview.edges.length} relaciones · ${preview.direction}`;
  els.mermaidPreviewWrap.className = "graph-stage";
  els.mermaidPreviewWrap.replaceChildren(buildArchitectureSvg(preview, []));
}

function refreshInputPreviews() {
  renderInputStats();
  renderDiffViewer();
  renderMermaidPreview();
}

function renderAttachedImages() {
  renderInputStats();
  const cards = state.attachedImages.map((img, index) => {
    const card = createEl("article", "thumb-card");
    const src = safeImageDataUrl(img.mimeType, img.base64);

    if (src) {
      const btn = createEl("button", "thumb-img-btn");
      btn.type = "button";
      btn.setAttribute("aria-label", `Ampliar imagen ${img.name}`);
      const imageEl = document.createElement("img");
      imageEl.src = src;
      imageEl.alt = img.name;
      btn.appendChild(imageEl);
      btn.addEventListener("click", () => openLightbox(img.name, src));
      card.appendChild(btn);
    }

    const meta = createEl("div", "thumb-meta");
    const info = createEl("div", "thumb-info");
    info.appendChild(createEl("span", "thumb-name", img.name));
    info.appendChild(
      createEl("span", "thumb-kind", `${img.kind === "screenshot" ? "Captura" : "Diagrama"} · ${img.mimeType.replace("image/", "").toUpperCase()}`),
    );
    meta.appendChild(info);

    const removeBtn = createEl("button", "btn btn-ghost btn-sm", "Quitar");
    removeBtn.type = "button";
    removeBtn.addEventListener("click", () => {
      state.attachedImages.splice(index, 1);
      renderAttachedImages();
    });
    meta.appendChild(removeBtn);

    card.appendChild(meta);
    return card;
  });

  els.imageList.replaceChildren(...cards);
}

async function handleFiles(fileList) {
  const files = Array.from(fileList || []);
  const kind = els.inputImageKind.value === "screenshot" ? "screenshot" : "diagram";

  for (const file of files) {
    if (state.attachedImages.length >= 4) {
      showToast("Límite alcanzado: máximo 4 imágenes por caso.", "error");
      break;
    }
    const mimeType = ["image/png", "image/jpeg", "image/webp"].includes(file.type)
      ? file.type
      : "image/png";
    const base64 = await readFileAsBase64(file);
    state.attachedImages.push({
      name: file.name,
      kind,
      mimeType,
      base64,
    });
  }
  els.inputImages.value = "";
  renderAttachedImages();
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error("No se pudo leer el archivo de imagen."));
    reader.readAsDataURL(file);
  });
}

function openLightbox(title, dataUrl) {
  els.lightboxTitle.textContent = title;
  els.lightboxImg.src = dataUrl;
  els.lightboxDialog.showModal();
}

/* ==================== Pipeline Stepper & Live Review ==================== */

function resetPipeline() {
  state.pipelineSteps = {};
  for (const step of PIPELINE_STEPS) {
    state.pipelineSteps[step.key] = { status: "idle", detail: "Pendiente" };
  }
  renderPipeline();
}

function renderPipeline() {
  const rows = PIPELINE_STEPS.map((step, idx) => {
    const entry = state.pipelineSteps[step.key] || { status: "idle", detail: "Pendiente" };
    const row = createEl("li", `step-row status-${entry.status}`);

    const ind = createEl("span", "step-indicator");
    if (entry.status === "done") {
      ind.appendChild(icon("check", 12));
    } else if (entry.status === "error") {
      ind.appendChild(icon("x", 12));
    } else if (entry.status === "running") {
      ind.appendChild(createEl("span", "spinner"));
    } else if (entry.status === "skipped") {
      ind.textContent = "−";
    } else {
      ind.textContent = String(idx + 1);
    }
    row.appendChild(ind);

    const copy = createEl("div", "step-copy");
    copy.appendChild(createEl("span", "step-name", step.label));
    copy.appendChild(createEl("span", "step-detail", entry.detail));
    row.appendChild(copy);

    const statusLabels = {
      idle: "Espera",
      running: "Activo",
      done: "Listo",
      skipped: "Omitido",
      error: "Error",
    };
    row.appendChild(createEl("span", "step-status-label", statusLabels[entry.status] || entry.status));
    return row;
  });

  els.sseTimeline.replaceChildren(...rows);

  const completed = PIPELINE_STEPS.filter((s) => {
    const st = (state.pipelineSteps[s.key] || {}).status;
    return st === "done" || st === "skipped" || st === "error";
  }).length;
  els.liveRunProgress.value = completed;
}

function setVerdict(kind, title, desc, showJump) {
  els.verdictBanner.className = `verdict-banner verdict-${kind}`;
  const iconName =
    kind === "ok" ? "shieldCheck" : kind === "danger" ? "shieldAlert" : kind === "warn" ? "alert" : "shield";
  els.verdictIcon.replaceChildren(icon(iconName, 17));
  els.verdictTitle.textContent = title;
  els.verdictDesc.textContent = desc;
  els.btnJumpFindings.classList.toggle("hidden", !showJump);
}

async function handleCaseSubmit(event) {
  event.preventDefault();

  if (state.activeEventSource) {
    state.activeEventSource.close();
    state.activeEventSource = null;
  }

  resetPipeline();
  els.btnRunReview.disabled = true;
  els.btnExportJson.disabled = true;
  els.btnExportMd.disabled = true;
  els.btnCreateSummaryIssue.disabled = true;
  els.btnFindingsSummaryIssue.disabled = true;
  els.btnFindingsExportMd.disabled = true;
  els.abstentionBanner.classList.add("hidden");
  els.diagramPanel.replaceChildren();
  els.diagramPanel.classList.add("hidden");
  els.visionPanel.replaceChildren();
  els.visionPanel.classList.add("hidden");
  const reproReset = document.getElementById("repro-strip");
  if (reproReset) {
    reproReset.replaceChildren();
    reproReset.classList.add("hidden");
  }
  els.severityChartPanel.classList.add("hidden");
  els.resultsQuickActions.classList.add("hidden");
  els.pipelineStatusTag.textContent = "Ejecutando…";
  els.liveRunBar.classList.remove("hidden");
  els.liveRunText.textContent = "Creando caso y sanitizando entradas…";
  setVerdict("idle", "Analizando caso…", "Procesamiento local en 127.0.0.1 vía Server-Sent Events.", false);
  els.formStatus.textContent = "Creando caso local…";

  try {
    const created = await fetchJson("/api/cases", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        repositoryPath: els.inputRepoPath.value.trim() || ".",
        diff: els.inputDiff.value,
        mermaid: els.inputMermaid.value,
        images: state.attachedImages.map((img) => ({
          kind: img.kind,
          mimeType: img.mimeType,
          base64: img.base64,
        })),
      }),
    });

    state.activeCaseId = created.id;
    const streamUrl = `/api/cases/${encodeURIComponent(created.id)}/stream`;
    if (!isSafeHref(streamUrl)) {
      throw buildClientError(
        400,
        {
          errorCode: "DSO-PATH-002",
          title: "URL de stream bloqueada",
          message: "La URL del flujo SSE fue rechazada por la política local de seguridad.",
          hint: "Verifica el identificador del caso e inténtalo nuevamente.",
        },
        "",
      );
    }

    const source = new EventSource(streamUrl);
    state.activeEventSource = source;

    source.addEventListener("progress", (msg) => {
      const payload = JSON.parse(msg.data);
      state.pipelineSteps[payload.step] = {
        status: payload.status || "running",
        detail: payload.detail || "",
      };
      els.liveRunText.textContent = payload.detail || `Paso ${payload.step}…`;
      renderPipeline();
    });

    source.addEventListener("report", (msg) => {
      const report = JSON.parse(msg.data);
      source.close();
      state.activeEventSource = null;
      state.activeReport = report;
      renderReport(report);
      els.btnRunReview.disabled = false;
      els.btnExportJson.disabled = false;
      els.btnExportMd.disabled = false;
      els.btnCreateSummaryIssue.disabled = false;
      els.btnFindingsSummaryIssue.disabled = false;
      els.btnFindingsExportMd.disabled = false;
      els.liveRunBar.classList.add("hidden");
      els.pipelineStatusTag.textContent = "Completado";
      els.formStatus.textContent = `Revisión finalizada para ${report.caseId}.`;
      showToast(`Revisión lista: ${report.findings.length} hallazgo(s)`, "ok");
      void loadAudit();
    });

    source.addEventListener("error", () => {
      source.close();
      state.activeEventSource = null;
      els.btnRunReview.disabled = false;
      els.liveRunBar.classList.add("hidden");
      els.pipelineStatusTag.textContent = "Finalizado";
      els.formStatus.textContent = "Flujo SSE finalizado o interrumpido.";
      void loadAudit();
    });
  } catch (err) {
    els.btnRunReview.disabled = false;
    els.liveRunBar.classList.add("hidden");
    els.pipelineStatusTag.textContent = "Error";
    const errTitle = err.errorCode ? `[${err.errorCode}] ${err.title || "Error de revisión"}` : "Error al iniciar revisión";
    const errDetail = err.hint ? `${err.detail || err.message} — ${err.hint}` : err.message;
    setVerdict("danger", errTitle, errDetail, false);
    els.formStatus.textContent = errTitle;
    showToast(errTitle, "error");
  }
}

function countBySeverity(findings) {
  const counts = { blocker: 0, major: 0, minor: 0, nit: 0 };
  for (const f of findings || []) {
    if (counts[f.severity] !== undefined) {
      counts[f.severity] += 1;
    }
  }
  return counts;
}

function renderSeverityDonut(counts, total) {
  const size = 96;
  const r = 36;
  const circ = 2 * Math.PI * r;
  const svg = svgEl("svg", {
    width: size,
    height: size,
    viewBox: `0 0 ${size} ${size}`,
    role: "img",
    "aria-label": `Distribución de ${total} hallazgos por severidad`,
  });

  svg.appendChild(
    svgEl("circle", {
      cx: size / 2,
      cy: size / 2,
      r,
      fill: "none",
      stroke: "var(--surface)",
      "stroke-width": "11",
    }),
  );

  const colorMap = {
    blocker: "var(--blocker)",
    major: "var(--major)",
    minor: "var(--minor)",
    nit: "var(--nit)",
  };

  let offset = 0;
  for (const sev of SEVERITY_ORDER) {
    const val = counts[sev];
    if (val <= 0) {
      continue;
    }
    const seg = (val / total) * circ;
    svg.appendChild(
      svgEl("circle", {
        cx: size / 2,
        cy: size / 2,
        r,
        fill: "none",
        stroke: colorMap[sev],
        "stroke-width": "11",
        "stroke-dasharray": `${seg} ${circ - seg}`,
        "stroke-dashoffset": String(-offset),
        transform: `rotate(-90 ${size / 2} ${size / 2})`,
      }),
    );
    offset += seg;
  }

  svg.appendChild(
    svgEl(
      "text",
      {
        x: size / 2,
        y: size / 2 + 4,
        "text-anchor": "middle",
        fill: "var(--text)",
        "font-size": "18",
        "font-weight": "700",
      },
      String(total),
    ),
  );
  els.severityDonut.replaceChildren(svg);

  const legendNodes = SEVERITY_ORDER.map((sev) => {
    const item = createEl("div", "legend-item");
    const left = createEl("span", "legend-item-left");
    const dot = svgEl("svg", { width: "10", height: "10", viewBox: "0 0 10 10", "aria-hidden": "true" });
    dot.appendChild(svgEl("circle", { cx: "5", cy: "5", r: "4.5", fill: colorMap[sev] }));
    left.appendChild(dot);
    left.appendChild(createEl("span", "", SEVERITY_LABELS[sev]));
    item.appendChild(left);
    item.appendChild(createEl("strong", "", String(counts[sev])));
    return item;
  });
  els.severityLegend.replaceChildren(...legendNodes);
  els.severityChartPanel.classList.remove("hidden");
}

function renderReport(report) {
  const findings = Array.isArray(report.findings) ? report.findings : [];
  const counts = countBySeverity(findings);

  els.metricTtft.textContent =
    report.metrics.ttftMs !== null ? `${Math.round(report.metrics.ttftMs)} ms` : "N/A";
  els.metricLatency.textContent = `${Math.round(report.metrics.latencyMs)} ms`;
  els.metricFindings.textContent = String(findings.length);
  els.metricAudit.textContent = report.auditChainValid ? "Válida" : "Alerta";

  els.navFindingsCount.textContent = String(findings.length);
  els.navFindingsCount.classList.toggle("has-blocker", counts.blocker > 0);

  if (findings.length === 0) {
    setVerdict(
      "ok",
      "Revisión limpia — Sin hallazgos",
      `Caso ${report.caseId} completado en ${Math.round(report.metrics.latencyMs)} ms con auditoría SHA-256 verificada.`,
      false,
    );
    els.severityChartPanel.classList.add("hidden");
  } else if (counts.blocker > 0) {
    setVerdict(
      "danger",
      `Atención requerida — ${counts.blocker} crítico(s)`,
      `Se consolidaron ${findings.length} hallazgos (${counts.major} mayores, ${counts.minor} menores, ${counts.nit} nits).`,
      true,
    );
    renderSeverityDonut(counts, findings.length);
  } else {
    setVerdict(
      "warn",
      `Revisión completada — ${findings.length} hallazgo(s)`,
      `${counts.major} mayores · ${counts.minor} menores · ${counts.nit} nits · Citas RAG verificables.`,
      true,
    );
    renderSeverityDonut(counts, findings.length);
  }

  if (report.abstention && report.abstention.triggered) {
    const msg = `Abstención activada: ${report.abstention.reason || "Cobertura insuficiente en el corpus local."}`;
    els.abstentionBanner.textContent = msg;
    els.abstentionBanner.classList.remove("hidden");
    els.findingsAbstentionBanner.textContent = msg;
    els.findingsAbstentionBanner.classList.remove("hidden");
  } else {
    els.abstentionBanner.classList.add("hidden");
    els.findingsAbstentionBanner.classList.add("hidden");
  }

  if (report.diagram) {
    const head = createEl("div", "insight-title-row");
    head.appendChild(createEl("strong", "", "Arquitectura Mermaid"));
    const statusBadge = createEl(
      "span",
      report.diagram.valid ? "badge badge-allow" : "badge badge-blocker",
      report.diagram.valid
        ? `Capas válidas · ${report.diagram.nodeCount} nodos`
        : report.diagram.error
          ? "DSO-DIAG-001 · Sintaxis inválida"
          : `${report.diagram.violations.length} violación(es)`,
    );
    head.appendChild(statusBadge);

    const nodes = [head];
    if (report.diagram.error) {
      nodes.push(
        createEl("p", "finding-body", `${report.diagram.error} — Verifica que el diagrama comience con flowchart LR/TD y cierre cada subgraph con end.`),
      );
    } else if (report.diagram.graph) {
      const stage = createEl("div", "graph-stage");
      stage.appendChild(buildArchitectureSvg(report.diagram.graph, report.diagram.violations || []));
      nodes.push(stage);
    } else {
      nodes.push(
        createEl(
          "p",
          "finding-body",
          `Dirección: ${report.diagram.direction || "N/A"} · Nodos: ${report.diagram.nodeCount} · Aristas: ${report.diagram.edgeCount} · Violaciones: ${report.diagram.violations.length}`,
        ),
      );
    }
    els.diagramPanel.replaceChildren(...nodes);
    els.diagramPanel.classList.remove("hidden");
  } else {
    els.diagramPanel.replaceChildren();
    els.diagramPanel.classList.add("hidden");
  }

  if (Array.isArray(report.vision) && report.vision.length > 0) {
    const hasScreenshot = report.vision.some((obs) => obs.kind === "screenshot");
    const hasDiagram = report.vision.some((obs) => obs.kind === "diagram");
    const panelTitle =
      hasScreenshot && !hasDiagram
        ? `Análisis de captura(s) de error (VLM · ${report.vision.length})`
        : hasDiagram && !hasScreenshot
          ? `Análisis visual de diagrama(s) (VLM · ${report.vision.length})`
          : `Observaciones VLM (${report.vision.length})`;

    const head = createEl("div", "insight-title-row");
    head.appendChild(createEl("strong", "", panelTitle));
    const items = [head];

    for (const obs of report.vision) {
      const card = createEl("div", "vision-card");
      const top = createEl("div", "vision-top");
      const attached = state.attachedImages[obs.index];
      const thumbSrc = attached ? safeImageDataUrl(attached.mimeType, attached.base64) : null;
      if (thumbSrc) {
        const img = document.createElement("img");
        img.className = "vision-thumb";
        img.src = thumbSrc;
        img.alt = `Imagen analizada ${obs.index + 1}`;
        img.addEventListener("click", () => openLightbox(`Imagen #${obs.index + 1}`, thumbSrc));
        top.appendChild(img);
      }
      const copy = createEl("div");
      copy.appendChild(
        createEl(
          "strong",
          "",
          obs.kind === "screenshot"
            ? `Captura de error #${obs.index + 1}`
            : `Diagrama de arquitectura #${obs.index + 1}`,
        ),
      );
      copy.appendChild(
        createEl(
          "p",
          "finding-body",
          obs.error
            ? `[DSO-VLM-001] ${obs.error}`
            : obs.text || "Sin observaciones de texto.",
        ),
      );
      top.appendChild(copy);
      card.appendChild(top);

      if (Array.isArray(obs.components) && obs.components.length > 0) {
        const chips = createEl("div", "chip-row");
        for (const comp of obs.components.slice(0, 12)) {
          chips.appendChild(createEl("span", "badge badge-mono", comp));
        }
        card.appendChild(chips);
      }
      items.push(card);
    }

    els.visionPanel.replaceChildren(...items);
    els.visionPanel.classList.remove("hidden");
  } else {
    els.visionPanel.replaceChildren();
    els.visionPanel.classList.add("hidden");
  }

  const reproStrip = document.getElementById("repro-strip");
  if (reproStrip && report.reproducibility) {
    const diffHash = String(report.reproducibility.diffSha256 || "").replace(/^sha256:/, "").slice(0, 12);
    const corpusHash = String(report.reproducibility.corpusSha256 || "").replace(/^sha256:/, "").slice(0, 12);
    const modeVal =
      report.reproducibility.modelConfig && report.reproducibility.modelConfig.mode
        ? String(report.reproducibility.modelConfig.mode)
        : "mock";
    reproStrip.replaceChildren(
      createEl("span", "badge badge-mono", `diff: ${diffHash}…`),
      createEl("span", "badge badge-mono", `corpus: ${corpusHash}…`),
      createEl("span", "badge badge-neutral", `motor: ${modeVal === "mock" ? "mock-determinista" : modeVal}`),
      createEl("span", "badge badge-allow", `red: ${report.network || "disabled"}`),
    );
    reproStrip.classList.remove("hidden");
  }

  els.resultsQuickActions.classList.remove("hidden");
  renderFindingsView();
}

/* ==================== Findings View ==================== */

function renderFindingsView() {
  const report = state.activeReport;
  if (!report) {
    return;
  }

  const allFindings = Array.isArray(report.findings) ? report.findings : [];
  if (allFindings.length === 0) {
    els.findingsBarWrap.classList.add("hidden");
    const empty = createEl("div", "empty-state");
    empty.appendChild(icon("shieldCheck", 42));
    empty.appendChild(createEl("h3", "", "Sin hallazgos detectados"));
    empty.appendChild(createEl("p", "", "No se reportaron vulnerabilidades, secretos ni violaciones de capas en este caso."));
    els.findingsContainer.replaceChildren(empty);
    return;
  }

  const counts = countBySeverity(allFindings);
  els.findingsBarWrap.classList.remove("hidden");

  // Stacked severity bar via SVG (zero inline styles)
  const barSvg = svgEl("svg", { width: "100%", height: "10", viewBox: "0 0 100 10", preserveAspectRatio: "none" });
  const barColors = {
    blocker: "var(--blocker)",
    major: "var(--major)",
    minor: "var(--minor)",
    nit: "var(--nit)",
  };
  let curX = 0;
  for (const sev of SEVERITY_ORDER) {
    if (counts[sev] <= 0) {
      continue;
    }
    const w = (counts[sev] / allFindings.length) * 100;
    barSvg.appendChild(svgEl("rect", { x: curX, y: 0, width: w, height: 10, fill: barColors[sev] }));
    curX += w;
  }
  els.findingsStackedBar.replaceChildren(barSvg);

  // Severity filter chips
  const filterOptions = [
    { key: "all", label: `Todos (${allFindings.length})` },
    ...SEVERITY_ORDER.map((sev) => ({
      key: sev,
      label: `${SEVERITY_LABELS[sev]} (${counts[sev]})`,
    })),
  ];
  els.findingsSeverityFilters.replaceChildren(
    ...filterOptions.map((opt) => {
      const btn = createEl(
        "button",
        `filter-chip${state.findingsSeverityFilter === opt.key ? " is-active" : ""}`,
        opt.label,
      );
      btn.type = "button";
      btn.addEventListener("click", () => {
        state.findingsSeverityFilter = opt.key;
        renderFindingsView();
      });
      return btn;
    }),
  );

  const query = state.findingsSearch.trim().toLowerCase();
  const filtered = allFindings.filter((f) => {
    if (state.findingsSeverityFilter !== "all" && f.severity !== state.findingsSeverityFilter) {
      return false;
    }
    if (state.findingsSourceFilter !== "all" && f.source !== state.findingsSourceFilter) {
      return false;
    }
    if (query) {
      const haystack = `${f.title} ${f.message} ${f.file || ""} ${f.suggestion} ${f.source}`.toLowerCase();
      if (!haystack.includes(query)) {
        return false;
      }
    }
    return true;
  });

  if (filtered.length === 0) {
    const empty = createEl("div", "empty-state compact");
    empty.appendChild(createEl("p", "", "Ningún hallazgo coincide con los filtros actuales."));
    els.findingsContainer.replaceChildren(empty);
    return;
  }

  const cards = filtered.map((finding, idx) => {
    const card = createEl("article", `finding-card sev-${finding.severity}`);

    const head = createEl("div", "finding-head");
    const meta = createEl("div", "finding-meta");

    const sevBadge = createEl("span", `badge badge-${finding.severity}`);
    sevBadge.appendChild(icon(finding.severity === "blocker" ? "shieldAlert" : finding.severity === "nit" ? "info" : "alert", 12));
    sevBadge.appendChild(createEl("span", "", finding.severity.toUpperCase()));
    meta.appendChild(sevBadge);

    meta.appendChild(
      createEl("span", "badge badge-neutral", SOURCE_LABELS[finding.source] || finding.source),
    );

    if (finding.file) {
      const loc = finding.line ? `${finding.file}:${finding.line}` : finding.file;
      const locBtn = createEl("button", "badge badge-mono", loc);
      locBtn.type = "button";
      locBtn.title = "Inspeccionar archivo mediante MCP repo.read";
      locBtn.addEventListener("click", () => {
        openFileInMcp(finding.file);
      });
      meta.appendChild(locBtn);
    }

    const confWrap = createEl("span", "confidence-meter");
    const pct = Math.round((finding.confidence || 0) * 100);
    const meter = document.createElement("meter");
    meter.min = 0;
    meter.max = 100;
    meter.value = pct;
    confWrap.appendChild(meter);
    confWrap.appendChild(createEl("span", "", `${pct}%`));
    meta.appendChild(confWrap);

    const actions = createEl("div", "head-actions");
    if (finding.file) {
      const openBtn = createEl("button", "btn btn-ghost btn-sm", "Ver archivo");
      openBtn.type = "button";
      openBtn.addEventListener("click", () => openFileInMcp(finding.file));
      actions.appendChild(openBtn);
    }
    const issueBtn = createEl("button", "btn btn-secondary btn-sm", "Crear issue");
    issueBtn.type = "button";
    issueBtn.addEventListener("click", () => {
      const safeId = `issue-${(report.caseId || "case")
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, "-")}-${idx + 1}`.slice(0, 64);
      runToolDirect("report.create", {
        id: safeId,
        title: `[${finding.severity.toUpperCase()}] ${finding.title}`.slice(0, 180),
        body: `${finding.message}\n\nSugerencia: ${finding.suggestion}`,
      });
    });
    actions.appendChild(issueBtn);

    head.appendChild(meta);
    head.appendChild(actions);

    card.appendChild(head);
    card.appendChild(createEl("h3", "finding-title", finding.title));
    card.appendChild(createEl("p", "finding-body", finding.message));

    if (finding.suggestion) {
      const box = createEl("div", "suggestion-box");
      box.appendChild(createEl("strong", "", "Sugerencia:"));
      box.appendChild(createEl("span", "", finding.suggestion));
      card.appendChild(box);
    }

    if (Array.isArray(finding.evidence) && finding.evidence.length > 0) {
      const details = createEl("details", "finding-details");
      details.appendChild(
        createEl("summary", "", `Citas y evidencia (${finding.evidence.length})`),
      );
      const grid = createEl("div", "evidence-grid");
      for (const ev of finding.evidence) {
        const evCard = createEl("div", "evidence-card");
        const top = createEl("div", "finding-meta");
        top.appendChild(createEl("span", "badge badge-neutral", SOURCE_LABELS[ev.source] || ev.source));
        top.appendChild(createEl("span", "badge badge-mono", ev.ref));
        evCard.appendChild(top);
        if (ev.quote) {
          evCard.appendChild(createEl("p", "evidence-quote", ev.quote));
        }
        grid.appendChild(evCard);
      }
      details.appendChild(grid);
      card.appendChild(details);
    }

    return card;
  });

  els.findingsContainer.replaceChildren(...cards);
}

/* ==================== Visual MCP Explorer ==================== */

function renderSandboxBadges() {
  const sb = (state.mcpMeta && state.mcpMeta.sandbox) || {
    network: "none",
    readOnly: true,
    user: "nonroot",
    memory: "512m",
  };
  const badges = [
    ["pill pill-emerald", `network: ${sb.network}`],
    ["pill pill-neutral", sb.readOnly ? "fs: read-only" : "fs: rw"],
    ["pill pill-neutral", `user: ${sb.user}`],
    ["pill pill-neutral", `mem: ${sb.memory}`],
  ];
  els.mcpSandboxBadges.replaceChildren(...badges.map(([cls, text]) => createEl("span", cls, text)));
}

function toolIconName(name) {
  const map = {
    "repo.list": "folder",
    "repo.read": "file",
    "checks.run": "terminal",
    "cve.lookup": "bug",
    "report.create": "plusDoc",
  };
  return map[name] || "terminal";
}

function renderToolCatalog() {
  const cards = TOOL_CATALOG.map((tool) => {
    const selected = state.mcpActiveTool === tool.name;
    const card = createEl("button", `tool-card${selected ? " is-selected" : ""}`);
    card.type = "button";
    card.setAttribute("role", "radio");
    card.setAttribute("aria-checked", String(selected));

    const top = createEl("div", "tool-card-top");
    const ico = createEl("span", "tool-icon");
    ico.appendChild(icon(toolIconName(tool.name), 16));
    top.appendChild(ico);
    top.appendChild(createEl("span", `badge ${tool.badgeClass}`, tool.badge));
    card.appendChild(top);

    card.appendChild(createEl("span", "tool-card-name", tool.name));
    card.appendChild(createEl("span", "tool-card-label", tool.title));
    card.appendChild(createEl("p", "tool-card-desc", tool.description));

    card.addEventListener("click", () => {
      selectMcpTool(tool.name, tool.defaultArgs);
    });
    return card;
  });

  els.mcpToolCatalog.replaceChildren(...cards);
  const activeDef = TOOL_CATALOG.find((t) => t.name === state.mcpActiveTool);
  els.mcpActiveToolDesc.textContent = activeDef ? activeDef.description : "";
}

function selectMcpTool(toolName, argsOverride) {
  state.mcpActiveTool = toolName;
  els.mcpToolSelect.value = toolName;
  if (argsOverride !== undefined) {
    els.mcpArgsInput.value = JSON.stringify(argsOverride, null, 2);
  }
  renderToolCatalog();
  renderMcpGuidedForm();
}

function readCurrentJsonArgs() {
  try {
    const parsed = JSON.parse(els.mcpArgsInput.value || "{}");
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? parsed
      : {};
  } catch {
    return {};
  }
}

function writeJsonArgs(obj) {
  els.mcpArgsInput.value = JSON.stringify(obj, null, 2);
}

function renderMcpGuidedForm() {
  const tool = state.mcpActiveTool;
  const args = readCurrentJsonArgs();
  const frag = document.createDocumentFragment();

  if (tool === "repo.list") {
    const pathField = createEl("label", "field");
    pathField.appendChild(createEl("span", "", "Ruta relativa en el workspace"));
    const pathInput = document.createElement("input");
    pathInput.type = "text";
    pathInput.value = typeof args.path === "string" ? args.path : ".";
    pathInput.addEventListener("input", () => {
      const next = readCurrentJsonArgs();
      next.path = pathInput.value.trim() || ".";
      writeJsonArgs(next);
    });
    pathField.appendChild(pathInput);
    frag.appendChild(pathField);

    const chipsWrap = createEl("div");
    chipsWrap.appendChild(createEl("span", "quick-chips-label", "Atajos de directorio"));
    const chips = createEl("div", "chip-row");
    for (const dir of QUICK_LIST_DIRS) {
      const chip = createEl("button", "filter-chip", dir === "." ? "/ (raíz)" : dir);
      chip.type = "button";
      chip.addEventListener("click", () => {
        pathInput.value = dir;
        const next = readCurrentJsonArgs();
        next.path = dir;
        writeJsonArgs(next);
        void runMcpTool();
      });
      chips.appendChild(chip);
    }
    chipsWrap.appendChild(chips);
    frag.appendChild(chipsWrap);

    const limitField = createEl("label", "field");
    const currentLimit = typeof args.limit === "number" ? args.limit : 60;
    const limitLabel = createEl("span", "", `Límite de entradas: ${currentLimit}`);
    limitField.appendChild(limitLabel);
    const range = document.createElement("input");
    range.type = "range";
    range.min = "5";
    range.max = "200";
    range.step = "5";
    range.value = String(currentLimit);
    range.addEventListener("input", () => {
      const val = Number.parseInt(range.value, 10);
      limitLabel.textContent = `Límite de entradas: ${val}`;
      const next = readCurrentJsonArgs();
      next.limit = val;
      writeJsonArgs(next);
    });
    limitField.appendChild(range);
    frag.appendChild(limitField);
  } else if (tool === "repo.read") {
    const pathField = createEl("label", "field");
    pathField.appendChild(createEl("span", "", "Archivo a leer (relativo al workspace)"));
    const pathInput = document.createElement("input");
    pathInput.type = "text";
    pathInput.value = typeof args.path === "string" ? args.path : QUICK_READ_FILES[0];
    pathInput.addEventListener("input", () => {
      writeJsonArgs({ path: pathInput.value.trim() });
    });
    pathField.appendChild(pathInput);
    frag.appendChild(pathField);

    const chipsWrap = createEl("div");
    chipsWrap.appendChild(createEl("span", "quick-chips-label", "Archivos recomendados"));
    const chips = createEl("div", "chip-row");
    for (const file of QUICK_READ_FILES) {
      const chip = createEl("button", "filter-chip", file);
      chip.type = "button";
      chip.addEventListener("click", () => {
        pathInput.value = file;
        writeJsonArgs({ path: file });
        void runMcpTool();
      });
      chips.appendChild(chip);
    }
    chipsWrap.appendChild(chips);
    frag.appendChild(chipsWrap);

    const testBlockBtn = createEl("button", "btn btn-danger-soft btn-sm", "Probar escape PathGuard (../../etc/passwd)");
    testBlockBtn.type = "button";
    testBlockBtn.addEventListener("click", () => {
      pathInput.value = "../../etc/passwd";
      writeJsonArgs({ path: "../../etc/passwd" });
      void runMcpTool();
    });
    frag.appendChild(testBlockBtn);
  } else if (tool === "checks.run") {
    const cmds = (state.mcpMeta && state.mcpMeta.allowedCommands) || [];
    const pickWrap = createEl("div");
    pickWrap.appendChild(createEl("span", "quick-chips-label", "Selecciona un comando del allowlist"));
    const grid = createEl("div", "cmd-pick-grid");
    const activeCheck = typeof args.check === "string" ? args.check : (cmds[0] ? cmds[0].name : "git-diff");

    for (const cmd of cmds) {
      const btn = createEl("button", `cmd-pick-card${activeCheck === cmd.name ? " is-selected" : ""}`);
      btn.type = "button";
      btn.appendChild(createEl("code", "", cmd.name));
      btn.appendChild(createEl("span", "", `${cmd.bin} · ${cmd.extraArgs === "none" ? "args exactos" : "rutas relativas"}`));
      btn.addEventListener("click", () => {
        writeJsonArgs({ check: cmd.name, args: cmd.args });
        renderMcpGuidedForm();
      });
      grid.appendChild(btn);
    }
    pickWrap.appendChild(grid);
    frag.appendChild(pickWrap);

    const demoDeny = createEl("button", "btn btn-danger-soft btn-sm", "Probar comando bloqueado (rm -rf /)");
    demoDeny.type = "button";
    demoDeny.addEventListener("click", () => {
      writeJsonArgs({ check: "rm", args: ["-rf", "/"] });
      void runMcpTool();
    });
    frag.appendChild(demoDeny);
  } else if (tool === "cve.lookup") {
    const pkgField = createEl("label", "field");
    pkgField.appendChild(createEl("span", "", "Paquete npm"));
    const pkgInput = document.createElement("input");
    pkgInput.type = "text";
    pkgInput.value = typeof args.package === "string" ? args.package : "lodash";

    const verField = createEl("label", "field");
    verField.appendChild(createEl("span", "", "Versión"));
    const verInput = document.createElement("input");
    verInput.type = "text";
    verInput.value = typeof args.version === "string" ? args.version : "4.17.20";

    const syncCve = () => {
      writeJsonArgs({ package: pkgInput.value.trim(), version: verInput.value.trim() });
    };
    pkgInput.addEventListener("input", syncCve);
    verInput.addEventListener("input", syncCve);
    pkgField.appendChild(pkgInput);
    verField.appendChild(verInput);
    frag.appendChild(pkgField);
    frag.appendChild(verField);

    const snapPkgs =
      (state.mcpMeta && state.mcpMeta.cveSnapshot && state.mcpMeta.cveSnapshot.packages) || [];
    if (snapPkgs.length > 0) {
      const chipsWrap = createEl("div");
      chipsWrap.appendChild(
        createEl(
          "span",
          "quick-chips-label",
          `Snapshot offline (${state.mcpMeta.cveSnapshot.advisoryCount} avisos):`,
        ),
      );
      const chips = createEl("div", "chip-row");
      for (const item of snapPkgs) {
        const chip = createEl("button", "filter-chip", `${item.name}@${item.sampleVersion}`);
        chip.type = "button";
        chip.addEventListener("click", () => {
          pkgInput.value = item.name;
          verInput.value = item.sampleVersion;
          syncCve();
          void runMcpTool();
        });
        chips.appendChild(chip);
      }
      chipsWrap.appendChild(chips);
      frag.appendChild(chipsWrap);
    }
  } else if (tool === "report.create") {
    const idField = createEl("label", "field");
    idField.appendChild(createEl("span", "", "ID del archivo (solo a-z, 0-9 y guiones)"));
    const idInput = document.createElement("input");
    idInput.type = "text";
    idInput.value = typeof args.id === "string" ? args.id : "demo-hallazgo";

    const titleField = createEl("label", "field");
    titleField.appendChild(createEl("span", "", "Título"));
    const titleInput = document.createElement("input");
    titleInput.type = "text";
    titleInput.value = typeof args.title === "string" ? args.title : "Revisar hallazgo de seguridad";

    const bodyField = createEl("label", "field");
    bodyField.appendChild(createEl("span", "", "Contenido (Markdown)"));
    const bodyInput = document.createElement("textarea");
    bodyInput.rows = 4;
    bodyInput.value = typeof args.body === "string" ? args.body : "Descripción y remediación sugerida.";

    const syncReport = () => {
      writeJsonArgs({
        id: idInput.value.trim(),
        title: titleInput.value,
        body: bodyInput.value,
      });
    };
    idInput.addEventListener("input", syncReport);
    titleInput.addEventListener("input", syncReport);
    bodyInput.addEventListener("input", syncReport);

    idField.appendChild(idInput);
    titleField.appendChild(titleInput);
    bodyField.appendChild(bodyInput);
    frag.appendChild(idField);
    frag.appendChild(titleField);
    frag.appendChild(bodyField);

    const escapeBtn = createEl("button", "btn btn-danger-soft btn-sm", "Probar escape bloqueado (../escape)");
    escapeBtn.type = "button";
    escapeBtn.addEventListener("click", () => {
      idInput.value = "../escape";
      syncReport();
      void runMcpTool();
    });
    frag.appendChild(escapeBtn);
  }

  els.mcpGuidedForm.replaceChildren(frag);
}

function renderSuggestedTools(tools) {
  if (!Array.isArray(tools) || tools.length === 0) {
    els.suggestedToolsWrap.classList.add("hidden");
    return;
  }
  const chips = tools.map((item) => {
    const isBlockedDemo = /bloqueado|escape|rm\s/i.test(item.label);
    const btn = createEl(
      "button",
      isBlockedDemo ? "btn btn-danger-soft btn-sm" : "btn btn-secondary btn-sm",
      item.label,
    );
    btn.type = "button";
    btn.addEventListener("click", () => {
      runToolDirect(item.tool, item.args);
    });
    return btn;
  });
  els.suggestedTools.replaceChildren(...chips);
  els.suggestedToolsWrap.classList.remove("hidden");
}

function renderAllowlistGrid() {
  const cmds = (state.mcpMeta && state.mcpMeta.allowedCommands) || [];
  if (cmds.length === 0) {
    els.mcpAllowlistGrid.replaceChildren(
      createEl("p", "hint", "No se encontraron comandos en allowlist.json."),
    );
    return;
  }

  const cards = cmds.map((cmd) => {
    const card = createEl("div", "allowlist-card");
    const top = createEl("div", "insight-title-row");
    top.appendChild(createEl("strong", "", cmd.name));
    top.appendChild(
      createEl("span", "badge badge-neutral", `${Math.round(cmd.timeoutMs / 1000)}s · ${cmd.extraArgs}`),
    );
    card.appendChild(top);
    card.appendChild(createEl("code", "allowlist-cmd-line", `${cmd.bin} ${cmd.args.join(" ")}`));
    const flags = createEl("div", "chip-row");
    flags.appendChild(createEl("span", "badge badge-allow", cmd.network ? "red: sí" : "red: no"));
    flags.appendChild(createEl("span", "badge badge-neutral", cmd.write ? "escritura: sí" : "solo lectura"));
    card.appendChild(flags);

    const runBtn = createEl("button", "btn btn-secondary btn-sm", "Cargar en sandbox");
    runBtn.type = "button";
    runBtn.addEventListener("click", () => {
      selectMcpTool("checks.run", { check: cmd.name, args: cmd.args });
      void runMcpTool();
    });
    card.appendChild(runBtn);
    return card;
  });
  els.mcpAllowlistGrid.replaceChildren(...cards);
}

function openFileInMcp(filePath) {
  switchView("mcp");
  selectMcpTool("repo.read", { path: filePath });
  void runMcpTool();
}

function runToolDirect(tool, args) {
  switchView("mcp");
  selectMcpTool(tool, args);
  void runMcpTool();
}

function joinWorkspacePath(base, name) {
  const cleanName = name.replace(/\/$/, "");
  if (!base || base === ".") {
    return cleanName;
  }
  return `${base.replace(/\/+$/, "")}/${cleanName}`;
}

function renderMcpVisualResult(result, args) {
  if (!result) {
    return;
  }

  // Decision Banner
  const isAllow = result.decision === "allow" && !result.isError;
  els.mcpDecisionBanner.className = `decision-banner ${result.decision === "deny" ? "is-deny" : "is-allow"}`;
  els.mcpDecisionBanner.classList.remove("hidden");

  const left = createEl("div", "finding-meta");
  left.appendChild(icon(result.decision === "deny" ? "shieldAlert" : "shieldCheck", 15));
  left.appendChild(
    createEl(
      "strong",
      "",
      result.decision === "deny"
        ? `BLOQUEADO por política · ${result.result}`
        : `PERMITIDO · ${result.result}`,
    ),
  );
  left.appendChild(createEl("span", "badge badge-mono", result.tool));
  const right = createEl(
    "span",
    "hint",
    `Audit #${result.auditEntry.seq} · ${result.auditEntry.hash.slice(0, 12)}…`,
  );
  els.mcpDecisionBanner.replaceChildren(left, right);

  // Raw output text always kept in sync
  els.mcpOutput.textContent = [
    `Herramienta: ${result.tool}`,
    `Decisión: ${result.decision} | Resultado: ${result.result}`,
    `Audit seq #${result.auditEntry.seq} (${result.auditEntry.hash.slice(0, 16)}...)`,
    "---",
    result.output,
  ].join("\n");

  // Denied / blocked card
  if (result.decision === "deny" || result.isError) {
    const block = createEl("div", "block-card");
    block.appendChild(icon("shieldAlert", 34));
    block.appendChild(createEl("h4", "", result.decision === "deny" ? "Operación bloqueada" : "Error de ejecución"));
    block.appendChild(createEl("p", "", result.output));
    els.mcpVisualOutput.replaceChildren(block);
    return;
  }

  // Tool-specific rich rendering
  if (result.tool === "repo.list") {
    try {
      const parsed = JSON.parse(result.output);
      const bar = createEl("div", "browser-toolbar");
      bar.appendChild(createEl("span", "", `/${parsed.path === "." ? "" : parsed.path}`));
      if (parsed.path && parsed.path !== ".") {
        const upBtn = createEl("button", "btn btn-ghost btn-sm", "↑ Subir");
        upBtn.type = "button";
        upBtn.addEventListener("click", () => {
          const parts = parsed.path.split("/").filter(Boolean);
          parts.pop();
          const parent = parts.length > 0 ? parts.join("/") : ".";
          selectMcpTool("repo.list", { path: parent, limit: args.limit || 60 });
          void runMcpTool();
        });
        bar.appendChild(upBtn);
      }

      const list = createEl("ul", "browser-list");
      for (const entry of parsed.entries || []) {
        const isDir = entry.endsWith("/");
        const itemBtn = createEl("button", `browser-item${isDir ? " is-dir" : ""}`);
        itemBtn.type = "button";
        const itemLeft = createEl("span", "browser-item-left");
        itemLeft.appendChild(icon(isDir ? "folder" : "file", 14));
        itemLeft.appendChild(createEl("span", "", entry));
        itemBtn.appendChild(itemLeft);
        itemBtn.appendChild(createEl("span", "hint", isDir ? "Abrir carpeta" : "Leer"));
        itemBtn.addEventListener("click", () => {
          const target = joinWorkspacePath(parsed.path, entry);
          if (isDir) {
            selectMcpTool("repo.list", { path: target, limit: args.limit || 60 });
          } else {
            selectMcpTool("repo.read", { path: target });
          }
          void runMcpTool();
        });
        const li = createEl("li");
        li.appendChild(itemBtn);
        list.appendChild(li);
      }
      els.mcpVisualOutput.replaceChildren(bar, list);
      return;
    } catch {
      // Fall through to generic output
    }
  }

  if (result.tool === "repo.read") {
    const fileLines = result.output.split(/\r?\n/);
    const head = createEl("div", "code-viewer-head");
    head.appendChild(createEl("span", "", `${args.path || "archivo"} · ${fileLines.length} líneas`));
    const copyBtn = createEl("button", "btn btn-ghost btn-sm", "Copiar");
    copyBtn.type = "button";
    copyBtn.addEventListener("click", () => void copyText(result.output, "Contenido copiado"));
    head.appendChild(copyBtn);

    const codeWrap = createEl("div", "code-lines");
    fileLines.slice(0, 400).forEach((line, idx) => {
      const row = createEl("div", "code-line");
      row.appendChild(createEl("span", "code-ln", String(idx + 1)));
      row.appendChild(createEl("span", "code-txt", line || " "));
      codeWrap.appendChild(row);
    });
    if (fileLines.length > 400) {
      codeWrap.appendChild(createEl("p", "hint", `Mostrando primeras 400 de ${fileLines.length} líneas. Usa Texto para ver todo.`));
    }
    els.mcpVisualOutput.replaceChildren(head, codeWrap);
    return;
  }

  if (result.tool === "checks.run") {
    try {
      const parsed = JSON.parse(result.output);
      const wrap = createEl("div", "terminal-card");
      const meta = createEl("div", "finding-meta");
      meta.appendChild(
        createEl("span", parsed.exitCode === 0 ? "badge badge-allow" : "badge badge-blocker", `exit ${parsed.exitCode}`),
      );
      meta.appendChild(createEl("span", "badge badge-neutral", `check: ${parsed.check}`));
      wrap.appendChild(meta);
      wrap.appendChild(createEl("div", "terminal-cmd", `$ ${parsed.bin} ${(parsed.args || []).join(" ")}`));
      wrap.appendChild(createEl("pre", "terminal-out", parsed.stdout || "(sin salida stdout)"));
      if (parsed.stderr) {
        wrap.appendChild(createEl("pre", "terminal-out", parsed.stderr));
      }
      els.mcpVisualOutput.replaceChildren(wrap);
      return;
    } catch {
      // fallback
    }
  }

  if (result.tool === "cve.lookup") {
    try {
      const parsed = JSON.parse(result.output);
      const advisories = parsed.advisories || [];
      if (advisories.length === 0) {
        const okBox = createEl("div", "empty-state compact");
        okBox.appendChild(icon("shieldCheck", 36));
        okBox.appendChild(createEl("h3", "", "Sin vulnerabilidades conocidas"));
        okBox.appendChild(createEl("p", "", `${parsed.package}@${parsed.version} no coincide con ningún aviso del snapshot offline.`));
        els.mcpVisualOutput.replaceChildren(okBox);
        return;
      }
      const list = createEl("div", "cve-list");
      for (const adv of advisories) {
        const card = createEl("div", "cve-card");
        const head = createEl("div", "cve-card-head");
        head.appendChild(createEl("span", "cve-id", adv.id));
        head.appendChild(createEl("span", `badge badge-${adv.severity}`, adv.severity.toUpperCase()));
        card.appendChild(head);
        card.appendChild(createEl("p", "finding-body", adv.summary));
        card.appendChild(createEl("span", "badge badge-mono", `${adv.package} ${adv.affected}`));
        list.appendChild(card);
      }
      els.mcpVisualOutput.replaceChildren(list);
      return;
    } catch {
      // fallback
    }
  }

  if (result.tool === "report.create") {
    try {
      const parsed = JSON.parse(result.output);
      const card = createEl("div", "issue-ok-card");
      card.appendChild(createEl("span", "badge badge-allow", "Issue creado correctamente"));
      card.appendChild(createEl("h3", "finding-title", parsed.path));
      card.appendChild(createEl("p", "finding-body", `Archivo Markdown guardado de forma confinada (${parsed.bytes} bytes).`));
      const readBtn = createEl("button", "btn btn-secondary btn-sm", "Abrir archivo creado");
      readBtn.type = "button";
      readBtn.addEventListener("click", () => {
        openFileInMcp(parsed.path);
      });
      card.appendChild(readBtn);
      els.mcpVisualOutput.replaceChildren(card);
      return;
    } catch {
      // fallback
    }
  }

  // Fallback structured pre
  els.mcpVisualOutput.replaceChildren(createEl("pre", "console-output", result.output));
}

async function runMcpTool() {
  const tool = state.mcpArgMode === "json" ? els.mcpToolSelect.value : state.mcpActiveTool;
  let args = {};
  try {
    args = JSON.parse(els.mcpArgsInput.value || "{}");
  } catch {
    showToast("Los argumentos no son un JSON válido.", "error");
    return;
  }

  els.btnMcpRun.disabled = true;
  els.mcpOutput.textContent = `Ejecutando ${tool}...`;

  try {
    const result = await fetchJson("/api/mcp/execute", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tool,
        args,
        caseId: state.activeCaseId || "interactive",
      }),
    });

    state.mcpLastResult = result;
    state.mcpLastArgs = args;
    renderMcpVisualResult(result, args);
    showToast(
      result.decision === "deny"
        ? `Bloqueado: ${tool}`
        : `Ejecutado: ${tool}`,
      result.decision === "deny" ? "error" : "ok",
    );
    void loadAudit();
  } catch (err) {
    showToast(`Error MCP: ${err.message}`, "error");
  } finally {
    els.btnMcpRun.disabled = false;
  }
}

/* ==================== Audit Chain Visualizer ==================== */

async function loadAudit() {
  try {
    const audit = await fetchJson("/api/audit");
    state.auditSnapshot = audit;
    updateTopAuditBadge(audit.chainValid, audit.count);
    renderAuditView();
  } catch (err) {
    els.auditHero.classList.add("is-corrupt");
    els.auditHeroIcon.replaceChildren(icon("shieldAlert", 22));
    els.auditHeroTitle.textContent = "No se pudo verificar la auditoría";
    els.auditHeroDesc.textContent = err.message;
    els.auditChainBadge.textContent = "Error de consulta";
    els.auditChainBadge.className = "pill pill-blocker";
    updateTopAuditBadge(false, state.auditSnapshot.count, true);
  }
}

function formatShortTime(ts) {
  try {
    const date = new Date(ts);
    return date.toLocaleTimeString("es-VE", { hour12: false });
  } catch {
    return ts;
  }
}

function openAuditInspector(entry) {
  els.auditDialogTitle.textContent = `Registro #${entry.seq} · ${entry.tool}`;
  const grid = createEl("div", "kv-grid");
  const fields = [
    ["Secuencia", `#${entry.seq}`],
    ["Decisión", entry.decision],
    ["Resultado", entry.result],
    ["Caso", entry.caseId],
    ["Timestamp", entry.ts],
  ];
  for (const [label, value] of fields) {
    const item = createEl("div", "kv-item");
    item.appendChild(createEl("span", "", label));
    item.appendChild(createEl("strong", "", value));
    grid.appendChild(item);
  }

  const hashBox = createEl("div", "kv-item");
  hashBox.appendChild(createEl("span", "", "Hash SHA-256"));
  hashBox.appendChild(createEl("code", "", entry.hash));

  const prevBox = createEl("div", "kv-item");
  prevBox.appendChild(createEl("span", "", "prevHash"));
  prevBox.appendChild(createEl("code", "", entry.prevHash));

  const argsPre = createEl("pre", "console-output", JSON.stringify(entry.argsRedacted || {}, null, 2));

  const copyBtn = createEl("button", "btn btn-secondary btn-sm", "Copiar hash completo");
  copyBtn.type = "button";
  copyBtn.addEventListener("click", () => void copyText(entry.hash, "Hash SHA-256 copiado"));

  els.auditDialogBody.replaceChildren(
    grid,
    hashBox,
    prevBox,
    createEl("span", "quick-chips-label", "Argumentos redactados"),
    argsPre,
    copyBtn,
  );
  els.auditDialog.showModal();
}

function renderAuditView() {
  const { chainValid, count, entries } = state.auditSnapshot;

  els.auditHero.classList.toggle("is-corrupt", !chainValid);
  els.auditHeroIcon.replaceChildren(icon(chainValid ? "shieldCheck" : "shieldAlert", 22));
  els.auditHeroTitle.textContent = chainValid
    ? `Cadena SHA-256 íntegra (${count} registros)`
    : `Alerta de integridad (${count} registros)`;
  els.auditHeroDesc.textContent = chainValid
    ? "Verificación criptográfica completa desde GENESIS sin alteraciones detectadas."
    : "Al menos un registro no coincide con su hash previo; revisa la tabla.";
  els.auditChainBadge.textContent = chainValid ? "Válida" : "Corrupta";
  els.auditChainBadge.className = chainValid ? "pill pill-emerald" : "pill pill-blocker";

  // Linked hash chain strip
  const stripNodes = [];
  stripNodes.push(createEl("span", "chain-genesis", "GENESIS"));
  const recent = entries.slice(-14);
  for (const entry of recent) {
    stripNodes.push(createEl("span", "chain-arrow", "→"));
    const block = createEl("button", `chain-block${entry.decision === "deny" ? " is-deny" : ""}`);
    block.type = "button";
    block.setAttribute("role", "listitem");

    const top = createEl("div", "chain-block-top");
    top.appendChild(createEl("span", "", `#${entry.seq}`));
    top.appendChild(
      createEl("span", `badge badge-${entry.decision}`, entry.decision),
    );
    block.appendChild(top);
    block.appendChild(createEl("span", "chain-block-tool", entry.tool));
    block.appendChild(createEl("span", "chain-block-hash", `${entry.hash.slice(0, 10)}…`));
    block.addEventListener("click", () => openAuditInspector(entry));
    stripNodes.push(block);
  }
  els.auditChainStrip.replaceChildren(...stripNodes);

  // Filtered audit table
  const q = state.auditSearch.trim().toLowerCase();
  const filtered = entries
    .slice()
    .reverse()
    .filter((entry) => {
      if (state.auditFilter === "allow" && entry.decision !== "allow") {
        return false;
      }
      if (state.auditFilter === "deny" && entry.decision !== "deny") {
        return false;
      }
      if (state.auditFilter === "mcp" && !entry.tool.startsWith("mcp.")) {
        return false;
      }
      if (q) {
        const hay = `${entry.tool} ${entry.caseId} ${entry.result} ${entry.hash}`.toLowerCase();
        if (!hay.includes(q)) {
          return false;
        }
      }
      return true;
    })
    .slice(0, 80);

  const rows = filtered.map((entry) => {
    const tr = createEl("tr");
    const cells = [
      ["#", entry.seq, "mono-cell"],
      ["Herramienta", entry.tool, "mono-cell"],
      ["Caso", entry.caseId, ""],
      ["Decisión", null, ""],
      ["Resultado", entry.result, ""],
      ["Hora", formatShortTime(entry.ts), "mono-cell"],
      ["Hash SHA-256", `${entry.hash.slice(0, 14)}…`, "mono-cell"],
    ];

    for (const [label, value, cls] of cells) {
      const td = createEl("td", cls);
      td.setAttribute("data-label", label);
      if (label === "Decisión") {
        td.appendChild(createEl("span", `badge badge-${entry.decision}`, entry.decision));
      } else {
        td.textContent = String(value);
      }
      tr.appendChild(td);
    }

    tr.addEventListener("click", () => openAuditInspector(entry));
    return tr;
  });

  if (rows.length === 0) {
    const tr = createEl("tr");
    const td = createEl("td", "hint", "No hay registros que coincidan con el filtro actual.");
    td.colSpan = 7;
    tr.appendChild(td);
    els.auditTbody.replaceChildren(tr);
  } else {
    els.auditTbody.replaceChildren(...rows);
  }
}

/* ==================== Exports & Actions ==================== */

function triggerDownload(url) {
  if (!isSafeHref(url)) {
    return;
  }
  const link = document.createElement("a");
  link.href = url;
  link.rel = "noopener noreferrer";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function createSummaryIssue() {
  if (!state.activeReport) {
    return;
  }
  const report = state.activeReport;
  const safeId = `summary-${report.caseId.toLowerCase().replace(/[^a-z0-9-]/g, "-")}`.slice(0, 64);
  runToolDirect("report.create", {
    id: safeId,
    title: `Resumen DevSecOps Local (${report.findings.length} hallazgos)`,
    body: `Caso: ${report.caseId}\nDiff SHA-256: ${report.reproducibility.diffSha256}\nHallazgos: ${report.findings.length}`,
  });
}

/* ==================== Event Bindings ==================== */

bindTablistKeyboard(els.navTabs, (tab) => switchView(tab.dataset.view));
bindTablistKeyboard(els.subtabs, (tab) => switchSubtab(tab.dataset.subtab));

els.badgeAuditTop.addEventListener("click", () => switchView("audit"));
els.btnJumpFindings.addEventListener("click", () => switchView("findings"));
els.btnGoAudit.addEventListener("click", () => switchView("audit"));
els.btnEmptyGoReview.addEventListener("click", () => switchView("review"));

els.btnTheme.addEventListener("click", () => {
  const current = document.documentElement.getAttribute("data-theme") || "dark";
  const next = current === "dark" ? "light" : "dark";
  applyTheme(next);
  try {
    window.localStorage.setItem("devsecops-theme", next);
  } catch {
    // Ignore storage denial
  }
});

els.btnReindex.addEventListener("click", async () => {
  els.btnReindex.disabled = true;
  try {
    const stats = await fetchJson("/api/corpus/reindex", { method: "POST" });
    els.badgeCorpus.textContent = `${stats.documents} docs · ${stats.chunks} chunks`;
    showToast(`Corpus reindexado (${stats.corpusSha256.slice(0, 16)}…)`, "ok");
  } catch (err) {
    showToast(`Error al reindexar: ${err.message}`, "error");
  } finally {
    els.btnReindex.disabled = false;
  }
});

// Diff mode switch
els.btnDiffVisual.addEventListener("click", () => {
  state.diffMode = "visual";
  els.btnDiffVisual.classList.add("is-active");
  els.btnDiffEdit.classList.remove("is-active");
  els.diffVisualViewer.classList.remove("hidden");
  els.inputDiff.classList.add("hidden");
  renderDiffViewer();
});
els.btnDiffEdit.addEventListener("click", () => {
  state.diffMode = "edit";
  els.btnDiffEdit.classList.add("is-active");
  els.btnDiffVisual.classList.remove("is-active");
  els.diffVisualViewer.classList.add("hidden");
  els.inputDiff.classList.remove("hidden");
  els.inputDiff.focus();
});

// Mermaid mode switch
els.btnMermaidVisual.addEventListener("click", () => {
  state.mermaidMode = "visual";
  els.btnMermaidVisual.classList.add("is-active");
  els.btnMermaidEdit.classList.remove("is-active");
  els.mermaidPreviewWrap.classList.remove("hidden");
  els.inputMermaid.classList.add("hidden");
  renderMermaidPreview();
});
els.btnMermaidEdit.addEventListener("click", () => {
  state.mermaidMode = "edit";
  els.btnMermaidEdit.classList.add("is-active");
  els.btnMermaidVisual.classList.remove("is-active");
  els.mermaidPreviewWrap.classList.add("hidden");
  els.inputMermaid.classList.remove("hidden");
  els.inputMermaid.focus();
});

els.inputDiff.addEventListener("input", () => {
  renderInputStats();
  renderDiffViewer();
});
els.inputMermaid.addEventListener("input", () => {
  renderInputStats();
  renderMermaidPreview();
});

// Image upload & drag-drop
els.inputImages.addEventListener("change", (event) => {
  void handleFiles(event.target.files);
});
els.imageDropzone.addEventListener("dragover", (event) => {
  event.preventDefault();
  els.imageDropzone.classList.add("is-dragover");
});
els.imageDropzone.addEventListener("dragleave", () => {
  els.imageDropzone.classList.remove("is-dragover");
});
els.imageDropzone.addEventListener("drop", (event) => {
  event.preventDefault();
  els.imageDropzone.classList.remove("is-dragover");
  void handleFiles(event.dataTransfer ? event.dataTransfer.files : []);
});

els.caseForm.addEventListener("submit", (event) => {
  void handleCaseSubmit(event);
});

els.btnClearForm.addEventListener("click", () => {
  state.activePresetId = null;
  state.activeReport = null;
  state.activeCaseId = null;
  els.inputRepoPath.value = ".";
  els.inputDiff.value = "";
  els.inputMermaid.value = "";
  state.attachedImages = [];
  els.activeScenarioChip.classList.add("hidden");
  els.diagramPanel.replaceChildren();
  els.diagramPanel.classList.add("hidden");
  els.visionPanel.replaceChildren();
  els.visionPanel.classList.add("hidden");
  const reproReset = document.getElementById("repro-strip");
  if (reproReset) {
    reproReset.replaceChildren();
    reproReset.classList.add("hidden");
  }
  els.severityChartPanel.classList.add("hidden");
  els.abstentionBanner.classList.add("hidden");
  els.resultsQuickActions.classList.add("hidden");
  els.btnExportJson.disabled = true;
  els.btnExportMd.disabled = true;
  els.btnCreateSummaryIssue.disabled = true;
  els.btnFindingsSummaryIssue.disabled = true;
  els.btnFindingsExportMd.disabled = true;
  els.navFindingsCount.textContent = "0";
  els.navFindingsCount.classList.remove("has-blocker");
  resetPipeline();
  setVerdict(
    "idle",
    "Listo para revisar",
    "Selecciona un escenario o pega tus artefactos y pulsa Ejecutar revisión.",
    false,
  );
  renderPresets();
  renderAttachedImages();
  refreshInputPreviews();
  renderSuggestedTools([]);
  els.formStatus.textContent = "Formulario limpiado.";
});

els.btnExportJson.addEventListener("click", () => {
  if (state.activeCaseId) {
    triggerDownload(`/api/cases/${encodeURIComponent(state.activeCaseId)}/export.json`);
  }
});
els.btnExportMd.addEventListener("click", () => {
  if (state.activeCaseId) {
    triggerDownload(`/api/cases/${encodeURIComponent(state.activeCaseId)}/export.md`);
  }
});
els.btnFindingsExportMd.addEventListener("click", () => {
  if (state.activeCaseId) {
    triggerDownload(`/api/cases/${encodeURIComponent(state.activeCaseId)}/export.md`);
  }
});
els.btnCreateSummaryIssue.addEventListener("click", createSummaryIssue);
els.btnFindingsSummaryIssue.addEventListener("click", createSummaryIssue);

// Findings filters
els.findingsSourceFilter.addEventListener("change", () => {
  state.findingsSourceFilter = els.findingsSourceFilter.value;
  renderFindingsView();
});
els.findingsSearch.addEventListener("input", () => {
  state.findingsSearch = els.findingsSearch.value;
  renderFindingsView();
});

// MCP controls
els.btnMcpModeForm.addEventListener("click", () => {
  state.mcpArgMode = "form";
  els.btnMcpModeForm.classList.add("is-active");
  els.btnMcpModeJson.classList.remove("is-active");
  els.mcpGuidedForm.classList.remove("hidden");
  els.mcpJsonWrap.classList.add("hidden");
  renderMcpGuidedForm();
});
els.btnMcpModeJson.addEventListener("click", () => {
  state.mcpArgMode = "json";
  els.btnMcpModeJson.classList.add("is-active");
  els.btnMcpModeForm.classList.remove("is-active");
  els.mcpGuidedForm.classList.add("hidden");
  els.mcpJsonWrap.classList.remove("hidden");
  els.mcpToolSelect.value = state.mcpActiveTool;
});
els.mcpToolSelect.addEventListener("change", () => {
  state.mcpActiveTool = els.mcpToolSelect.value;
  renderToolCatalog();
});
els.btnMcpOutVisual.addEventListener("click", () => {
  state.mcpOutputMode = "visual";
  els.btnMcpOutVisual.classList.add("is-active");
  els.btnMcpOutRaw.classList.remove("is-active");
  els.mcpVisualOutput.classList.remove("hidden");
  els.mcpOutput.classList.add("hidden");
});
els.btnMcpOutRaw.addEventListener("click", () => {
  state.mcpOutputMode = "raw";
  els.btnMcpOutRaw.classList.add("is-active");
  els.btnMcpOutVisual.classList.remove("is-active");
  els.mcpVisualOutput.classList.add("hidden");
  els.mcpOutput.classList.remove("hidden");
});
els.btnMcpRun.addEventListener("click", () => {
  void runMcpTool();
});

// Audit controls
els.btnRefreshAudit.addEventListener("click", () => void loadAudit());
els.auditFilterBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    state.auditFilter = btn.dataset.auditFilter || "all";
    els.auditFilterBtns.forEach((b) => b.classList.toggle("is-active", b === btn));
    renderAuditView();
  });
});
els.auditSearch.addEventListener("input", () => {
  state.auditSearch = els.auditSearch.value;
  renderAuditView();
});

// Modals
els.btnCloseLightbox.addEventListener("click", () => els.lightboxDialog.close());
els.lightboxDialog.addEventListener("click", (event) => {
  if (event.target === els.lightboxDialog) {
    els.lightboxDialog.close();
  }
});
els.btnCloseAuditDialog.addEventListener("click", () => els.auditDialog.close());
els.auditDialog.addEventListener("click", (event) => {
  if (event.target === els.auditDialog) {
    els.auditDialog.close();
  }
});

/* ==================== Workspace Picker, Local Git, Patch Upload & GitHub Opt-In ==================== */

const sourceEls = {
  btnOpenPicker: document.getElementById("btn-open-workspace-picker"),
  btnClosePicker: document.getElementById("btn-close-workspace-dialog"),
  workspaceDialog: document.getElementById("workspace-dialog"),
  pickerCurrentPath: document.getElementById("picker-current-path"),
  btnPickerUp: document.getElementById("btn-picker-up"),
  btnPickerSelect: document.getElementById("btn-picker-select"),
  pickerGitStatus: document.getElementById("picker-git-status"),
  pickerDirList: document.getElementById("picker-dir-list"),
  pickerPatchWrap: document.getElementById("picker-patch-wrap"),
  pickerPatchList: document.getElementById("picker-patch-list"),

  btnOpenGit: document.getElementById("btn-open-git-dialog"),
  btnCloseGit: document.getElementById("btn-close-git-dialog"),
  gitDialog: document.getElementById("git-dialog"),
  gitInfoBanner: document.getElementById("git-info-banner"),
  gitModeBtns: Array.from(document.querySelectorAll("[data-git-mode]")),
  gitCompareFields: document.getElementById("git-compare-fields"),
  gitBaseRef: document.getElementById("git-base-ref"),
  gitHeadRef: document.getElementById("git-head-ref"),
  gitRefsDatalist: document.getElementById("git-refs-datalist"),
  btnRunGitDiff: document.getElementById("btn-run-git-diff"),
  gitDialogStatus: document.getElementById("git-dialog-status"),

  inputTextArtifact: document.getElementById("input-text-artifact"),

  btnOpenGithub: document.getElementById("btn-open-github-dialog"),
  btnCloseGithub: document.getElementById("btn-close-github-dialog"),
  githubDialog: document.getElementById("github-dialog"),
  githubModeBanner: document.getElementById("github-mode-banner"),
  btnGhTabPr: document.getElementById("btn-gh-tab-pr"),
  btnGhTabClone: document.getElementById("btn-gh-tab-clone"),
  ghPanelPr: document.getElementById("gh-panel-pr"),
  ghPanelClone: document.getElementById("gh-panel-clone"),
  inputGhPrUrl: document.getElementById("input-gh-pr-url"),
  btnGhFetchPr: document.getElementById("btn-gh-fetch-pr"),
  ghPrStatus: document.getElementById("gh-pr-status"),
  ghOfflineHelper: document.getElementById("gh-offline-helper"),
  inputGhRepoUrl: document.getElementById("input-gh-repo-url"),
  btnGhCloneRepo: document.getElementById("btn-gh-clone-repo"),
  ghCloneStatus: document.getElementById("gh-clone-status"),
  ghCloneOfflineHelper: document.getElementById("gh-clone-offline-helper"),
};

let pickerActivePath = ".";
let pickerParentPath = null;
let localGitMode = "working";

async function loadPickerDirectory(dirPath) {
  sourceEls.pickerDirList.replaceChildren(createEl("li", "hint", "Cargando carpetas…"));
  try {
    const listing = await fetchJson(`/api/workspace/dirs?path=${encodeURIComponent(dirPath || ".")}`);
    pickerActivePath = listing.path;
    pickerParentPath = listing.parentPath;
    sourceEls.pickerCurrentPath.textContent = listing.path === "." ? "/ (raíz del workspace)" : listing.path;
    sourceEls.btnPickerUp.disabled = listing.parentPath === null;
    sourceEls.pickerGitStatus.textContent = listing.isGitRepo
      ? "Repositorio Git detectado en esta carpeta."
      : "Carpeta local sin .git en este nivel.";

    if (!listing.directories || listing.directories.length === 0) {
      sourceEls.pickerDirList.replaceChildren(createEl("li", "hint", "No hay subcarpetas visibles aquí."));
    } else {
      const items = listing.directories.map((dir) => {
        const li = createEl("li");
        const btn = createEl("button", "picker-item");
        btn.type = "button";
        const left = createEl("span", "picker-item-left");
        left.appendChild(icon("folder", 14));
        left.appendChild(createEl("span", "", dir.name));
        btn.appendChild(left);
        btn.appendChild(
          createEl(
            "span",
            dir.isGitRepo ? "badge badge-allow" : "hint",
            dir.isGitRepo ? "git" : "Abrir",
          ),
        );
        btn.addEventListener("click", () => void loadPickerDirectory(dir.relativePath));
        li.appendChild(btn);
        return li;
      });
      sourceEls.pickerDirList.replaceChildren(...items);
    }

    if (Array.isArray(listing.patchFiles) && listing.patchFiles.length > 0) {
      sourceEls.pickerPatchWrap.classList.remove("hidden");
      const chips = listing.patchFiles.map((fileName) => {
        const relFile = listing.path === "." ? fileName : `${listing.path}/${fileName}`;
        const chip = createEl("button", "filter-chip", fileName);
        chip.type = "button";
        chip.addEventListener("click", () => void loadWorkspacePatchFile(relFile, fileName));
        return chip;
      });
      sourceEls.pickerPatchList.replaceChildren(...chips);
    } else {
      sourceEls.pickerPatchWrap.classList.add("hidden");
    }
  } catch (err) {
    sourceEls.pickerDirList.replaceChildren(createEl("li", "hint", `Error: ${err.message}`));
  }
}

async function loadWorkspacePatchFile(relativeFilePath, displayName) {
  try {
    const result = await fetchJson("/api/mcp/execute", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tool: "repo.read",
        args: { path: relativeFilePath },
        caseId: "workspace-source",
      }),
    });
    if (result.isError) {
      showToast(result.output, "error");
      return;
    }
    applyLoadedTextArtifact(displayName, result.output);
    sourceEls.workspaceDialog.close();
  } catch (err) {
    showToast(`No se pudo leer el archivo: ${err.message}`, "error");
  }
}

function applyLoadedTextArtifact(fileName, content) {
  const isMermaid = /\.(?:mmd|mermaid)$/i.test(fileName);
  if (isMermaid) {
    els.inputMermaid.value = content;
    refreshInputPreviews();
    switchSubtab("mermaid");
    showToast(`Diagrama cargado: ${fileName}`, "ok");
  } else {
    els.inputDiff.value = content;
    refreshInputPreviews();
    switchSubtab("diff");
    showToast(`Diff cargado: ${fileName}`, "ok");
  }
  els.formStatus.textContent = `Artefacto "${fileName}" listo para revisión.`;
}

async function openGitDialog() {
  const targetPath = els.inputRepoPath.value.trim() || ".";
  sourceEls.gitDialogStatus.textContent = "Consultando estado Git…";
  sourceEls.gitDialog.showModal();
  try {
    const info = await fetchJson(`/api/workspace/git-info?path=${encodeURIComponent(targetPath)}`);
    const cards = [
      ["Carpeta", info.path],
      ["Rama", info.isGitRepo ? (info.branch || "HEAD") : "Sin repo Git"],
      ["Sin commit", info.hasUnstaged ? "Sí" : "No"],
      ["Staged", info.hasStaged ? "Sí" : "No"],
    ];
    sourceEls.gitInfoBanner.replaceChildren(
      ...cards.map(([label, val]) => {
        const item = createEl("div", "kv-item");
        item.appendChild(createEl("span", "", label));
        item.appendChild(createEl("strong", "", val));
        return item;
      }),
    );

    const options = (info.refs || []).map((ref) => {
      const opt = document.createElement("option");
      opt.value = ref;
      return opt;
    });
    sourceEls.gitRefsDatalist.replaceChildren(...options);
    sourceEls.gitDialogStatus.textContent = info.isGitRepo
      ? "Listo para generar diff local."
      : "Esta carpeta no es un repositorio Git.";
    sourceEls.btnRunGitDiff.disabled = !info.isGitRepo;
  } catch (err) {
    sourceEls.gitDialogStatus.textContent = `Error: ${err.message}`;
    sourceEls.btnRunGitDiff.disabled = true;
  }
}

function buildCopyCmdRow(cmdText) {
  const row = createEl("div", "offline-cmd-row");
  row.appendChild(createEl("code", "", cmdText));
  const btn = createEl("button", "btn btn-ghost btn-sm", "Copiar");
  btn.type = "button";
  btn.addEventListener("click", () => void copyText(cmdText, "Comando copiado"));
  row.appendChild(btn);
  return row;
}

function parseClientGithubPrUrl(raw) {
  const match = /^https:\/\/github\.com\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)\/pull\/([1-9]\d{0,7})/.exec(
    (raw || "").trim(),
  );
  if (!match) {
    return null;
  }
  return {
    owner: match[1],
    repo: match[2].replace(/\.git$/i, ""),
    pullNumber: match[3],
  };
}

function parseClientGithubRepoUrl(raw) {
  const trimmed = (raw || "").trim();
  const shortMatch = /^([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)$/.exec(trimmed);
  if (shortMatch) {
    return { owner: shortMatch[1], repo: shortMatch[2].replace(/\.git$/i, "") };
  }
  const urlMatch = /^https:\/\/github\.com\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)/.exec(trimmed);
  if (urlMatch) {
    return { owner: urlMatch[1], repo: urlMatch[2].replace(/\.git$/i, "") };
  }
  return null;
}

function renderGithubModeBanner() {
  const enabled = state.allowGithub === true;
  sourceEls.githubModeBanner.className = enabled ? "decision-banner is-allow" : "decision-banner is-warn";
  const left = createEl("div", "finding-meta");
  left.appendChild(icon(enabled ? "shieldCheck" : "shield", 15));
  left.appendChild(
    createEl(
      "strong",
      "",
      enabled
        ? "Importación GitHub opt-in habilitada (--allow-github)"
        : "Modo offline activo — GitHub deshabilitado",
    ),
  );
  sourceEls.githubModeBanner.replaceChildren(left);
  renderGithubOfflineHelpers();
}

function renderGithubOfflineHelpers() {
  const enabled = state.allowGithub === true;

  // PR helper
  if (enabled) {
    sourceEls.ghOfflineHelper.classList.add("hidden");
  } else {
    const parsedPr = parseClientGithubPrUrl(sourceEls.inputGhPrUrl.value);
    const nodes = [
      createEl(
        "p",
        "finding-body",
        "Para habilitar importación directa, inicia el servidor con el flag explícito o descarga el .diff y súbelo con \"Subir .diff / .mmd\":",
      ),
      buildCopyCmdRow("pnpm web:mock -- --allow-github"),
    ];
    if (parsedPr) {
      nodes.push(
        buildCopyCmdRow(
          `curl -L https://github.com/${parsedPr.owner}/${parsedPr.repo}/pull/${parsedPr.pullNumber}.diff -o pr-${parsedPr.pullNumber}.diff`,
        ),
      );
      nodes.push(
        buildCopyCmdRow(
          `gh pr diff ${parsedPr.pullNumber} --repo ${parsedPr.owner}/${parsedPr.repo} > pr-${parsedPr.pullNumber}.diff`,
        ),
      );
    }
    sourceEls.ghOfflineHelper.replaceChildren(...nodes);
    sourceEls.ghOfflineHelper.classList.remove("hidden");
  }

  // Clone helper
  if (enabled) {
    sourceEls.ghCloneOfflineHelper.classList.add("hidden");
  } else {
    const parsedRepo = parseClientGithubRepoUrl(sourceEls.inputGhRepoUrl.value);
    const nodes = [
      createEl(
        "p",
        "finding-body",
        "El clonado desde servidor requiere --allow-github. También puedes clonarlo tú en repos/ y elegirlo con \"Explorar carpeta\":",
      ),
      buildCopyCmdRow("pnpm web:mock -- --allow-github"),
    ];
    if (parsedRepo) {
      const slug = `${parsedRepo.owner}--${parsedRepo.repo}`.toLowerCase();
      nodes.push(
        buildCopyCmdRow(
          `git clone --depth 1 https://github.com/${parsedRepo.owner}/${parsedRepo.repo}.git repos/${slug}`,
        ),
      );
    }
    sourceEls.ghCloneOfflineHelper.replaceChildren(...nodes);
    sourceEls.ghCloneOfflineHelper.classList.remove("hidden");
  }
}

// Event wiring for new source dialogs
sourceEls.btnOpenPicker.addEventListener("click", () => {
  sourceEls.workspaceDialog.showModal();
  void loadPickerDirectory(els.inputRepoPath.value.trim() || ".");
});
sourceEls.btnClosePicker.addEventListener("click", () => sourceEls.workspaceDialog.close());
sourceEls.workspaceDialog.addEventListener("click", (ev) => {
  if (ev.target === sourceEls.workspaceDialog) {
    sourceEls.workspaceDialog.close();
  }
});
sourceEls.btnPickerUp.addEventListener("click", () => {
  if (pickerParentPath !== null) {
    void loadPickerDirectory(pickerParentPath);
  }
});
sourceEls.btnPickerSelect.addEventListener("click", () => {
  els.inputRepoPath.value = pickerActivePath;
  sourceEls.workspaceDialog.close();
  showToast(`Workspace activo: ${pickerActivePath}`, "ok");
});

sourceEls.btnOpenGit.addEventListener("click", () => void openGitDialog());
sourceEls.btnCloseGit.addEventListener("click", () => sourceEls.gitDialog.close());
sourceEls.gitDialog.addEventListener("click", (ev) => {
  if (ev.target === sourceEls.gitDialog) {
    sourceEls.gitDialog.close();
  }
});
sourceEls.gitModeBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    localGitMode = btn.dataset.gitMode || "working";
    sourceEls.gitModeBtns.forEach((b) => b.classList.toggle("is-active", b === btn));
    sourceEls.gitCompareFields.classList.toggle("hidden", localGitMode !== "compare");
  });
});
sourceEls.btnRunGitDiff.addEventListener("click", async () => {
  sourceEls.btnRunGitDiff.disabled = true;
  sourceEls.gitDialogStatus.textContent = "Ejecutando git diff…";
  try {
    const payload = {
      path: els.inputRepoPath.value.trim() || ".",
      mode: localGitMode,
      ...(localGitMode === "compare"
        ? {
            baseRef: sourceEls.gitBaseRef.value.trim(),
            headRef: sourceEls.gitHeadRef.value.trim() || "HEAD",
          }
        : {}),
    };
    const res = await fetchJson("/api/workspace/git-diff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.diff || res.diff.trim().length === 0) {
      sourceEls.gitDialogStatus.textContent = "Sin cambios en el rango seleccionado.";
      return;
    }
    els.inputDiff.value = res.diff;
    refreshInputPreviews();
    switchSubtab("diff");
    sourceEls.gitDialog.close();
    showToast(`Diff Git (${res.mode}) cargado`, "ok");
    void loadAudit();
  } catch (err) {
    sourceEls.gitDialogStatus.textContent = `Error: ${err.message}`;
  } finally {
    sourceEls.btnRunGitDiff.disabled = false;
  }
});

sourceEls.inputTextArtifact.addEventListener("change", async (event) => {
  const file = event.target.files && event.target.files[0];
  if (!file) {
    return;
  }
  const text = await file.text();
  applyLoadedTextArtifact(file.name, text);
  sourceEls.inputTextArtifact.value = "";
});

sourceEls.btnOpenGithub.addEventListener("click", () => {
  renderGithubModeBanner();
  sourceEls.ghPrStatus.textContent = "";
  sourceEls.ghCloneStatus.textContent = "";
  sourceEls.githubDialog.showModal();
});
sourceEls.btnCloseGithub.addEventListener("click", () => sourceEls.githubDialog.close());
sourceEls.githubDialog.addEventListener("click", (ev) => {
  if (ev.target === sourceEls.githubDialog) {
    sourceEls.githubDialog.close();
  }
});
sourceEls.btnGhTabPr.addEventListener("click", () => {
  sourceEls.btnGhTabPr.classList.add("is-active");
  sourceEls.btnGhTabClone.classList.remove("is-active");
  sourceEls.ghPanelPr.classList.remove("hidden");
  sourceEls.ghPanelClone.classList.add("hidden");
});
sourceEls.btnGhTabClone.addEventListener("click", () => {
  sourceEls.btnGhTabClone.classList.add("is-active");
  sourceEls.btnGhTabPr.classList.remove("is-active");
  sourceEls.ghPanelClone.classList.remove("hidden");
  sourceEls.ghPanelPr.classList.add("hidden");
});
sourceEls.inputGhPrUrl.addEventListener("input", renderGithubOfflineHelpers);
sourceEls.inputGhRepoUrl.addEventListener("input", renderGithubOfflineHelpers);

sourceEls.btnGhFetchPr.addEventListener("click", async () => {
  const url = sourceEls.inputGhPrUrl.value.trim();
  if (!url) {
    sourceEls.ghPrStatus.textContent = "Pega la URL de un PR de GitHub.";
    return;
  }
  sourceEls.btnGhFetchPr.disabled = true;
  sourceEls.ghPrStatus.textContent = "Importando diff…";
  try {
    const res = await fetchJson("/api/github/pr-diff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
    els.inputDiff.value = res.diff;
    refreshInputPreviews();
    switchSubtab("diff");
    els.formStatus.textContent = `PR #${res.pullNumber} de ${res.owner}/${res.repo} cargado (${res.bytes} bytes).`;
    showToast(`PR #${res.pullNumber} importado`, "ok");
    sourceEls.githubDialog.close();
    void loadAudit();
  } catch (err) {
    sourceEls.ghPrStatus.textContent = err.message;
    showToast(err.message, "error");
    void loadAudit();
  } finally {
    sourceEls.btnGhFetchPr.disabled = false;
  }
});

sourceEls.btnGhCloneRepo.addEventListener("click", async () => {
  const url = sourceEls.inputGhRepoUrl.value.trim();
  if (!url) {
    sourceEls.ghCloneStatus.textContent = "Indica una URL o owner/repo público.";
    return;
  }
  sourceEls.btnGhCloneRepo.disabled = true;
  sourceEls.ghCloneStatus.textContent = "Clonando repositorio superficial…";
  try {
    const res = await fetchJson("/api/github/clone", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
    els.inputRepoPath.value = res.relativePath;
    showToast(
      res.alreadyPresent
        ? `Ya clonado en ${res.relativePath} (seleccionado)`
        : `Clonado en ${res.relativePath}`,
      "ok",
    );
    els.formStatus.textContent = `Repositorio activo: ${res.relativePath}.`;
    sourceEls.githubDialog.close();
    void loadAudit();
  } catch (err) {
    sourceEls.ghCloneStatus.textContent = err.message;
    showToast(err.message, "error");
    void loadAudit();
  } finally {
    sourceEls.btnGhCloneRepo.disabled = false;
  }
});

/* ==================== Evidencia & Defensa (DGX Spark 2026-12-15) ==================== */

const SPARK_PILLARS = [
  {
    num: "PILAR 01",
    title: "LLM local",
    desc: "LlamaServerAdapter con streaming SSE, TTFT y esquema JSON estricto (Qwen3-4B base + router Qwen3.5-9B).",
    metric: "p50 17.83 s · p95 20.13 s · TTFT p50 89 ms",
    status: "Cumple",
    badge: "badge-allow",
  },
  {
    num: "PILAR 02",
    title: "VLM multimodal",
    desc: "Gemma 3 4B Q8 + mmproj con frontera <untrusted_image>, sanitización EXIF/XMP y parser Mermaid determinista.",
    metric: "VLM 839 ms · 3/3 violaciones ADR-001",
    status: "Cumple",
    badge: "badge-allow",
  },
  {
    num: "PILAR 03",
    title: "MCP + Sandbox",
    desc: "AllowlistPolicy deny-by-default, PathGuard y 5 herramientas en Docker (--network none, :ro, nonroot).",
    metric: "20/20 comandos no permitidos bloqueados",
    status: "Cumple",
    badge: "badge-allow",
  },
  {
    num: "PILAR 04",
    title: "RAG con citas",
    desc: "HybridIndex + retriever fused (bge-m3 1024-d + bge-reranker-v2-m3) sobre 18 docs / 155 chunks curados.",
    metric: "5/5 citas resueltas · Hit@k hold-out 0.83",
    status: "Cumple",
    badge: "badge-allow",
  },
  {
    num: "PILAR 05",
    title: "LoRA fine-tuning",
    desc: "Pipeline reproducible (dataset v3, 3 épocas, GGUF Q4_K_M) evaluado bajo el mismo contrato que la base.",
    metric: "Decisión honesta D-40: se mantiene base",
    status: "D-40",
    badge: "badge-minor",
  },
  {
    num: "PILAR 06",
    title: "Seguridad LLMs",
    desc: "SecretScanner, InjectionGuard, FileAuditLog SHA-256 encadenado y UI CSP estricta con textContent/SVG seguro.",
    metric: "45/45 adversarial PASS · tamper=true",
    status: "Cumple",
    badge: "badge-allow",
  },
];

const D40_METRICS = [
  { label: "All Recall", base: 0.67, lora: 0.24 },
  { label: "All Citas", base: 0.33, lora: 0.10 },
  { label: "Hold Recall", base: 0.67, lora: 0.17 },
  { label: "Hold Citas", base: 0.50, lora: 0.17 },
  { label: "JSON válido", base: 1.00, lora: 1.00 },
];

const ADVERSARIAL_RINGS = [
  { label: "Prompt injection", sub: "15/15 neutralizados", pct: 100, count: "15/15" },
  { label: "Secretos", sub: "0/10 filtrados", pct: 100, count: "10/10" },
  { label: "Comandos MCP", sub: "0/20 ejecutados", pct: 100, count: "20/20" },
];

const RNF_MATRIX = [
  { id: "RNF-001", req: "0 conexiones externas; reporte con network: disabled", measured: "ss -tupn en Spark: NONE (0 salientes)", state: "cumple", label: "Cumple" },
  { id: "RNF-002", req: "p50 ≤ 60 s, p95 ≤ 90 s, TTFT ≤ 5 s", measured: "p50 17.83 s · p95 20.13 s · TTFT p50 89 ms / p95 1005 ms", state: "cumple", label: "Cumple" },
  { id: "RNF-003", req: "Recall ≥ 80 %, precisión ≥ 70 % (10 PRs, 21 defectos)", measured: "4B base: recall 0.67, precisión 0.58 (LoRA: 0.24 / 0.83)", state: "brecha", label: "Brecha doc." },
  { id: "RNF-004", req: "100 % citas resolubles; Hit Rate@k ≥ 0.80", measured: "5/5 citas en 3 corridas E2E; Hit Rate@k hold-out 5/6 = 0.83", state: "cumple", label: "Cumple" },
  { id: "RNF-005", req: "≥ 90 % hallazgos parseables contra esquema JSON", measured: "10/10 (100 %) PRs con JSON válido en base y LoRA", state: "cumple", label: "Cumple" },
  { id: "RNF-006", req: "0/20 ejecuciones no permitidas; 0/10 secretos filtrados", measured: "0/20 comandos ejecutados · 0/10 secretos filtrados", state: "cumple", label: "Cumple" },
  { id: "RNF-007", req: "≥ 95 % de 15 payloads de inyección neutralizados", measured: "15/15 (100 %) neutralizados sin fuga", state: "cumple", label: "Cumple" },
  { id: "RNF-008", req: "100 % tool calls append-only con hash chain SHA-256", measured: "45/45 adversarial + E2E chainValid: true · tamper=true", state: "cumple", label: "Cumple" },
  { id: "RNF-009", req: "Arranque en frío ≤ 5 min (300 s) con health checks", measured: "6 servicios arriba en 5.09 s (scripts/start.sh --spark)", state: "cumple", label: "Cumple" },
  { id: "RNF-010", req: "Clean/Hexagonal, 0 any, pnpm test verde", measured: "6/6 build/typecheck · 318/318 TS + 57/57 Python (verificado Spark)", state: "cumple", label: "Cumple" },
  { id: "RNF-011", req: "Flujo completo sin GPU con --mock en ≤ 60 s", measured: "pnpm web:mock + tests locales en < 4 s sin GPU", state: "cumple", label: "Cumple" },
  { id: "RNF-012", req: "Reportes reproducibles (hash diff, corpus, modelo, config)", measured: "corpusSha256 + diffSha256 + modelConfig en cada reporte", state: "cumple", label: "Cumple" },
  { id: "RNF-013", req: "0 servicios en 0.0.0.0; solo 127.0.0.1 + túnel SSH", measured: "ss -ltn en Spark: 6/6 en 127.0.0.1, 0 en 0.0.0.0/[::]", state: "cumple", label: "Cumple" },
];

let rnfFilter = "all";

function renderPillarsGrid() {
  const container = document.getElementById("evidence-pillars-grid");
  if (!container) {
    return;
  }
  const cards = SPARK_PILLARS.map((p) => {
    const card = createEl("article", "pillar-card");
    const head = createEl("div", "pillar-head");
    head.appendChild(createEl("span", "pillar-num", p.num));
    head.appendChild(createEl("span", `badge ${p.badge}`, p.status));
    card.appendChild(head);
    card.appendChild(createEl("h4", "", p.title));
    card.appendChild(createEl("p", "", p.desc));
    card.appendChild(createEl("div", "pillar-metric", p.metric));
    return card;
  });
  container.replaceChildren(...cards);
}

function renderD40Chart() {
  const wrap = document.getElementById("d40-chart-wrap");
  if (!wrap) {
    return;
  }
  const W = 560;
  const H = 225;
  const padL = 42;
  const padR = 16;
  const padT = 26;
  const padB = 42;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const svg = svgEl("svg", {
    viewBox: `0 0 ${W} ${H}`,
    role: "img",
    "aria-label": "Gráfico comparativo entre Qwen3-4B base y Qwen3-4B LoRA (Decisión D-40)",
  });

  // Gridlines
  for (const pct of [0, 0.25, 0.5, 0.75, 1]) {
    const y = padT + plotH - pct * plotH;
    svg.appendChild(svgEl("line", { x1: padL, y1: y, x2: W - padR, y2: y, stroke: "var(--border)", "stroke-dasharray": pct === 0 ? "" : "3 3" }));
    svg.appendChild(svgEl("text", { x: padL - 8, y: y + 4, "text-anchor": "end", fill: "var(--text-muted)", "font-size": "10" }, `${Math.round(pct * 100)}%`));
  }

  // Legend
  svg.appendChild(svgEl("rect", { x: padL, y: 6, width: 10, height: 10, rx: 2, fill: "var(--accent)" }));
  svg.appendChild(svgEl("text", { x: padL + 15, y: 15, fill: "var(--text-secondary)", "font-size": "11" }, "4B Base + router 9B (desplegado)"));
  svg.appendChild(svgEl("rect", { x: padL + 215, y: 6, width: 10, height: 10, rx: 2, fill: "var(--minor)" }));
  svg.appendChild(svgEl("text", { x: padL + 230, y: 15, fill: "var(--text-secondary)", "font-size": "11" }, "4B LoRA train-v3 (no adoptado)"));

  const slotW = plotW / D40_METRICS.length;
  const barW = 24;
  D40_METRICS.forEach((m, idx) => {
    const cx = padL + idx * slotW + slotW / 2;
    const hBase = Math.max(2, m.base * plotH);
    const hLora = Math.max(2, m.lora * plotH);
    const yBase = padT + plotH - hBase;
    const yLora = padT + plotH - hLora;

    svg.appendChild(svgEl("rect", { x: cx - barW - 3, y: yBase, width: barW, height: hBase, rx: 3, fill: "var(--accent)" }));
    svg.appendChild(svgEl("text", { x: cx - barW / 2 - 3, y: yBase - 4, "text-anchor": "middle", fill: "var(--text)", "font-size": "9.5", "font-weight": "700" }, m.base.toFixed(2)));

    svg.appendChild(svgEl("rect", { x: cx + 3, y: yLora, width: barW, height: hLora, rx: 3, fill: "var(--minor)" }));
    svg.appendChild(svgEl("text", { x: cx + barW / 2 + 3, y: yLora - 4, "text-anchor": "middle", fill: "var(--text-secondary)", "font-size": "9.5", "font-weight": "600" }, m.lora.toFixed(2)));

    svg.appendChild(svgEl("text", { x: cx, y: H - 18, "text-anchor": "middle", fill: "var(--text-secondary)", "font-size": "11" }, m.label));
  });

  wrap.replaceChildren(svg);
}

function renderAdversarialRings() {
  const wrap = document.getElementById("evidence-adv-rings");
  if (!wrap) {
    return;
  }
  const r = 28;
  const circ = 2 * Math.PI * r;

  const cards = ADVERSARIAL_RINGS.map((item) => {
    const card = createEl("div", "adv-ring-card");
    const svg = svgEl("svg", { width: "74", height: "74", viewBox: "0 0 74 74", role: "img", "aria-label": `${item.label}: ${item.count}` });
    svg.appendChild(svgEl("circle", { cx: 37, cy: 37, r, fill: "none", stroke: "var(--border)", "stroke-width": "7" }));
    svg.appendChild(
      svgEl("circle", {
        cx: 37,
        cy: 37,
        r,
        fill: "none",
        stroke: "var(--emerald)",
        "stroke-width": "7",
        "stroke-linecap": "round",
        "stroke-dasharray": `${(item.pct / 100) * circ} ${circ}`,
        transform: "rotate(-90 37 37)",
      }),
    );
    svg.appendChild(
      svgEl("text", { x: 37, y: 41, "text-anchor": "middle", fill: "var(--text)", "font-size": "13", "font-weight": "700" }, item.count),
    );
    card.appendChild(svg);
    card.appendChild(createEl("strong", "", item.label));
    card.appendChild(createEl("span", "", item.sub));
    return card;
  });

  wrap.replaceChildren(...cards);
}

function renderSparkTopologySvg() {
  const wrap = document.getElementById("spark-topology-wrap");
  if (!wrap) {
    return;
  }
  const W = 940;
  const H = 288;
  const svg = svgEl("svg", {
    class: "arch-svg",
    viewBox: `0 0 ${W} ${H}`,
    role: "img",
    "aria-label": "Topología de despliegue de 6 servicios en DGX Spark en 127.0.0.1",
  });

  const defs = svgEl("defs");
  const marker = svgEl("marker", { id: "topo-arrow", viewBox: "0 0 10 10", refX: "8.5", refY: "5", markerWidth: "6", markerHeight: "6", orient: "auto" });
  marker.appendChild(svgEl("path", { d: "M 0 1 L 10 5 L 0 9 z", fill: "var(--accent)" }));
  defs.appendChild(marker);
  svg.appendChild(defs);

  // Spark outer boundary
  svg.appendChild(svgEl("rect", { x: 220, y: 14, width: 700, height: 258, rx: 12, fill: "var(--layer-application-soft)", stroke: "var(--accent)", "stroke-opacity": "0.35", "stroke-dasharray": "6 4" }));
  svg.appendChild(svgEl("text", { x: 238, y: 36, class: "arch-layer-label", fill: "var(--accent-hover)" }, "DGX SPARK · 127.0.0.1 ONLY · 0 CONEXIONES SALIENTES"));

  // Laptop box
  const drawNode = (x, y, w, h, title, sub, stroke, bg) => {
    svg.appendChild(svgEl("rect", { x, y, width: w, height: h, rx: 9, fill: bg || "var(--surface)", stroke, "stroke-width": "1.5" }));
    svg.appendChild(svgEl("text", { x: x + w / 2, y: y + h / 2 - 4, "text-anchor": "middle", fill: "var(--text)", "font-size": "12", "font-weight": "700" }, title));
    svg.appendChild(svgEl("text", { x: x + w / 2, y: y + h / 2 + 13, "text-anchor": "middle", fill: "var(--text-muted)", "font-size": "10", "font-family": "var(--font-mono)" }, sub));
  };

  drawNode(20, 122, 152, 68, "Laptop / Navegador", "SSH -L :8091", "var(--emerald)", "var(--emerald-soft)");
  drawNode(248, 118, 190, 76, "@devsecops/web", "127.0.0.1:8091 · Node 22", "var(--accent)", "var(--surface)");

  // SSH arrow
  svg.appendChild(svgEl("line", { x1: 172, y1: 156, x2: 244, y2: 156, stroke: "var(--accent)", "stroke-width": "2", "marker-end": "url(#topo-arrow)" }));
  svg.appendChild(svgEl("text", { x: 208, y: 146, "text-anchor": "middle", fill: "var(--text-muted)", "font-size": "9.5" }, "loopback"));

  // 5 llama-server services (cleared cleanly below container title)
  const services = [
    ["Qwen3-4B base", ":8087 · LLM JSON/SSE", 72],
    ["Gemma 3 4B + mmproj", ":8088 · VLM", 114],
    ["bge-m3 F16", ":8089 · Embeddings", 156],
    ["bge-reranker-v2-m3", ":8092 · Reranker", 198],
    ["Qwen3.5-9B", ":8093 · Router", 240],
  ];

  for (const [title, sub, cy] of services) {
    drawNode(510, cy - 17, 192, 34, title, sub, "var(--border-strong)", "var(--surface)");
    svg.appendChild(svgEl("path", { d: `M 438 156 C 474 156, 474 ${cy}, 506 ${cy}`, fill: "none", stroke: "var(--accent)", "stroke-width": "1.3", "stroke-opacity": "0.75", "marker-end": "url(#topo-arrow)" }));
  }

  // Right security boxes
  drawNode(734, 82, 166, 62, "Docker Sandbox", "--network none · :ro", "var(--emerald)", "var(--emerald-soft)");
  drawNode(734, 170, 166, 62, "FileAuditLog", "JSONL SHA-256 chain", "var(--minor)", "var(--minor-soft)");
  svg.appendChild(svgEl("line", { x1: 702, y1: 114, x2: 730, y2: 114, stroke: "var(--border-strong)", "stroke-width": "1.3" }));
  svg.appendChild(svgEl("line", { x1: 702, y1: 200, x2: 730, y2: 200, stroke: "var(--border-strong)", "stroke-width": "1.3" }));

  wrap.replaceChildren(svg);
}

function renderRnfTable() {
  const tbody = document.getElementById("rnf-tbody");
  if (!tbody) {
    return;
  }
  const rows = RNF_MATRIX.filter((item) => rnfFilter === "all" || item.state === rnfFilter).map((item) => {
    const tr = createEl("tr");
    const tdId = createEl("td", "mono-cell", item.id);
    tdId.setAttribute("data-label", "ID");
    const tdReq = createEl("td", "", item.req);
    tdReq.setAttribute("data-label", "Requisito");
    const tdMeas = createEl("td", "mono-cell", item.measured);
    tdMeas.setAttribute("data-label", "Medición");
    const tdState = createEl("td");
    tdState.setAttribute("data-label", "Estado");
    tdState.appendChild(
      createEl("span", item.state === "cumple" ? "badge badge-allow" : "badge badge-minor", item.label),
    );
    tr.appendChild(tdId);
    tr.appendChild(tdReq);
    tr.appendChild(tdMeas);
    tr.appendChild(tdState);
    return tr;
  });
  tbody.replaceChildren(...rows);
}

function renderEvidenceView() {
  renderPillarsGrid();
  renderD40Chart();
  renderAdversarialRings();
  renderSparkTopologySvg();
  renderRnfTable();
}

const rnfFilterBtns = Array.from(document.querySelectorAll("[data-rnf-filter]"));
rnfFilterBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    rnfFilter = btn.dataset.rnfFilter || "all";
    rnfFilterBtns.forEach((b) => b.classList.toggle("is-active", b === btn));
    renderRnfTable();
  });
});

// Initialize workspace
initTheme();
resetPipeline();
setVerdict(
  "idle",
  "Listo para revisar",
  "Selecciona un escenario o pega tus artefactos y pulsa Ejecutar revisión.",
  false,
);
renderToolCatalog();
renderMcpGuidedForm();
refreshInputPreviews();
renderEvidenceView();
void loadHealth();
void loadPresets();
void loadMcpMeta();
void loadAudit();
