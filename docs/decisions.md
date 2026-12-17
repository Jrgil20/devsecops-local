# Decisiones del proyecto

Registro de las decisiones tomadas durante la definición. Las que siguen abiertas se marcan como pendientes y no bloquean el arranque del sprint 1.

| ID | Decisión | Estado | Evidencia |
|---|---|---|---|
| D-01 | Idea seleccionada: Opción 6 — Asistente de Ingeniería de Software y Revisión de Arquitectura (DevSecOps Local). | Confirmada | Brief del usuario, 2026-12-03. |
| D-02 | Interfaz principal: web UI local con carga de repo, diff e imágenes y reporte navegable. | Confirmada | Respuesta del usuario al checkpoint, 2026-12-03. |
| D-03 | Reutilizar de Edge Clean Copilot el pipeline (recetas LoRA, GGUF, `llama-server`, CLI hexagonal, mock y evaluación), no el adaptador ya entrenado. | Confirmada | Brief del usuario y `06-plan-de-trabajo.md`. |
| D-04 | Entrada de casos desde repositorios y diffs locales; sin API de GitHub/GitLab en el MVP. | Confirmada | Respuesta #5, 2026-12-03. |
| D-05 | Modelo garantizado: Qwen2.5-Coder-1.5B-Instruct + LoRA (base cacheada). Qwen2.5-Coder-7B se usa como comparación si la descarga y las ventanas alcanzan. Medición del 2026-12-03: 164 tok/s con el 1.5B Q4_K_M en el GB10. | Confirmada | Respuestas #13 y #15; benchmark del Spark. |
| D-06 | VLM: Gemma 3 4B-it Q8_0 + `mmproj` ya presentes en el Spark. Validado el 2026-12-03: 54,9 tok/s, 5/5 componentes y 3/3 flechas sólidas; las relaciones compuestas requieren descomposición. Qwen2.5-VL-7B solo si se descarga y aporta una mejora medida. | Confirmada | Respuesta #14; smoke test del Spark. |
| D-07 | Embeddings: bge-m3 F16 GGUF servido por `llama-server`; índice híbrido BM25 + `sqlite-vec`. | Confirmada | Respuesta #21; smoke test del 2026-12-03: 1024 dims, 89 ms, top-1 0,960. |
| D-08 | Modelo maestro del dataset sintético: Qwen3-Coder-30B servido en `127.0.0.1:8080` del laboratorio. | Confirmada | Respuesta #17; endpoint verificado el 2026-12-03. |
| D-09 | Nombre y repositorio: `devsecops-local` / `Jrgil20/devsecops-local` (público). | Confirmada | Respuestas #33 y #34. |
| D-10 | Copia en el Spark: `~/devsecops-local` en `dgx-spark` (`ucab-spark1`, 192.168.6.35, host `spark-0fbc`). | Confirmada | Verificado el 2026-12-03. |
| D-11 | Acceso: servicios en `127.0.0.1` y acceso remoto por túnel SSH; sin RBAC ni multiusuario. | Confirmada | Respuestas #22 y #29; RNF-013. |
| D-12 | Auditoría: JSONL append-only con SHA-256 encadenado y verificación de la cadena. | Confirmada | Respuesta #25; RNF-008. |
| D-13 | Sandbox: Docker `--network none`, montaje `:ro`, usuario no root y límites de CPU/memoria/tiempo. | Confirmada | Respuesta #22. |
| D-14 | Whitelist MCP: `git diff`, `tsc --noEmit`, `eslint` y `semgrep`, versionada en `mcp-allowlist.json`. | Confirmada | Respuestas #23. |
| D-15 | Demo: 2–3 escenarios separados (PR, diagrama, adversario), con video de respaldo y ejecución local de emergencia. | Confirmada | Respuestas #1, #2 y #32. |
| D-16 | Repo y lenguaje de demo: sintético, TypeScript/JavaScript, sin datos de clientes ni PII. | Confirmada | Respuestas #3, #4 y #12. |
| D-17 | Corpus: 17 documentos curados en inglés técnico; reporte final en español. | Confirmada | Respuestas #7, #8 y #9. |
| D-18 | Dataset LoRA: 5–10 reseñas reales + 150–300 sintéticas, con 2–3 PRs hold-out puro. | Confirmada | Respuestas #10, #11 y #18. |
| D-19 | Ventana: 3 semanas / 3 sprints, 3 personas; roles por frente (MCP/seguridad, RAG/LoRA, VLM/UI). | Confirmada | Respuestas #27 y #28; asignación exacta pendiente del grupo. |
| D-20 | Umbrales: recall ≥ 80 %, precisión ≥ 70 %, p95 ≤ 90 s, formato ≥ 90 %, Hit Rate@k y tasa de bloqueo. | Confirmada | Respuestas #19 y #21. |
| D-21 | Comparación Base vs. LoRA obligatoria, con las mismas métricas sobre el golden set. | Confirmada | Respuesta #20. |
| D-22 | Entrega: repo público, `docker compose`, demo en vivo, video de respaldo e informe técnico. | Confirmada | Respuestas #33, #35 y #36. |
| D-23 | Puertos: 8087 LLM, 8088 VLM, 8089 embeddings, 8091 UI; verificar con `ss` antes de cada corrida. | Confirmada | `ss -ltn` del 2026-12-03: 8080 y 8090 ocupados; 8087–8089 y 8091 libres. |
| D-24 | Toolchain del Spark: Node 22.23.5 + pnpm 9.15.9 user-local en `.tools/node`, activado con `source scripts/env.sh`; sin sudo ni instalación global. | Confirmada | Instalado y verificado el 2026-12-03 en `dgx-spark`. |
| D-25 | VLM: las relaciones se consultan de a una y el estilo de línea se valida con una sonda aislada; una enumeración compuesta no se acepta como evidencia. | Confirmada | Smoke test del 2026-12-03: acertó 5/5 componentes y falló una flecha punteada en la consulta compuesta. |
| D-26 | Contexto de inferencia: `-c 32768` para el LLM de revisión (flujo con esquemas de herramientas) y `-c 8192` para el VLM. | Confirmada | `inference-security-hardening`, procedimiento C; evita el agotamiento de contexto en agentes. |
| D-27 | Bases de seguridad creadas y versionadas: `docs/07-seguridad.md` + `security/` (allowlist, secret patterns, 15 payloads, audit policy). | Confirmada | Commit del 2026-12-03; checklist del skill `inference-security-hardening`. |
| D-28 | Diagramas: Mermaid (texto) como formato primario con parser determinista; imágenes (draw.io, pizarra, captura) por VLM; cámara solo como prueba opcional. | Confirmada | Pedido del usuario, 2026-12-03. |
| D-29 | El adaptador de ECC no sirve como revisor: no produce el JSON de hallazgos. El orquestador falla cerrado con `parse` y el LoRA de reseñas es obligatorio para el formato. | Confirmada | Smoke E2E del 2026-12-03 con 155 chunks y el 1.5B de ECC. |
| D-30 | El 7B base sigue el JSON pero no aplica la regla de capas, produce falsos positivos y no cita evidencia; el LoRA y el few-shot del corpus son obligatorios para precisión y citas. | Confirmada | E2E del 2026-12-03: 1 verdadero positivo, 3 falsos positivos, 0 citas. |
| D-31 | Índice de recuperación del MVP: `HybridIndex` (BM25 + coseno bge-m3) con snapshot JSON determinista y deduplicación por `chunk.id`; `sqlite-vec` queda como alternativa futura para evitar bindings nativos en ARM64/GB10. | Confirmada | Cierre de grietas 2026-12-03; RF-009/RNF-004; `docs/05-stack-sugerido.md`. |
| D-32 | Allowlist de comandos con coincidencia exacta por defecto y `extra_args: relative-paths` solo para `git diff`; reglas locales de semgrep para TypeScript/JavaScript. | Confirmada | Cierre de grietas 2026-12-03; RF-017/RNF-006; `security/allowlist.json` y `security/semgrep.yml`. |
| D-33 | El log de auditoría usa un lock exclusivo por archivo y relee la cadena antes de cada append; varias instancias o procesos comparten una sola cadena verificable. | Confirmada | Revisión adversarial 2026-12-03; RNF-008; `FileAuditLog`. |
| D-34 | Sanitización de imágenes con allowlist estricta de marcadores JPEG (sin APPn ni COM) y eliminación de EXIF/XMP en WebP antes del VLM. | Confirmada | Revisión adversarial 2026-12-03; frontera F3/RNF-006; `imageSanitizer.ts`. |
| D-35 | Opcionales descargados el 2026-12-03 en la laptop (`~/models-staging/`): Qwen3.5-9B Q4_K_M (5.680.522.464 bytes, SHA-256 `03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8`) y bge-reranker-v2-m3 Q4_K_M (438.376.864 bytes, SHA-256 `e186a244ed455b4ab66ec64339ce7427a6ae13f5c0b5e544de96e50f0f8b3673`). Se habilitan solo si el 1.5B + LoRA no alcanza el umbral del set dorado o si el PoC avanza. | Confirmada | Descarga verificada por tamaño contra la API de HF; sin prueba de carga porque el Spark no está en la red de casa. |
| D-36 | El set dorado v2 declara `holdout: [PR-005, PR-007, PR-009]` y el scoring exige cita al documento del corpus cuyo `id` de frontmatter es la regla esperada; recall y cited recall se reportan por partición. | Confirmada | Preparación 2026-12-08; S2/S3; `fixtures/prs/expected.json` v2 y `packages/evaluation`. |
| D-37 | La heurística de entropía ignora candidatos con `/` y sin marcadores base64 (`+`/`=`) para no redactar rutas del diff; los patrones nombrados cubren las formas etiquetadas, y `aws_secret_key` se amplió a `=`/`:` y JSON entrecomillado. | Confirmada | Defecto encontrado al generar el dataset: `packages/core/.../ReviewPolicy.ts` se redactaba como `high_entropy`; 3 tests del escáner y 5 del redactor; nota con el riesgo residual en `security/README.md`. |
| D-38 | El arnés puntúa por archivo + línea ±2 con asignación uno a uno, exige cita para el recall principal y reporta FP/PR y p50/p95 en el mismo run. | Confirmada | S3; `RunScore`, 26 tests y autochequeo `--mock perfect`. |
| D-39 | Umbral de mejora: ≥ 9/10 PR con JSON válido, citedRecall de hold-out ≥ 0,50, FP/PR ≤ 1,0 y delta ≥ +0,20 sobre la base. | Confirmada | Confirmado por el usuario el 2026-12-08; runbook §8; decide si se habilita el 9B. |
| D-40 | El LoRA Qwen3-4B entrenado sobre `train-v3` (3 épocas, `eval_loss` 0.4800, GGUF Q4_K_M) **no se adopta**: mismo arnés/contrato da All citas 0.10 vs 0.33 de la base, hold citas 0.17 vs 0.50, All rec 0.24 vs 0.67, aunque FP/PR 0.10 vs 1.00 y 7.5 s/PR vs 15.6 s/PR; JSON 10/10 en ambos. El reviewer de despliegue se mantiene 4B base + router 9B (`τ=0.80`). | Confirmada | Run `evaluation/runs/2026-12-15T14-10-03-066Z` (label `4b-lora`), `fp_analysis_train.mjs` y `holdout_audit.mjs`; runbook §13. |
| D-41 | Para la demo el reviewer de `8087` es `hermes-qa-security-reviewer-qwen3.5-4b` (`iknowkungfubar/hermes-qa-security-reviewer-Qwen3.5-4B-GGUF`, Qwen3.5-4B + LoRA SFT/GRPO, Apache-2.0, GGUF Q5_K_M 2.94 GiB, SHA-256 `feb3e111279d1230f3a69cadbdfadc68c267255c1243bfa60c9b3980ba63436d`), en `~/models/hermes-qa-security-reviewer-qwen3.5-4b/`. Se actualizan `scripts/start.sh`, `scripts/launch-demo.sh` y `scripts/download_models.py`. | Confirmada | Prueba local 2026-12-17: `review-smoke.mjs` OK y hold-out `hybrid` (`evaluation/runs/2026-12-17T18-14-37-974Z`) JSON 3/3, recall 0.67, precisión 0.67; pendiente corrida `fused` en Spark; runbook §14. |

## Preguntas abiertas

- **#6 — Reutilización de Lab 5:** validar con el profesor si se puede reutilizar el esqueleto de transporte MCP y chunking; el dominio, el corpus, el dataset y las defensas se escriben desde cero.
- **#15 — Ventanas de GPU:** confirmar con el laboratorio la reserva de 3–4 ventanas de 15–20 min.
- **#21 — Métricas de rúbrica:** confirmar si exige métricas adicionales además de Hit Rate@k, bloqueo y latencia p50/p95.
- **#28 — Roles:** confirmar la cantidad real de integrantes y el reparto de los tres frentes.
- **#31 — Exclusividad de GPU:** confirmar si hay ventana dedicada o solo GPU compartida.
- **#36 — Formato de entrega:** confirmar en Canvas/Módulo 7 si basta `docker compose` + demo + video o exigen otro artefacto.
