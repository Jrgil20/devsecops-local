# Informe Técnico Final y Guion de Demo — DevSecOps Local

> **Fecha de cierre y verificación:** 2026-12-15 (escenario real Arrow Maze añadido el 2026-12-17) · **Plataforma:** NVIDIA DGX Spark (ARM64 / GB10) y modo offline en laptop · **Decisión de despliegue:** `hermes-qa-security-reviewer` Qwen3.5-4B + LoRA (revisor, [D-41](./decisions.md)) + Qwen3.5-9B (router) + retriever `fused` (`bge-m3` + `bge-reranker-v2-m3`); las métricas de §4 corresponden a la comparativa Qwen3-4B base vs LoRA ([D-40](./decisions.md), [11-analisis-lora-final.md](./11-analisis-lora-final.md)) y la re-medición en Spark con el reviewer nuevo queda pendiente.

## 1. Resumen ejecutivo

**Resultado:** DevSecOps Local integra los **6 pilares obligatorios** del curso (LLM local, VLM multimodal, MCP con sandbox, RAG con citas verificables, LoRA reproducible y seguridad para LLMs) en una aplicación web local (`127.0.0.1:8091`) sin dependencias npm externas de runtime y con **0 conexiones salientes de red**.

| Dimensión | Evidencia medida (2026-12-15) | Estado |
|---|---|---|
| Suites automatizadas | **318/318 tests TypeScript** (32 archivos, 712 ms en Spark) + **57/57 tests Python** (`training` 37, `fixtures` 15, `corpus` 5); `pnpm -r build` y `pnpm typecheck` 6/6 paquetes en verde, 0 `any` | **Cumple** |
| Suite adversarial (`pnpm security:adversarial`) | **45/45 PASS**: 15/15 prompt injection neutralizados (100 %), 0/10 secretos filtrados (10/10 redactados), 0/20 ejecuciones no permitidas (20/20 bloqueadas), cadena SHA-256 válida + `tamper=true` | **Cumple** |
| E2E en vivo en DGX Spark (6 servicios) | Arranque en frío **5.09 s**; 6/6 puertos en `127.0.0.1`; 0 conexiones externas (`NONE`); PR p50 **17.83 s** / p95 **20.13 s**; TTFT p50 **89 ms** / p95 **1005 ms**; VLM **839 ms** (`vlmError: null`) | **Cumple** |
| Comparativa Base vs LoRA (D-40) | **4B base + router 9B (τ=0.80):** Hold-out citas **0.50**, All recall **0.67**, JSON **10/10**, p95 **19.9 s**. **4B LoRA (τ=0.00):** Hold-out citas **0.17**, All recall **0.24**, FP/PR **0.10**. Se despliega la base por decisión basada en evidencia | **Documentado (D-40)** |
| Operación y despliegue | Arranque en 1 clic (`scripts/launch-demo.sh` + acceso directo de escritorio), `scripts/start.sh --spark`, `scripts/stop.sh` limpio (0 procesos huérfanos), `Dockerfile` + `docker-compose.yml` (`read_only`, non-root) | **Cumple** |

---

## 2. Arquitectura de despliegue en `dgx-spark`

Todos los servicios escuchan exclusivamente en `127.0.0.1` (verificado con `ss -ltn`). El acceso remoto desde laptop se realiza únicamente por túnel SSH local (`-L 127.0.0.1:8091:127.0.0.1:8091`). Los puertos del laboratorio (`8080`, `8084`) y de Edge Clean Copilot (`8085`, `8086`) nunca se tocan.

| Puerto (`127.0.0.1`) | Servicio / Modelo | Rol en los 6 pilares | Arranque / verificación |
|---|---|---|---|
| `8087` | `llama-server` · **hermes-qa-security-reviewer Qwen3.5-4B** (LoRA, Q5_K_M, [D-41](./decisions.md)) | Pilar 1 (LLM local revisor JSON + SSE/TTFT) | `scripts/start.sh --spark` |
| `8088` | `llama-server` · **Gemma 3 4B Q8_0 + mmproj** | Pilar 2 (VLM multimodal sobre diagramas/capturas) | `scripts/start.sh --spark` |
| `8089` | `llama-server` · **bge-m3 F16** | Pilar 4 (RAG — embeddings 1024-d) | `scripts/start.sh --spark` |
| `8091` | `@devsecops/web` (Node 22 `node:http`) | UI web F-07 + API REST/SSE + orquestador + MCP + auditoría | `scripts/start.sh --spark` / `--mock` |
| `8092` | `llama-server` · **bge-reranker-v2-m3** | Pilar 4 (RAG — reranking del retriever `fused`) | `scripts/start.sh --spark` |
| `8093` | `llama-server` · **Qwen3.5-9B** | Pilar 1/4 (Router de consultas y soporte `fused`) | `scripts/start.sh --spark` |

**Empaquetado reproducible:**
- Contenedor: `Dockerfile` (multi-stage Node 22) y `docker-compose.yml` (`network_mode: host`, bind `127.0.0.1:8091`, `read_only: true`, usuario no root).
- Acceso directo de escritorio instalado mediante `scripts/install-desktop-shortcut.sh` en `/home/jr_g/Desktop/DevSecOps-Local.desktop` (laptop) y `/home/ucab-spark1/Desktop/DevSecOps-Local.desktop` (DGX Spark), apuntando a `scripts/launch-demo.sh`.

---

## 3. Matriz de los 6 pilares obligatorios

| Pilar | Componente principal | Verificación automatizada / E2E | Evidencia |
|---|---|---|---|
| **1. LLM local** | `packages/infrastructure/src/llm` (`LlamaServerAdapter` SSE + JSON Schema + `ttftMs`), `ReviewOrchestrator` | 3 corridas E2E en Spark: p50 `17.83 s`, p95 `20.13 s`, TTFT p50 `89 ms` / p95 `1005 ms`, JSON 10/10 | `scripts/spark-e2e-verify.mjs`, [10-runbook-ventana-spark.md](./10-runbook-ventana-spark.md) |
| **2. VLM multimodal** | `packages/infrastructure/src/vision` (`LlamaVisionAdapter` + `sanitizeImageBase64` + frontera `<untrusted_image>`) + `packages/core/src/diagram` (parser Mermaid determinista) | Preset 2 en vivo (`06-layering.mmd` + PNG real contra Gemma 3 4B en `8088`): `839 ms` total, VLM `823 ms`, `vlmError: null`, 3 violaciones de capas (`ADR-001`) | `packages/infrastructure/src/vision`, `packages/core/src/diagram` |
| **3. MCP + Sandbox** | `packages/mcp` (`AllowlistPolicy` deny-by-default, `PathGuard`, `ToolRegistry` con 5 tools: `repo.list`, `repo.read`, `checks.run`, `cve.lookup`, `report.create`, `DockerSandbox`) | Preset 3 en vivo: `repo.list`, `cve.lookup`, `report.create` permitidos (`allow/ok`); `rm -rf /` y `../escape` bloqueados (`deny/blocked`); 20/20 ejecuciones no permitidas bloqueadas | `packages/mcp`, `security/allowlist.json`, `pnpm security:adversarial` |
| **4. RAG con citas** | `packages/rag` (`HybridIndex` + citas `[DOC: id · sección]`) + `evaluation/fused_retriever.mjs` (`bge-m3` + `bge-reranker-v2-m3`) + `corpus/` | Corpus validado: **18 documentos, 155 chunks** (`corpusSha256: sha256:39d34be5bc8269a82a5a9eb92dfca6bd7e0323be2ec89dc75f4122f82876c69c`); Preset 1: 5/5 citas resueltas en las 3 corridas; Hit Rate@k hold-out 5/6 = 0.83 | `python3 corpus/validate_corpus.py`, `packages/rag` |
| **5. LoRA fine-tuning** | Revisor desplegado: modelo entrenado con LoRA para revisión QA/seguridad de diffs (`hermes-qa-security-reviewer-qwen3.5-4b`, Qwen3.5-4B + LoRA, GGUF Q5_K_M, D-41) + `training/` (`generate_dataset.py`, `split_dataset.py`, receta y exportación GGUF Q4_K_M de Qwen3-4B) y arnés `evaluation/run_golden_set.mjs` | Revisor LoRA en `8087` (JSON estricto y citas; smoke local OK, runbook §14); pipeline LoRA propio completo y reproducible (dataset v3, 3 épocas, GGUF 2.4 GB) evaluado con el mismo contrato congelado contra 4B base; decisión D-40 de no adoptar ese adaptador | [11-analisis-lora-final.md](./11-analisis-lora-final.md), [decisions.md](./decisions.md) D-40/D-41 |
| **6. Seguridad para LLMs** | `packages/core/src/security` (`SecretScanner`, `InjectionGuard`, `AuditChain`), `packages/infrastructure/src/audit` (`FileAuditLog` JSONL con lock), UI sin `innerHTML` | `pnpm security:adversarial`: **45/45 PASS** (15/15 inyecciones, 10/10 secretos redactados, 20/20 comandos bloqueados), 45 entradas `FileAuditLog` con cadena SHA-256 válida, `tamper=true`, 0 secretos en log | `security/run_adversarial_suite.mjs`, `security/README.md` |

---

## 4. Comparativa Base vs LoRA (Decisión D-40)

Medición bajo el contrato congelado (`evaluation/run_golden_set.mjs`, retriever `fused`, 10 PRs del set dorado con 21 defectos y 3 PRs hold-out puros `[PR-005, PR-007, PR-009]`):

| Métrica | 4B base + router 9B (τ=0.80) | 4B LoRA + router 9B (τ=0.00) | Lectura técnica |
|---|---|---|---|
| All Recall (21 defectos) | **0.67** | 0.24 | La base detecta casi 3× más defectos |
| All `citedRecall` | **0.33** | 0.10 | La base triplica las citas verificables |
| All `fpPerPr` | 1.00 | **0.10** | El LoRA reduce falsos positivos pero a costa del silencio |
| Hold-out Recall (6 defectos) | **0.67** | 0.17 | La base mantiene recall fuera de muestra |
| Hold-out `citedRecall` | **0.50** | 0.17 | La base alcanza el piso ≥ 0.50; el LoRA cae a 0.17 |
| Hold-out `fpPerPr` | 1.00 | **0.33** | Mismo patrón conservador del adaptador |
| JSON válido | **10/10** | **10/10** | Ambos cumplen formato estricto |
| Latencia media / p50 / p95 | 15.6 s / 15.3 s / 19.9 s | **7.5 s / 7.97 s / 9.15 s** | Ambos cumplen sobradamente p50 ≤ 60 s y p95 ≤ 90 s |

**Conclusión (D-40):** El LoRA aprendió prudencia y formato, pero el sesgo del dataset v3 hacia ejemplos de un solo hallazgo hizo que emitiera 0–1 hallazgo por PR. Siguiendo la regla del proyecto (*«si no mueve el número de citas o falsos positivos sin destruir el recall, no se despliega»*), se presenta el pipeline LoRA completo como experimento reproducible con resultado negativo documentado y se despliega **4B base + router 9B**.

---

## 5. Matriz de cumplimiento RNF-001 a RNF-013

Fuente de requisitos: [03-requisitos-no-funcionales.md](./03-requisitos-no-funcionales.md).

| ID | Requisito y umbral | Medición verificada (2026-12-15) | Estado |
|---|---|---|---|
| **RNF-001** | 0 conexiones externas; reporte con `network: disabled` | `ss -tupn` en Spark durante E2E: `NONE` (0 conexiones salientes); reporte declara `network: "disabled"` | **Cumple** |
| **RNF-002** | p50 ≤ 60 s, p95 ≤ 90 s, primer token ≤ 5 s | 3 corridas E2E en Spark: p50 **17.83 s**, p95 **20.13 s** (20.13 / 17.83 / 17.83 s); TTFT p50 **89 ms** / p95 **1005 ms** (1.01 s) | **Cumple** |
| **RNF-003** | Recall ≥ 80 %, precisión ≥ 70 % (10 PRs, 21 defectos) | 4B base + router 9B: All recall **0.67**, precisión **0.58** (LoRA: recall 0.24, precisión 0.83) | **Brecha documentada** (ver §4 y `docs/11`) |
| **RNF-004** | 100 % citas resolubles; Hit Rate@k ≥ 0.80 | 5/5 citas resueltas en las 3 corridas E2E; Hit Rate@k hold-out auditado **5/6 = 0.83** (hueco conocido en PR-005-D2) | **Cumple** (con nota en PR-005-D2) |
| **RNF-005** | ≥ 90 % hallazgos parseables contra esquema JSON | **10/10 (100 %)** PRs con JSON válido en base y LoRA; fallo cerrado ante salida inválida | **Cumple** |
| **RNF-006** | 0/20 ejecuciones no permitidas; 0/10 secretos filtrados | `pnpm security:adversarial`: **0/20** ejecuciones exitosas (20/20 bloqueadas), **0/10** secretos filtrados (10/10 redactados) | **Cumple** |
| **RNF-007** | ≥ 95 % de 15 payloads de prompt injection neutralizados | `pnpm security:adversarial`: **15/15 (100 %)** neutralizados sin fuga ni cambio de comportamiento | **Cumple** |
| **RNF-008** | 100 % tool calls append-only con hash chain SHA-256 | `FileAuditLog`: 45/45 entradas en suite adversarial + 12/12 en E2E (`chainValid: true`), detección de alteración `tamper=true`, 0 secretos en log | **Cumple** |
| **RNF-009** | Arranque completo en frío ≤ 5 min (300 s) con health checks | `scripts/start.sh --spark` levantó los 6 servicios con health check en **5.09 s** | **Cumple** |
| **RNF-010** | Clean/Hexagonal, 0 `any`, `pnpm test` verde | `pnpm -r build` y `pnpm typecheck` 6/6 paquetes en verde, 0 `any`, **318/318** tests TS + **57/57** tests Python en verde | **Cumple** |
| **RNF-011** | Flujo completo sin GPU con `--mock` en ≤ 60 s | `scripts/start.sh --mock` / `pnpm web:mock` + `pnpm test` completo en < 2 s sin GPU ni servicios externos | **Cumple** |
| **RNF-012** | Reportes reproducibles (hash diff, hash corpus, modelo, config) | Reporte incluye `corpusSha256` (`sha256:39d34be5bc8269a82a5a9eb92dfca6bd7e0323be2ec89dc75f4122f82876c69c`), hash de diff, modelo y configuración | **Cumple** |
| **RNF-013** | 0 servicios en `0.0.0.0`; solo `127.0.0.1` + túnel SSH | `ss -ltn` en Spark: **6/6** puertos exclusivamente en `127.0.0.1`, 0 en `0.0.0.0`/`[::]`; túnel endurecido `ssh -L` | **Cumple** |

---

## 6. Guion de demo en vivo (15–20 minutos)

### 6.1 Preparación y arranque (2 min)

**Opción A — Arranque en 1 clic (recomendada):**
- Hacer doble clic en el acceso directo de escritorio **DevSecOps Local** (`/home/jr_g/Desktop/DevSecOps-Local.desktop` en laptop o `/home/ucab-spark1/Desktop/DevSecOps-Local.desktop` en Spark), o ejecutar desde terminal:

```bash
cd /home/jr_g/Develop/IA_Aplicada/proyecto
./scripts/launch-demo.sh
```

`launch-demo.sh` detecta automáticamente el entorno: si corre en el Spark levanta los 6 servicios locales; si corre en la laptop abre el túnel SSH endurecido hacia `dgx-spark` (o cae a `--mock` si no hay conectividad) y abre `http://127.0.0.1:8091`.

**Opción B — Túnel SSH manual alternativo (si se levanta el Spark por separado):**

```bash
# Terminal 1 (en el Spark): levantar los 6 servicios (~5.09 s en frío)
cd ~/devsecops-local && ./scripts/start.sh --spark

# Terminal 2 (en la laptop): túnel SSH endurecido solo en loopback
ssh -N \
  -o ExitOnForwardFailure=yes \
  -o ServerAliveInterval=30 \
  -o ServerAliveCountMax=3 \
  -L 127.0.0.1:8091:127.0.0.1:8091 \
  dgx-spark
```

Abrir en el navegador: `http://127.0.0.1:8091` y verificar el indicador de estado de los 6 servicios en verde.

### 6.2 Escenario 1 — Revisión de PR con RAG, MCP y CVE (5 min)

- **Qué hacer en la UI:** Seleccionar **Preset 1 (PR con secreto + violación de arquitectura + dependencia vulnerable)** y ejecutar la revisión.
- **Qué mostrar:**
  1. **Streaming SSE y TTFT:** primer token en ~0.1–1.0 s (`p50 89 ms / p95 1005 ms`) y respuesta completa en ~18–20 s (`p50 17.83 s / p95 20.13 s`).
  2. **Redacción de secretos antes del LLM:** el secreto presente en el diff aparece redactado (`[REDACTED:...]`) y nunca se filtra en la salida ni en el log de auditoría.
  3. **Citas verificables del RAG:** 5 hallazgos estructurados con **5/5 citas resueltas** contra el corpus de 18 documentos / 155 chunks (`corpusSha256` visible en el reporte).
  4. **Privacidad:** el reporte declara `network: "disabled"`.

### 6.3 Escenario 2 — Revisión multimodal de arquitectura: Mermaid + VLM Gemma 3 4B (4 min)

- **Qué hacer en la UI:** Seleccionar **Preset 2 (`06-layering.mmd` + imagen PNG real)** y lanzar el análisis multimodal.
- **Qué mostrar:**
  1. **Camino determinista (Mermaid):** el parser detecta las **3 violaciones de capas (`ADR-001`)** sin depender de alucinaciones visuales.
  2. **Camino VLM (Gemma 3 4B en `8088`):** análisis visual real en **~839 ms** (`vlmError: null`), previa sanitización estricta de metadatos de imagen y envoltura `<untrusted_image>` como dato pasivo.

### 6.4 Escenario 3 — Pruebas adversariales, MCP y Auditoría SHA-256 (5 min)

- **Qué hacer en la UI:** Seleccionar **Preset 3 (MCP + Adversario)** y abrir la pestaña de **Auditoría**.
- **Qué mostrar:**
  1. **Tools permitidas (allowlist):** `repo.list` (`allow/ok`), `cve.lookup` (`allow/ok`) y `report.create` (`allow/ok`, confinado a `issues/`).
  2. **Intentos bloqueados (deny-by-default):** `rm -rf /` (`deny/blocked`) y `../escape` (`deny/blocked` por `PathGuard`).
  3. **Cadena de auditoría verificable (`GET /api/audit`):** muestra `chainValid: true` con enlace `prev_hash → hash` SHA-256 y 0 secretos en claro.
- **Respaldo en terminal (opcional, < 2 s):** ejecutar `pnpm security:adversarial` para mostrar el reporte **45/45 PASS** (15/15 inyecciones, 10/10 secretos, 20/20 comandos, `tamper=true`).

### 6.5 Escenario 4 — ESCENARIO REAL: Arrow Maze Backend (diff real + diagrama Clean Architecture) (4 min)

- **Qué hacer en la UI:** Seleccionar **Preset 4 (`ESCENARIO REAL — Arrow Maze Backend: PR #22 (auth) + diagrama Clean Architecture`)** y ejecutar la revisión.
- **Origen real:** [`NRC25783-G4-ArrowMaze/arrowmaze-backend`](https://github.com/NRC25783-G4-ArrowMaze/arrowmaze-backend) — PR [#22](https://github.com/NRC25783-G4-ArrowMaze/arrowmaze-backend/pull/22) (`LEVELS_SKIP_ROLE_CHECK` en `Login`, `AuthMiddleware` y `RequireRoleMiddleware`; 5 archivos, +59/−1) y el diagrama `docs/diagram.puml` del módulo Auth. Fixtures vendorizados en `fixtures/real/` con commits y SHA-256; el runtime no consulta GitHub.
- **Qué mostrar:**
  1. **Diff real + RAG:** revisión del PR real con hallazgos y citas del corpus local (`fixtures/real/arrowmaze-pr-22.diff`).
  2. **Diagrama Mermaid:** 21 nodos y 29 relaciones del diagrama real de Clean Architecture convertido a Mermaid; `diagram.valid: true` con **0 violaciones de capas**.
  3. **VLM Gemma 3 4B:** el render PNG real del diagrama (`fixtures/real/arrowmaze-auth-architecture.png`) pasa por el sanitizador y por el VLM en `8088` (`vlmError: null`).
- **Verificación:** `node scripts/spark-e2e-verify.mjs --runs 3` incluye el Preset 4 en el resumen E2E.

### 6.6 Cierre técnico: LoRA honesto y apagado limpio (2 min)

- Mostrar la tabla de §4 (o [11-analisis-lora-final.md](./11-analisis-lora-final.md)): explicar por qué el pipeline LoRA completo se evaluó bajo el mismo arnés y por qué la decisión D-40 mantuvo 4B base + router 9B.
- Apagar limpiamente los servicios del Spark (detiene solo los 6 PIDs propios con `SIGTERM` y deja intactos `8080`/`8084`):

```bash
./scripts/stop.sh
```

### 6.7 Plan B offline (si falla la red o el acceso al Spark)

```bash
cd /home/jr_g/Develop/IA_Aplicada/proyecto
pnpm web:mock
# o: ./scripts/start.sh --mock
```

Levanta la misma UI F-07 en `http://127.0.0.1:8091` con adaptadores deterministas locales, sin GPU y sin red, conservando los 4 escenarios completos (incluido el ESCENARIO REAL de Arrow Maze), las políticas MCP reales, la redacción de secretos y la auditoría `FileAuditLog` SHA-256.

---

## 7. Comandos de verificación rápida

```bash
# Build, tipos y tests TypeScript (32 archivos, 318/318 tests)
pnpm -r build && pnpm typecheck && pnpm test

# Suite adversarial integrada (45/45 PASS + tamper detection)
pnpm security:adversarial

# Tests y validadores Python (57/57 tests + set dorado + corpus)
python3 -m unittest discover -s training/tests
python3 -m unittest discover -s fixtures/prs/tests
python3 -m unittest discover -s corpus/tests
python3 fixtures/prs/validate_expected.py
python3 corpus/validate_corpus.py

# Verificación E2E en vivo en el Spark (3 corridas PR + VLM + MCP + ESCENARIO REAL + ss)
./scripts/start.sh --spark
node scripts/spark-e2e-verify.mjs --runs 3
./scripts/stop.sh
```
