# Estado de implementación

Registro de lo construido al 2026-12-03. Es una foto del código y de las mediciones, no una promesa: lo que falta está en la última sección.

## Resumen

| Vertiente | Paquete / ruta | Tests | Estado |
|---|---|---|---|
| Base compartida | `packages/core/src/{shared,domain,application}` | 4 | Contratos `Result`, `Finding`, `Evidence` y puertos |
| 01 · LLM | `packages/infrastructure/src/llm` | 18 | Adaptador `llama-server` con SSE, `ttftMs`, `stream_options.include_usage` y salida JSON + mock |
| 02 · VLM | `packages/infrastructure/src/vision` | 16 | Adaptador multimodal, mock, frontera de dato pasivo y sanitización estricta de metadatos |
| 03 · MCP | `packages/mcp` (política, guard y tools) | 59 | Allowlist endurecida, path guard y 5 tools con esquema |
| Sandbox | `packages/mcp/src/sandbox` | 22 | Docker sin red, `:ro`, no root y límites |
| 04 · RAG | `packages/rag` + `packages/infrastructure/src/embeddings` | 28 + 7 | Chunking, índice híbrido con snapshot hasheado, citas y bge-m3 |
| 05 · LoRA | `training/` | 19 (Python) | Validador, split por prompt y receta 1.5B |
| 06 · Seguridad | `packages/core/src/security` + `packages/infrastructure/src/audit` | 65 | Secretos, inyección, cadena de auditoría y JSONL persistente con lock |
| 07 · Mermaid | `packages/core/src/diagram` | 37 | Completado: parser determinista, 6 fixtures y validación de capas |
| Orquestador | `packages/core/src/application/orchestrator` | 11 | Une secretos, RAG, prompt hardening, LLM y auditoría; falla con `audit` si el log no acepta la entrada |
| Arnés de evaluación | `packages/evaluation` + `evaluation/` | 26 | Scoring determinista, hold-out, reporte y comparación base vs LoRA |
| Dataset LoRA | `training/generate_dataset.py` | 17 (Python) | 247 filas: 7 reales, 204 sintéticas y 36 limpias; 0 descartes |
| Corpus | `corpus/` | 5 (Python) | 17 documentos y validador |

**Total TypeScript: 297 tests. Python: 56 tests** (36 training, 15 fixtures, 5 corpus). `pnpm test`, `pnpm typecheck` y `pnpm -r build` verdes; en el Spark también, tras `source scripts/env.sh && pnpm -r build`.

## Mapa de paquetes

```text
proyecto/
├── packages/
│   ├── core/            # dominio, puertos y seguridad (sin I/O)
│   ├── infrastructure/  # LLM, VLM y embeddings sobre llama-server
│   ├── mcp/             # política de comandos, rutas y tools
│   └── rag/             # chunking, índice híbrido y citas
├── training/            # dataset, split y receta LoRA (Python stdlib)
├── corpus/              # 17 documentos: ADR, arquitectura, estilo, OWASP y API
├── security/            # allowlist, patrones, payloads y auditoría
├── fixtures/diagrams/   # ejemplos Mermaid con fuente citada
├── scripts/             # env.sh, descarga de modelos y smoke RAG
└── docs/                # visión, alcance, requisitos, plan, seguridad
```

## Contratos compartidos

- `Result<T, E>` con `ok`/`fail`, sin excepciones entre capas.
- `Finding` con `severity` (`blocker|major|minor|nit`), `source`, `confidence` y `evidence`.
- `Evidence` con `source` (`rag|code|diagram|screenshot|tool`), `ref`, `quote` y `confidence`.
- Puertos: `IInferenceEngine`, `IVisionEngine`, `IEmbeddingEngine`, `IRetrievalIndex`, `ISecretScanner`, `ICommandPolicy`, `IInjectionGuard`, `IAuditLog`.

## Vertientes

| Vertiente | Qué quedó implementado |
|---|---|
| 01 · LLM | POST a `/v1/chat/completions`; parseo de contenido y `usage`; timeout con `AbortController`; errores `timeout/http/empty/parse`; streaming SSE con `onToken`, `ttftMs` y `stream_options.include_usage`; `response_format` JSON Schema; `DEFAULT_MAX_TOKENS=2048` y validación de `maxTokens`/`temperature`; mock determinista; tests con servidor HTTP local. |
| 02 · VLM | Mensaje multimodal con data URL; directiva de dato pasivo; delimitador `<untrusted_image>`; parser de `COMPONENTS:`/`RELATIONS:`; neutralización de tokens de control; saneamiento de tipo, tamaño y magic bytes; allowlist estricta de marcadores JPEG (elimina todos los APPn y COM) y eliminación de EXIF/XMP en WebP antes del `fetch`; mock. |
| 03 · MCP | `AllowlistPolicy` deny-by-default con coincidencia exacta y `extra_args: relative-paths` solo para `git diff`; rechazo de flags, rutas absolutas, `..` y NUL; `PathGuard` contra traversal y symlinks; `ToolRegistry` con `repo.list`, `repo.read`, `checks.run`, `cve.lookup`, `report.create`; errores como `isError`; `report.create` confinado a `issues/`. |
| 04 · RAG | Chunking por encabezados con ids estables; BM25 + coseno fusionados; `embeddingEngine` en `IRetrievalIndex.search`; snapshot JSON con versión, hashes por documento que incluyen los embeddings y validación de dimensión; deduplicación por `chunk.id`; citas `[DOC: id · sección]`; `LlamaServerEmbeddingAdapter` para bge-m3 y mock. |
| 05 · LoRA | Validador ChatML con revisión JSON y severidades; split 80/20 por prompt con seed 42; receta Qwen2.5-Coder-1.5B con LoRA r=16/alpha=32 y `max_time_minutes=15`. |
| 06 · Seguridad | `SecretScanner` con 10 patrones + entropía; `InjectionGuard` con delimitadores, stripping de tokens y detección de 15 payloads; `AuditChain` SHA-256 con `prevHash` y verificación; `FileAuditLog` JSONL append-only con lock por archivo, relectura de la cadena antes de cada append y recuperación tras reinicio. |
| 07 · Mermaid | Completado: parser de `flowchart`/`graph`, formas de nodo, estilos de flecha, subgrafos y validación de capas; 6 fixtures con fuente citada. |
| Sandbox | `DockerSandbox` con argv endurecido (`--network none`, `--read-only`, `:ro`, `--user 65534:65534`, límites) y `DryRunSandbox` determinista. |
| Orquestador | `ReviewOrchestrator`: secreto → redacción → RAG → prompt con delimitadores → LLM → JSON validado → severidad ordenada → auditoría. |
| Corpus | 17 documentos (5 ADR, 4 arquitectura, 2 estilo, 4 OWASP, 2 API) con frontmatter, fuente y validador. |

## Cierre de grietas (2026-12-03)

| Grieta | Cambio | Evidencia |
|---|---|---|
| Allowlist laxa por prefijo | `extra_args` con `none` o `relative-paths`: coincidencia exacta por defecto y, tras `git diff --`, solo rutas relativas sin flags, `..`, NUL ni rutas absolutas. `security/semgrep.yml` con 5 reglas locales. | 16 tests de política y allowlist versionada |
| Auditoría solo en memoria | `FileAuditLog` en `packages/infrastructure/src/audit`: JSONL append-only, lock exclusivo por archivo, relectura de la cadena antes de cada append y verificación completa desde `GENESIS`. | 6 tests con directorio temporal, dos instancias y concurrencia |
| Índice híbrido sin embeddings vía puerto | `HybridIndex` acepta `embeddingEngine` y lo usa en `search`; `toSnapshot`/`fromSnapshot` con versión de esquema, hashes por documento que incluyen los embeddings y validación de dimensión; deduplicación por `chunk.id`. | 15 tests de índice, snapshot y vectores alterados |
| LLM sin streaming ni TTFT | SSE con `onToken`, `ttftMs`, `stream_options.include_usage`, `response_format` JSON Schema y `DEFAULT_MAX_TOKENS=2048`; mock con streaming determinista. | 13 tests del adaptador y 5 del mock |
| VLM con imagen cruda | `sanitizeImageBase64`: tipo, tamaño, magic bytes; allowlist estricta de marcadores JPEG (todos los APPn y COM fuera) y EXIF/XMP fuera en WebP; el adaptador falla con `parse` antes del `fetch` si la imagen no es válida. | 14 tests de visión con payloads en APP0/APP1/APP2/APP13/COM y WebP |

## Preparación de la ventana del jueves (2026-12-08)

| Pieza | Cambio | Evidencia |
|---|---|---|
| Set dorado v2 | `holdout: [PR-005, PR-007, PR-009]` y validador que exige 2–3 PR conocidos sin duplicados | 15 tests en `fixtures/prs/tests`; 21 defectos intactos |
| Arnés | `evaluation/run_golden_set.mjs` corre los 10 PR contra cualquier endpoint y escribe `run.json` + `RUN.md`; `compare_runs.mjs` genera base vs LoRA | 26 tests del paquete; autochequeo `--mock perfect` da 21/21, citas 100 %, FP 0 |
| Scoring con cita obligatoria | Match por PR + archivo + línea ±2; cita válida solo si la evidencia apunta al documento del `id` de la regla; particiones `all`/`train`/`holdout` y p50/p95 | `RunScore` probado con fallos, FP, severidad y latencias |
| Dataset LoRA | Generador con 11 plantillas, 30 % multi-hallazgo, 15 % diffs limpios, redacción de secretos y compuerta de entropía ≤ 10 % | 247 filas, 247 prompts distintos, 0 descartes; 36 tests Python |
| Prompt compartido | `training/prompts/review-system-prompt.txt` y `SYSTEM_PROMPT` exportado | Guardia vitest byte a byte |
| Redacción de rutas | La heurística de entropía ya no redacta rutas con `/` sin marcadores base64 (`+`/`=`): el modelo conserva los archivos del diff. El patrón `aws_secret_key` cubre también las formas YAML/JSON etiquetadas | 3 tests nuevos en el escáner + 5 del redactor en Python; verificación independiente PASS con 3 avisos, uno medio corregido |

## Mediciones en el Spark

| Medición | Resultado |
|---|---|
| LLM 1.5B Q4_K_M | 164 tok/s, 84 % de pico de GPU; 3 prompts cortos |
| VLM Gemma 3 4B Q8 | 54,9 tok/s; 5/5 componentes y 3/3 flechas sólidas; falla relaciones compuestas |
| bge-m3 F16 | 1024 dimensiones; 89 ms para 2 textos; coseno 0,749 inglés/español |
| RAG smoke | 31 fragmentos de 3 documentos; consulta en español recupera OWASP top-1 con 0,960 |
| Toolchain | Node 22.23.5 + pnpm 9.15.9 user-local; Docker disponible; suite local 267/267 (sin re-medir en el Spark tras estos cambios) |
| Modelos | 1.5B GGUF 941 MB (md5 `1ba1857271ae`), bge-m3 1,1 GB, Gemma 3 4B Q8 + mmproj, 7B Q4_K_M 4,4 GiB (SHA-256 `509287f7…`, verificado contra Hugging Face) |

## Integración real (2026-12-03)

| Prueba | Resultado |
|---|---|
| Corpus indexado | 155 fragmentos de 17 documentos con bge-m3 en 8089 |
| Orquestador con el 1.5B de ECC en 8087 | El circuito llegó completo hasta el parseo; el modelo devolvió prosa y el orquestador falló cerrado con `parse` |
| Orquestador con el 7B en 8087 | 155 chunks; 4 hallazgos: 1 verdadero positivo (secreto redactado), 3 falsos positivos y 0 citas; JSON parseado y cadena de auditoría válida |
| Servidores | Ambos arrancaron en 3 s y se detuvieron; 8087 y 8089 quedaron libres |

La prueba confirma dos cosas: el orquestador no acepta una salida que no sea JSON válido y el adaptador de ECC, entrenado para refactorizar, no sirve como revisor. El 7B base sí sigue el formato, pero no aplica la regla de capas ni cita evidencia; el formato de revisión y las citas tienen que venir del LoRA y del few-shot del corpus.

## Seguridad

- `security/allowlist.json`: deny por defecto; coincidencia exacta de argumentos y `extra_args: relative-paths` solo para `git diff`; `tsc --noEmit`, `eslint` y `semgrep` no admiten argumentos extra; Docker `--network none`, `:ro`, no root, límites.
- `security/semgrep.yml`: 5 reglas locales para `eval`/`new Function`, `innerHTML`, `child_process.exec` con interpolación y secretos hardcodeados.
- `security/secret-patterns.json`: 10 patrones y entropía; redacción `[REDACTED:type]`.
- `security/injection-cases.jsonl`: 15 payloads en 15 vectores.
- `security/audit-policy.md`: JSONL con `seq`, `prev_hash` y `hash` SHA-256; `FileAuditLog` recupera la cadena al reiniciar, la relee bajo lock antes de cada append y falla la verificación ante una línea alterada.
- 65 tests cubren secretos, inyección, auditoría y persistencia JSONL; el adaptador VLM declara la imagen como dato pasivo y elimina todos los APPn/COM del JPEG y EXIF/XMP del WebP antes de enviarla.

## Cómo correr

```bash
cd proyecto
pnpm install
pnpm -r build
pnpm test
python3 -m unittest discover -s training/tests
python3 -m unittest discover -s fixtures/prs/tests
python3 corpus/validate_corpus.py
python3 -m unittest discover -s corpus/tests
```

Set dorado y dataset:

```bash
python3 fixtures/prs/validate_expected.py
python3 training/generate_dataset.py --dry-run
node evaluation/run_golden_set.mjs --mock perfect --label self-check
```

En el Spark:

```bash
cd ~/devsecops-local
source scripts/env.sh
pnpm install --frozen-lockfile
pnpm -r build
pnpm test
```

Smoke RAG (con bge-m3 en 8089):

```bash
node scripts/rag-smoke.mjs "¿Cómo se defiende el sistema de prompt injection en imágenes?"
```

## Pendientes

| Pendiente | Estado |
|---|---|
| UI web (F-07) | Completado (2026-12-15) — `packages/web` en `127.0.0.1:8091` (14 tests) |
| Set dorado | Completado (2026-12-08) — 10 PR, 21 defectos, 3 hold-out y citas obligatorias |
| Dataset LoRA | Completado (2026-12-15) — dataset v3, entrenamiento 3 épocas y exportación GGUF Q4_K_M |
| Arnés de evaluación | Completado (2026-12-08) — comando único para base, router 9B y LoRA |
| Evaluación base vs LoRA | Completado (2026-12-15) — resultado negativo documentado en D-40 y `docs/11-analisis-lora-final.md` |
| Verificación de RNF y suite adversarial completa | Completado (2026-12-15) — `pnpm security:adversarial` 45/45 PASS + matriz RNF-001..013 |
| Demo de los 6 pilares | Completado (2026-12-15) — E2E verificado en Spark + guion en `docs/12-informe-final-y-guion-demo.md` |

## Riesgos

- El VLM de 4B invierte relaciones compuestas; Mermaid elimina ese riesgo en el camino primario.
- La red a ~1,66 MB/s condiciona el 7B; el 1.5B es el camino garantizado.
- El adaptador de ECC no sigue el esquema JSON de revisión; el orquestador falla cerrado y el LoRA de formato es obligatorio.
- El 7B base sigue el JSON pero inventa categorías, no detecta la violación de capas y no cita evidencia; el LoRA y el few-shot deben corregir precisión y citas.
- El orquestador está probado con fakes, con el 1.5B y con el 7B; falta la UI y la evaluación contra el set dorado.
- La suite adversarial completa (45 casos) se ejecuta cuando la UI y el orquestador estén conectados de punta a punta.
- Una ráfaga de 15 min sobre 247 filas entrena formato y citas, no conocimiento del dominio; si el hold-out no sube, la respuesta es más datos o el 9B, no más épocas.
- La heurística de entropía ya no redacta rutas; un secreto base64 con `/` y sin `+`/`=` quedaría cubierto solo por los patrones nombrados. Es un riesgo residual aceptado y documentado en `security/README.md`.

## Cierre de sesión 2026-12-03

| Elemento | Resultado |
|---|---|
| Commit de código | `916eb0c` — `fix(project): close independent review blockers` (sobre `b5dc777`) |
| Grietas cerradas | Allowlist exacta + semgrep local; `FileAuditLog` JSONL con lock entre instancias; embeddings, snapshot y validación de vectores en `HybridIndex`; SSE/TTFT/JSON Schema/usage; saneamiento estricto de APPn/COM y WebP; documentación alineada |
| Revisión adversarial | 3 bloqueos corregidos: metadatos JPEG/WebP, fork de la cadena de auditoría y hashes de embeddings; verificado con PIL y dos procesos concurrentes |
| Tests TypeScript | 267/267 en 21 archivos |
| Tests Python | 19/19 en `training/tests`; 24/24 sumando `corpus/tests` |
| Verificación | `pnpm -r build`, `pnpm typecheck`, `pnpm test` y `python3 -m unittest discover -s training/tests` en verde |
| Memoria | Registrado en Engram, proyecto `ia_aplicada` |

El orquestador E2E y la UI web siguen fuera de alcance de esta sesión; el siguiente paso es conectarlos sobre estas bases ya verificadas.

## Cierre final (2026-12-15)

| Elemento | Resultado verificado |
|---|---|
| UI web (F-07) | `packages/web` (Node 22 `node:http`, 0 dependencias npm externas, 0 `innerHTML`, bind exclusivo `127.0.0.1:8091`, 14 tests) |
| Suite adversarial integrada | `pnpm security:adversarial` (`security/run_adversarial_suite.mjs`): **45/45 PASS** — 15/15 inyecciones neutralizadas, 0/10 secretos filtrados, 0/20 ejecuciones no permitidas, 45 entradas `FileAuditLog` con cadena SHA-256 válida, `tamper=true` y 0 secretos en log |
| Scripts de operación y empaquetado | `scripts/start.sh` (`--spark` / `--mock`), `scripts/stop.sh`, `scripts/launch-demo.sh`, `scripts/install-desktop-shortcut.sh` (acceso directo en laptop y Spark), `scripts/spark-e2e-verify.mjs`, `Dockerfile` + `docker-compose.yml` (`read_only`, non-root) |
| Suites automatizadas | **317/317 tests TypeScript** (32 archivos, 712 ms en Spark; 6/6 paquetes en `pnpm -r build` y `pnpm typecheck`, 0 `any`) + **57/57 tests Python** (`training` 37, `fixtures` 15, `corpus` 5); `validate_expected.py` (10 PRs, 21 defectos) y `validate_corpus.py` (18 documentos, 155 chunks) |
| E2E en vivo en DGX Spark | 6 servicios levantados en **5.09 s** (6/6 en `127.0.0.1`, 0 conexiones salientes `NONE`); PR Preset 1 (3 corridas): p50 **17.83 s**, p95 **20.13 s**, TTFT p50 **89 ms** / p95 **1005 ms**, 5/5 citas resueltas, secreto redactado; Preset 2 VLM Gemma 3 4B: **839 ms** (`vlmError: null`, 3 violaciones `ADR-001`); Preset 3 MCP + auditoría: `chainValid: true` (12 entradas); `scripts/stop.sh` liberó 6/6 puertos sin tocar `8080`/`8084` |
| Informe final y guion de demo | [12-informe-final-y-guion-demo.md](./12-informe-final-y-guion-demo.md) |
