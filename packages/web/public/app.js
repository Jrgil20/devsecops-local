"use strict";

/**
 * DevSecOps Local Web UI client.
 * Security invariant: NEVER use innerHTML, outerHTML, insertAdjacentHTML,
 * document.write, or eval. Every DOM node is built with document.createElement
 * and populated via textContent.
 */

const state = {
  presets: [],
  attachedImages: [],
  activeCaseId: null,
  activeReport: null,
  activeEventSource: null,
};

const els = {
  badgeMode: document.getElementById("badge-mode"),
  badgeCorpus: document.getElementById("badge-corpus"),
  btnReindex: document.getElementById("btn-reindex"),
  btnTheme: document.getElementById("btn-theme"),
  presetContainer: document.getElementById("preset-container"),
  caseForm: document.getElementById("case-form"),
  inputRepoPath: document.getElementById("input-repo-path"),
  inputDiff: document.getElementById("input-diff"),
  inputMermaid: document.getElementById("input-mermaid"),
  inputImageKind: document.getElementById("input-image-kind"),
  inputImages: document.getElementById("input-images"),
  imageList: document.getElementById("image-list"),
  btnRunReview: document.getElementById("btn-run-review"),
  btnClearForm: document.getElementById("btn-clear-form"),
  formStatus: document.getElementById("form-status"),
  btnExportJson: document.getElementById("btn-export-json"),
  btnExportMd: document.getElementById("btn-export-md"),
  metricTtft: document.getElementById("metric-ttft"),
  metricLatency: document.getElementById("metric-latency"),
  metricFindings: document.getElementById("metric-findings"),
  metricAudit: document.getElementById("metric-audit"),
  sseTimeline: document.getElementById("sse-timeline"),
  abstentionBanner: document.getElementById("abstention-banner"),
  diagramPanel: document.getElementById("diagram-panel"),
  visionPanel: document.getElementById("vision-panel"),
  findingsContainer: document.getElementById("findings-container"),
  btnCreateSummaryIssue: document.getElementById("btn-create-summary-issue"),
  suggestedTools: document.getElementById("suggested-tools"),
  mcpToolSelect: document.getElementById("mcp-tool-select"),
  mcpArgsInput: document.getElementById("mcp-args-input"),
  btnMcpRun: document.getElementById("btn-mcp-run"),
  mcpOutput: document.getElementById("mcp-output"),
  auditChainBadge: document.getElementById("audit-chain-badge"),
  btnRefreshAudit: document.getElementById("btn-refresh-audit"),
  auditTbody: document.getElementById("audit-tbody"),
};

/**
 * Blocks javascript: and data: protocols for any link navigation.
 */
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

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok) {
    const message =
      data && typeof data.message === "string"
        ? data.message
        : `Error HTTP ${response.status}`;
    throw new Error(message);
  }
  return data;
}

async function loadHealth() {
  try {
    const health = await fetchJson("/api/health");
    els.badgeMode.textContent = `Modo: ${health.mode}`;
    els.badgeCorpus.textContent = `Corpus: ${health.corpus.documents} docs / ${health.corpus.chunks} chunks`;
  } catch (err) {
    els.badgeMode.textContent = `Error de estado: ${err.message}`;
  }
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

function renderPresets() {
  const nodes = state.presets.map((preset) => {
    const card = createEl("article", "preset-card");
    card.appendChild(createEl("h3", "", preset.title));
    card.appendChild(createEl("p", "", preset.description));

    const btn = createEl("button", "btn btn-secondary", "Cargar escenario");
    btn.type = "button";
    btn.addEventListener("click", () => applyPreset(preset));
    card.appendChild(btn);
    return card;
  });
  els.presetContainer.replaceChildren(...nodes);
}

function applyPreset(preset) {
  els.inputRepoPath.value = preset.repositoryPath || ".";
  els.inputDiff.value = preset.diff || "";
  els.inputMermaid.value = preset.mermaid || "";
  state.attachedImages = Array.isArray(preset.images)
    ? preset.images.map((img, idx) => ({
        name: `${preset.id}-img-${idx + 1}.png`,
        kind: img.kind,
        mimeType: img.mimeType,
        base64: img.base64,
      }))
    : [];
  renderAttachedImages();
  renderSuggestedTools(preset.suggestedTools || []);
  els.formStatus.textContent = `Escenario "${preset.title}" cargado. Pulse "Ejecutar revisión (SSE)".`;
}

function renderSuggestedTools(tools) {
  const chips = tools.map((item) => {
    const btn = createEl("button", "btn btn-secondary", item.label);
    btn.type = "button";
    btn.addEventListener("click", () => {
      els.mcpToolSelect.value = item.tool;
      els.mcpArgsInput.value = JSON.stringify(item.args, null, 2);
      void runMcpTool();
    });
    return btn;
  });
  els.suggestedTools.replaceChildren(...chips);
}

function renderAttachedImages() {
  const items = state.attachedImages.map((img, index) => {
    const li = createEl("li", "image-item");
    const label = createEl(
      "span",
      "",
      `${index + 1}. ${img.name} (${img.kind}, ${img.mimeType})`,
    );
    const removeBtn = createEl("button", "btn btn-secondary", "Quitar");
    removeBtn.type = "button";
    removeBtn.addEventListener("click", () => {
      state.attachedImages.splice(index, 1);
      renderAttachedImages();
    });
    li.appendChild(label);
    li.appendChild(removeBtn);
    return li;
  });
  els.imageList.replaceChildren(...items);
}

async function handleImageUpload(event) {
  const files = Array.from(event.target.files || []);
  const kind = els.inputImageKind.value === "screenshot" ? "screenshot" : "diagram";

  for (const file of files) {
    if (state.attachedImages.length >= 4) {
      els.formStatus.textContent = "Límite alcanzado: máximo 4 imágenes por caso.";
      break;
    }
    const base64 = await readFileAsBase64(file);
    state.attachedImages.push({
      name: file.name,
      kind,
      mimeType: file.type || "image/png",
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

function appendTimelineEvent(ev) {
  const li = createEl("li", `timeline-item status-${ev.status || "running"}`);
  li.appendChild(createEl("strong", "", `[${ev.step}] ${ev.detail}`));
  li.appendChild(createEl("span", "hint", ev.status));
  els.sseTimeline.appendChild(li);
}

async function handleCaseSubmit(event) {
  event.preventDefault();

  if (state.activeEventSource) {
    state.activeEventSource.close();
    state.activeEventSource = null;
  }

  els.btnRunReview.disabled = true;
  els.btnExportJson.disabled = true;
  els.btnExportMd.disabled = true;
  els.btnCreateSummaryIssue.disabled = true;
  els.sseTimeline.replaceChildren();
  els.abstentionBanner.classList.add("hidden");
  els.diagramPanel.classList.add("hidden");
  els.visionPanel.classList.add("hidden");
  els.formStatus.textContent = "Creando caso y sanitizando entradas...";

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
    els.formStatus.textContent = `Caso ${created.id} creado. Conectando flujo SSE...`;

    const streamUrl = `/api/cases/${encodeURIComponent(created.id)}/stream`;
    if (!isSafeHref(streamUrl)) {
      throw new Error("URL de stream bloqueada.");
    }

    const source = new EventSource(streamUrl);
    state.activeEventSource = source;

    source.addEventListener("progress", (msg) => {
      const payload = JSON.parse(msg.data);
      appendTimelineEvent(payload);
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
      els.formStatus.textContent = `Revisión finalizada para ${report.caseId}.`;
      void loadAudit();
    });

    source.addEventListener("error", () => {
      source.close();
      state.activeEventSource = null;
      els.btnRunReview.disabled = false;
      els.formStatus.textContent = "Flujo SSE finalizado o interrumpido.";
      void loadAudit();
    });
  } catch (err) {
    els.btnRunReview.disabled = false;
    els.formStatus.textContent = `Error: ${err.message}`;
  }
}

function renderReport(report) {
  els.metricTtft.textContent =
    report.metrics.ttftMs !== null ? `${Math.round(report.metrics.ttftMs)} ms` : "N/A";
  els.metricLatency.textContent = `${Math.round(report.metrics.latencyMs)} ms`;
  els.metricFindings.textContent = String(report.findings.length);
  els.metricAudit.textContent = report.auditChainValid ? "Válida" : "Inválida";

  if (report.abstention && report.abstention.triggered) {
    els.abstentionBanner.textContent = `Abstención activada: ${report.abstention.reason || "Cobertura insuficiente en el corpus local."}`;
    els.abstentionBanner.classList.remove("hidden");
  } else {
    els.abstentionBanner.classList.add("hidden");
  }

  if (report.diagram) {
    const title = createEl("strong", "", "Resumen de diagrama Mermaid");
    const info = createEl(
      "p",
      "finding-text",
      `Válido: ${report.diagram.valid ? "Sí" : "No"} | Dirección: ${report.diagram.direction || "N/A"} | Nodos: ${report.diagram.nodeCount} | Aristas: ${report.diagram.edgeCount} | Violaciones: ${report.diagram.violations.length}`,
    );
    els.diagramPanel.replaceChildren(title, info);
    els.diagramPanel.classList.remove("hidden");
  }

  if (Array.isArray(report.vision) && report.vision.length > 0) {
    const nodes = [createEl("strong", "", "Observaciones de visión (VLM)")];
    for (const obs of report.vision) {
      nodes.push(
        createEl(
          "p",
          "finding-text",
          `Imagen #${obs.index + 1} (${obs.kind}): ${obs.text || obs.error || "Sin texto"}`,
        ),
      );
    }
    els.visionPanel.replaceChildren(...nodes);
    els.visionPanel.classList.remove("hidden");
  }

  renderFindings(report);
}

function renderFindings(report) {
  if (!Array.isArray(report.findings) || report.findings.length === 0) {
    els.findingsContainer.replaceChildren(
      createEl("p", "hint", "No se detectaron hallazgos para este caso."),
    );
    return;
  }

  const cards = report.findings.map((finding, idx) => {
    const card = createEl("article", "finding-card");

    const header = createEl("div", "finding-header");
    const meta = createEl("div", "finding-meta");
    meta.appendChild(
      createEl("span", `badge badge-${finding.severity}`, finding.severity.toUpperCase()),
    );
    meta.appendChild(createEl("span", "badge badge-neutral", finding.source));
    if (finding.file) {
      const loc = finding.line ? `${finding.file}:${finding.line}` : finding.file;
      meta.appendChild(createEl("span", "badge badge-neutral", loc));
    }
    meta.appendChild(
      createEl("span", "hint", `Confianza: ${Math.round(finding.confidence * 100)}%`),
    );

    const issueBtn = createEl("button", "btn btn-secondary", "Crear issue");
    issueBtn.type = "button";
    issueBtn.addEventListener("click", () => {
      const safeId = `issue-${(report.caseId || "case")
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, "-")}-${idx + 1}`.slice(0, 64);
      els.mcpToolSelect.value = "report.create";
      els.mcpArgsInput.value = JSON.stringify(
        {
          id: safeId,
          title: `[${finding.severity.toUpperCase()}] ${finding.title}`.slice(0, 180),
          body: `${finding.message}\n\nSugerencia: ${finding.suggestion}`,
        },
        null,
        2,
      );
      void runMcpTool();
    });

    header.appendChild(meta);
    header.appendChild(issueBtn);

    card.appendChild(header);
    card.appendChild(createEl("h3", "finding-title", finding.title));
    card.appendChild(createEl("p", "finding-text", finding.message));
    card.appendChild(createEl("p", "finding-text", `Sugerencia: ${finding.suggestion}`));

    if (Array.isArray(finding.evidence) && finding.evidence.length > 0) {
      const details = createEl("details", "finding-details");
      details.appendChild(
        createEl("summary", "", `Citas y evidencia (${finding.evidence.length})`),
      );
      const list = createEl("ul", "");
      for (const ev of finding.evidence) {
        const quote = ev.quote ? ` — "${ev.quote}"` : "";
        list.appendChild(createEl("li", "", `[${ev.source}] ${ev.ref}${quote}`));
      }
      details.appendChild(list);
      card.appendChild(details);
    }

    return card;
  });

  els.findingsContainer.replaceChildren(...cards);
}

async function runMcpTool() {
  const tool = els.mcpToolSelect.value;
  let args = {};
  try {
    args = JSON.parse(els.mcpArgsInput.value || "{}");
  } catch {
    els.mcpOutput.textContent = "Error: los argumentos no son un JSON válido.";
    return;
  }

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

    els.mcpOutput.textContent = [
      `Herramienta: ${result.tool}`,
      `Decisión: ${result.decision} | Resultado: ${result.result}`,
      `Audit seq #${result.auditEntry.seq} (${result.auditEntry.hash.slice(0, 16)}...)`,
      "---",
      result.output,
    ].join("\n");
    void loadAudit();
  } catch (err) {
    els.mcpOutput.textContent = `Error: ${err.message}`;
  }
}

async function loadAudit() {
  try {
    const audit = await fetchJson("/api/audit");
    els.auditChainBadge.textContent = audit.chainValid
      ? `Cadena válida (${audit.count})`
      : `Cadena corrupta (${audit.count})`;
    els.auditChainBadge.className = audit.chainValid
      ? "badge badge-allow"
      : "badge badge-deny";

    const rows = audit.entries
      .slice()
      .reverse()
      .slice(0, 50)
      .map((entry) => {
        const tr = createEl("tr");
        tr.appendChild(createEl("td", "", entry.seq));
        tr.appendChild(createEl("td", "", entry.tool));

        const tdDecision = createEl("td");
        tdDecision.appendChild(
          createEl("span", `badge badge-${entry.decision}`, entry.decision),
        );
        tr.appendChild(tdDecision);

        tr.appendChild(createEl("td", "", entry.result));
        tr.appendChild(createEl("td", "", entry.hash.slice(0, 14)));
        return tr;
      });

    els.auditTbody.replaceChildren(...rows);
  } catch (err) {
    els.auditChainBadge.textContent = `Error: ${err.message}`;
  }
}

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

els.btnReindex.addEventListener("click", async () => {
  els.btnReindex.disabled = true;
  try {
    const stats = await fetchJson("/api/corpus/reindex", { method: "POST" });
    els.badgeCorpus.textContent = `Corpus: ${stats.documents} docs / ${stats.chunks} chunks`;
    els.formStatus.textContent = `Corpus reindexado (${stats.corpusSha256.slice(0, 19)}...).`;
  } catch (err) {
    els.formStatus.textContent = `Error al reindexar: ${err.message}`;
  } finally {
    els.btnReindex.disabled = false;
  }
});

els.btnTheme.addEventListener("click", () => {
  const root = document.documentElement;
  const current = root.getAttribute("data-theme") || "dark";
  const next = current === "dark" ? "light" : "dark";
  root.setAttribute("data-theme", next);
  els.btnTheme.textContent = next === "dark" ? "Tema claro" : "Tema oscuro";
});

els.inputImages.addEventListener("change", (event) => {
  void handleImageUpload(event);
});

els.caseForm.addEventListener("submit", (event) => {
  void handleCaseSubmit(event);
});

els.btnClearForm.addEventListener("click", () => {
  els.inputRepoPath.value = ".";
  els.inputDiff.value = "";
  els.inputMermaid.value = "";
  state.attachedImages = [];
  renderAttachedImages();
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

els.btnCreateSummaryIssue.addEventListener("click", () => {
  if (!state.activeReport) {
    return;
  }
  const report = state.activeReport;
  const safeId = `summary-${report.caseId.toLowerCase().replace(/[^a-z0-9-]/g, "-")}`.slice(0, 64);
  els.mcpToolSelect.value = "report.create";
  els.mcpArgsInput.value = JSON.stringify(
    {
      id: safeId,
      title: `Resumen DevSecOps Local (${report.findings.length} hallazgos)`,
      body: `Caso: ${report.caseId}\nDiff SHA-256: ${report.reproducibility.diffSha256}\nHallazgos: ${report.findings.length}`,
    },
    null,
    2,
  );
  void runMcpTool();
});

els.btnMcpRun.addEventListener("click", () => {
  void runMcpTool();
});

els.btnRefreshAudit.addEventListener("click", () => {
  void loadAudit();
});

void loadHealth();
void loadPresets();
void loadAudit();
