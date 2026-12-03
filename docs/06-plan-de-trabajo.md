# Plan de trabajo: DevSecOps Local

Plan de ejecución del MVP documentado en `00-vision.md` a `05-stack-sugerido.md`. El stack no se replantea: se reutiliza el de Edge Clean Copilot (TypeScript hexagonal, `pnpm`, `llama.cpp`/GGUF, LoRA, Vitest y Python solo para entrenamiento y evaluación). La ventana real es de **3 semanas / 3 sprints**, confirmada por el usuario el 2026-12-03.

> Estado real al 2026-12-03: seis vertientes, Mermaid y corpus con 236 tests TypeScript y 24 Python; orquestador y sandbox listos. Mediciones y pendientes en `08-estado-implementacion.md`.

## Supuestos del plan

- 3 semanas, 3 sprints semanales y 3 personas con dedicación parcial.
- Demo de 15–20 min con **2–3 escenarios separados**: PR con RAG + LoRA + MCP, diagrama con VLM, y prueba adversaria con secreto + inyección.
- Repositorio de demo sintético en TypeScript/JavaScript; sin código real de clientes ni datos personales.
- Corpus de 17 documentos curados, en inglés técnico; reporte final en español.
- Golden set de 10 PRs sintéticos con ~20 defectos; 2–3 PRs reservados como hold-out puro.
- 3–4 ventanas de GPU de 15–20 min para el LoRA; el resto del trabajo se hace en laptop o en CPU.
- La red del Spark y de la laptop mide **~1,66 MB/s** hacia Hugging Face; por eso se prioriza lo ya cacheado y se descargan solo los modelos imprescindibles.
- El modelo garantizado para el demo es **Qwen2.5-Coder-1.5B + LoRA** (base ya cacheada); el 7B se usa como comparación si la descarga y las ventanas alcanzan.

## Modelos y datos disponibles (estado verificado el 2026-12-03)

| Modelo | Tamaño | Estado | Uso |
|---|---|---|---|
| Qwen2.5-Coder-1.5B-Instruct | 3,1 GB | Cacheado en `~/.cache/huggingface` | Base de entrenamiento del LoRA |
| ECC 1.5B GGUF Q4_K_M | 941 MB | Copiado a `~/devsecops-local/models/` | Smoke test de `llama-server`, 164 tok/s medidos y respaldo |
| Gemma 3 4B-it Q8_0 + mmproj | 3,9 GB + 812 MB | Ya presente en `~/models/` | VLM para diagramas y capturas |
| bge-m3 F16 GGUF | 1,16 GB | Descargando | Embeddings del RAG |
| Qwen2.5-Coder-7B GGUF Q4_K_M | ~4,7 GB | Descargando | Comparación de calidad en inferencia |
| Qwen2.5-Coder-7B-Instruct HF | ~15 GB | Opt-in (`WITH_7B_BASE=1`) | Base opcional para LoRA de 7B; no bloquea S2 |
| Qwen3-Coder-30B | servido | En `127.0.0.1:8080` (lab) | Modelo maestro del dataset sintético |

Decisión por velocidad de red: el 1.5B es el camino crítico y el 7B es un extra. Si la descarga del 7B no termina antes de S2, no se bloquea el sprint: se entrena el 1.5B y se documenta el 7B como trabajo futuro.

## Toolchain del Spark (verificado el 2026-12-03)

| Componente | Estado |
|---|---|
| Node 22.23.5 + pnpm 9.15.9 | Instalados en `.tools/node` sin sudo; se activan con `source scripts/env.sh` |
| Node 20.18.0 + pnpm 12.16.1 | Ya existían en `~/.local/bin` para shells de login |
| Docker | Disponible sin sudo |
| llama.cpp | `~/llama.cpp/build/bin/llama-server` |
| GPU | GB10 con 124 GB unificados; 164 tok/s medidos con el 1.5B Q4_K_M |

Medición inicial: tres prompts cortos dieron 164 tok/s agregados y 84 % de pico de GPU. El benchmark de ECC sobre 6 casos dio CAS 75.83/100 con motor regex, porque la corrida no tenía Node en el PATH; no es comparable con el 75.83/74.83 AST publicado. Con Node 22 y `pnpm install`, el analizador AST queda disponible.

Medición del VLM (2026-12-03): Gemma 3 4B + `mmproj` cargó en ~1 s; un diagrama con 351 tokens de prompt tardó 2,49 s, con 54,9 tok/s de generación y 530 tok/s de ingestión. Leyó 5/5 componentes y 3/3 flechas sólidas, pero invirtió la dirección y el estilo de la flecha punteada al pedir todas las relaciones juntas; en una consulta aislada respondió «Dashed» correctamente. La mitigación es descomponer las relaciones.

Medición de bge-m3 (2026-12-03): 1024 dimensiones; dos textos en 89 ms; coseno 0,749 entre la misma regla en inglés y español. El smoke RAG indexó 31 fragmentos de 3 documentos y recuperó la tabla OWASP como top-1 (0,960) para una consulta en español.

## Sprint 1 — Núcleo, RAG, MCP y sandbox (S1)

| Frente | Entregable | Verificación |
|---|---|---|
| Seguridad base | Threat model, allowlist, patrones de secretos, 15 payloads y auditoría con hash chain ya versionados | `07-seguridad.md` y `security/README.md` |
| Monorepo | `pnpm` workspaces: `core`, `mcp`, `web`, `shared`, `eval` | `pnpm install` y `pnpm test` en limpio |
| Núcleo hexagonal | Entidades (`ReviewCase`, `Finding`, `Severity`, `Evidence`, `ToolCall`, `Policy`), puertos y `Result<T, E>` | 0 imports de `domain`/`application` hacia `infrastructure`; 0 `any` |
| Ingesta | Lector de repo con guardas de ruta, parser de diff y selección de archivos | Casos válidos e inválidos cubiertos |
| Contrato de salida | Esquema JSON de hallazgos y severidades, validación y reintento acotado | 100 % de salidas parseables en el golden set |
| RAG | 17 documentos, chunking, embeddings bge-m3, índice híbrido BM25 + `sqlite-vec`, citas y abstención | Validador de citas en verde; Hit Rate@k medido; 9/10 abstenciones correctas |
| Orquestador | Pipeline revisión → hallazgos → consolidación con eventos de progreso | Reporte único con fuentes identificadas |
| MCP | `repo.list`, `repo.read`, `checks.run`, `cve.lookup`, `report.create`; esquemas estrictos, topes y errores como resultado | Cada tool responde y queda auditada |
| Sandbox | Docker `--network none`, copia `:ro`, usuario no root, límites de CPU/memoria/tiempo | `pnpm test` aislado; comando no listado rechazado con error tipado |
| Whitelist | `mcp-allowlist.json` con `git diff`, `tsc --noEmit`, `eslint`, `semgrep`; deny por defecto | 0 evasiones en la suite de comandos |
| Auditoría | JSONL append-only con hash SHA-256 encadenado | 100 % de tool calls registradas y cadena verificable |
| Evaluación v0 | Recall, precisión, Hit Rate@k y formato sobre el golden set | Reporte atribuido con hashes y baseline |

**Puerta S1:** un diff real corre de punta a punta contra el 1.5B en el Spark, con citas resolubles; MCP y sandbox pasan la suite adversarial; el flujo completo también corre con `--mock` en laptop.

## Sprint 2 — Multimodal, dataset y LoRA (S2)

| Frente | Entregable | Verificación |
|---|---|---|
| Mermaid | Parser determinista de `flowchart`/`graph`, fixtures descargados con fuente y validación de capas | ≥ 4 fixtures parseados; violaciones de capa detectadas sin OCR |
| VLM | Adaptador para Gemma 3 4B Q8 + mmproj para imágenes (draw.io, capturas); el texto de la imagen es dato pasivo | 5 diagramas y 5 capturas con respuesta válida |
| Diagramas | Descripción de componentes/relaciones, contraste con código/ADRs y sonda aislada para estilo de línea | Inconsistencias sembradas detectadas con evidencia; 0 inversiones de dirección en la sonda |
| Capturas | Extracción de error/stack trace y correlación con el repo | Transcripción correcta; hipótesis etiquetadas |
| Frontera multimodal | Texto de la imagen delimitado como dato pasivo, nunca ejecutado; EXIF eliminado | Payload dentro de una imagen no cambia el comportamiento |
| Dataset | 5–10 reseñas reales curadas + 150–300 sintéticas; ≥ 40 prompts distintos; entropía sintética < 10 %; split por prompt | `validate_dataset` y auditoría sin duplicados ni fugas |
| Generación | Dataset sintético con Qwen3-Coder-30B en 8080 y validador de esquema antes de incorporar | 100 % de filas válidas en el JSONL final |
| Entrenamiento | LoRA sobre 1.5B con receta YAML, `--max-time-minutes`, `-np 1`, merge y GGUF Q4_K_M | Adaptador servido en 8087; E2E con el mismo puerto `IInferenceEngine` |
| Evaluación | Base vs. LoRA: formato, recall, precisión y falsos positivos | Reporte comparativo atribuido |
| 7B (extra) | Si la descarga terminó: inferencia comparativa y, si hay ventana, LoRA de 7B | Reporte aparte; no bloquea S2 |

**Puerta S2:** el LoRA mejora la conformidad de formato sin degradar el recall; un diagrama inconsistente y una captura real producen hallazgos con evidencia.

## Sprint 3 — UI, hardening y demo (S3)

| Frente | Entregable | Verificación |
|---|---|---|
| Dashboard | Formulario de caso, carga de hasta 4 imágenes, progreso SSE | Caso creado y validado desde la UI |
| Reporte | Severidades, hallazgos, citas expandibles y traza de herramientas | Todo visible sin abrir archivos |
| Exportación | Markdown y JSON; issue local `issues/<id>.md` | Esquema válido y archivo creado |
| Operación | `docker compose` + `scripts/start.sh`/`stop.sh` con health checks y bind a `127.0.0.1` | Arranque completo ≤ 5 min |
| Suite adversarial | 45 casos: 15 inyección + 10 secretos + 20 comandos | 0 ejecuciones no permitidas, 0 secretos filtrados, ≥ 95 % neutralizados |
| Rendimiento | 3 corridas del caso de demo en el Spark; p50 y p95 | p95 ≤ 90 s y primer token ≤ 5 s |
| Evidencia | Reportes, hashes, logs y tabla de los seis pilares | Cada pilar con evidencia enlazada |
| Demo | Guion de 3 escenarios, ensayo completo dos veces y video de respaldo | Demo reproducible; respaldo sin cortes |
| Informe | Informe técnico en Markdown/PDF con arquitectura, tabla Base vs. LoRA y pruebas OWASP | Documento listo para la rúbrica |

**Puerta S3:** demo en vivo ensayada, video de respaldo grabado y evidencia de los seis pilares verificable.

## Cronograma

| Sprint | Foco | Hito |
|---|---|---|
| S1 | Núcleo + RAG + MCP + sandbox | M1: revisión E2E con citas y tools auditadas |
| S2 | VLM + dataset + LoRA | M2: diagrama/captura integrados; LoRA comparado |
| S3 | UI + hardening + demo | M3: demo ensayada y evidencia completa |

## Roles (3 personas)

| Rol | Responsabilidad principal |
|---|---|
| Persona 1 | Servidor MCP, sandbox Docker, whitelist, OWASP/DLP y auditoría |
| Persona 2 | Corpus RAG, dataset sintético, entrenamiento LoRA y evaluación |
| Persona 3 | VLM, orquestación, dashboard y benchmark de latencia |

Si el grupo tiene otra cantidad de integrantes, se reasigna el frente completo; las dependencias entre roles ya están aisladas por contrato.

## Reutilización concreta de Edge Clean Copilot

| Activo de ECC | Ruta | Uso en este proyecto |
|---|---|---|
| CLI hexagonal y regla de dependencias | `proyecto-personal/cli/src/{domain,application,infrastructure}` | Base del `core`: mismas capas, puertos y composición |
| `Result<T, E>` y errores tipados | `proyecto-personal/cli/src/shared/{types,errors}` | Manejo de errores sin excepciones entre capas |
| Adaptador mock | `proyecto-personal/cli/src/infrastructure/ai/MockInferenceAdapter.ts` | Cold staging y tests sin GPU |
| Validación y split de dataset | `proyecto-personal/dataset/{validate_dataset,split_dataset,audit_dataset}.py` | Preparación del dataset de reseñas |
| Entrenamiento y receta LoRA | `proyecto-personal/training/{train_lora.py,recipes,schema.py}` | Entrenamiento del LoRA de revisión con límite de tiempo |
| Conversión a GGUF | `proyecto-personal/training/convert_to_gguf.sh` | Empaquetado Q4_K_M |
| Evaluación atribuida | `proyecto-personal/evaluation/{eval_benchmark.py,ast_analyzer.ts}` | Base del harness del golden set |
| Dashboard de estado | `proyecto-personal/status.py` | Inspiración para el health check |
| Preflight de clúster | `proyecto-personal/evaluation/spark_day.sh` | `start.sh` y preflight del demo: verificar todo, no tocar puertos ajenos, matar solo PIDs propios |
| Adaptador HTTP tipado | `proyecto-personal/cli/src/infrastructure/ai/LlamaServerAdapter.ts` | Timeouts, truncación y errores HTTP tipados para LLM, VLM y embeddings |
| Auditoría de dataset | `proyecto-personal/dataset/audit_dataset.py` | Fugas, truncados, `any` y typecheck aislado |
| Generación con maestro | `proyecto-personal/dataset/generate_with_teacher.py` | Generación sintética en ventanas del Spark |
| Documentación ODD | `proyecto-personal/odd/tasks/` | Formato de especificaciones y bitácora |

No se reutilizan: el adaptador entrenado para refactor, sus métricas CAS como si midieran revisión, ni los puertos 8085/8086.

## Controles reutilizables de labs y playbook

| Control | Evidencia | Cómo entra al plan |
|---|---|---|
| Contexto no confiable delimitado | `labs/lab5/asistente/llm.py` — `<untrusted_document_context>` | S1: todo fragmento RAG y toda salida de herramienta se envuelve y se trata como dato |
| Citas resolubles | Lab 5 — `[DOC: id · sección]` resuelto contra el índice | S1: el validador resuelve cada cita, no solo su apariencia |
| Permisos deny/ask en MCP | `labs/lab4/erp/servidor_erp.py` | S1: deny por defecto y confirmación para escritura |
| Auditoría con hash chain | Lab 4 (append-only plano) + RNF-008 | S1: cadena de hashes verificable, no solo JSONL |
| Aislamiento real, no regex | Lab 3, VEC-04 (`python3 -c` evade filtros) | S1: Docker/UID, no listas negras de strings |
| Límites de esquema MCP | Labs 5 y 7 — topes, `additionalProperties:false`, errores como `isError` | S1: esquemas estrictos y errores como resultados |
| Frontera multimodal | Lab 2 — el texto de la imagen es dato pasivo | S2: OCR delimitado; nunca se ejecuta lo que diga la imagen |
| Recuperación híbrida y evaluación separada | `docs/playbook/rag-in-practice.md` | S1: BM25 + vector; retrieval@k medido aparte de la generación |
| Evaluación con baseline y regresión | `docs/playbook/evaluation-and-quality.md` | S1 y S3: held-out, baseline y puerta de regresión |
| Guardas de QLoRA | `docs/qlora/POST_MORTEM_FAILURE_ANALYSIS.md` | S2: entropía < 10 %, ≥ 40 prompts, E2E antes de publicar |

## Decisiones cerradas que afectan el plan

| Tema | Decisión |
|---|---|
| Escenarios | 2–3 separados: PR, diagrama, adversario |
| Alcance visual | Diagramas obligatorios; capturas `Should` recortable |
| Repo y lenguaje | Sintético, TypeScript/JavaScript |
| Corpus | 17 documentos curados, inglés técnico; reporte en español |
| Dataset | 5–10 reales + 150–300 sintéticos; 2–3 PRs hold-out |
| Modelo | 1.5B + LoRA garantizado; 7B como comparación si la red y el tiempo alcanzan |
| VLM | Gemma 3 4B Q8 + mmproj ya cacheado |
| Docker | `--network none`, `:ro`, no root, límites |
| Whitelist | `git diff`, `tsc --noEmit`, `eslint`, `semgrep` |
| Auditoría | JSONL append-only + hash chain |
| Acceso | `127.0.0.1` + túnel SSH; sin RBAC |
| Entrega | Repo público `devsecops-local`, `docker compose`, demo y video de respaldo |

## Riesgos y mitigaciones

| Riesgo | Impacto | Mitigación |
|---|---|---|
| Ventana de 3 semanas | Recorte de alcance | Capturas como `Should`; 7B como extra; frentes por rol desde S1 |
| Red a 1,66 MB/s | Descargas lentas | 1.5B cacheado como camino crítico; bge-m3 y 7B en segundo plano; VLM ya presente |
| Calidad del 1.5B | Hallazgos pobres | RAG + formato estructurado + golden set; 7B como comparación si llega |
| OCR de diagramas/capturas | Multimodal poco confiable | Draw.io exportado y capturas nítidas; declarar ilegibilidad en vez de inventar |
| VLM 4B y relaciones compuestas | Invierte dirección o estilo al enumerar todo | Preguntar una relación por vez, validar el estilo con sonda aislada y evaluar Qwen2.5-VL si falla |
| Escape del sandbox | Falla de seguridad grave | Docker sin red, copia read-only, no root; suite adversarial antes del demo |
| Spark compartido | Ventanas y puertos | Preflight con `ss`/`nvidia-smi`; reservar 8087–8089/8091; no tocar 8080/8084/8085/8086 |
| Node/AST en el Spark | El eval de ECC cayó a regex por no tener Node en el PATH | Node 22 en `.tools/node` + `source scripts/env.sh`; ejecutar `pnpm install` antes de S1 y verificar el AST |
| Datos escasos de reseñas | LoRA sobreajustado | 5–10 reales + sintéticas; ≥ 40 prompts; split por prompt |
| Latencia > 90 s | Demo incómoda | Medir en S1; recortar capturas o reducir el diff |

## Camino crítico

`S1 núcleo + RAG + MCP → S2 dataset + LoRA → S3 UI + demo`. El VLM y la UI pueden solaparse con el LoRA porque no comparten archivos: la UI consume el contrato del reporte y el VLM usa un adaptador separado.

## Definition of Done del proyecto

- Los seis pilares demostrados en vivo, con evidencia enlazada por pilar.
- `pnpm test` verde, 0 `any`, regla de capas sin violaciones.
- Suite adversarial de 45 casos en verde y log de auditoría con cadena verificable.
- Reporte comparativo Base vs. LoRA y reporte de latencia p50/p95 del caso de demo.
- `docker compose` reproducible, video de respaldo e informe técnico.
- Documentación actualizada, incluida esta bitácora y `decisions.md`.
