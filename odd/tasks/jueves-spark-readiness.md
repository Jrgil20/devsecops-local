# Preparación de la ventana del jueves

Objetivo: dejar listos en local el set dorado, el arnés de evaluación y el dataset LoRA para que la ventana del Spark del jueves solo ejecute y mida. Rama `feat/spark-readiness`. Entrega en unidades de trabajo de ~400 líneas. Runners: `pnpm test` (vitest) y `python3 -m unittest`.

## Specs

- **S1** — Pedido del usuario (2026-12-08), verbatim: "hay que preparar todo de nuestro proyecto para el jueves, asi nos conectamos rapido y tenemos gran parte del trabajo lista". Alcance confirmado por el usuario: set dorado + arnés + dataset LoRA, sin UI ni PoC.
- **S2** — Set dorado (hoja de ruta §3), verbatim: "10 PRs sintéticos con ~20 defectos; 2–3 hold-out puro; cita obligatoria". Los diez PRs y los 21 defectos ya existen en `fixtures/prs/`; falta marcar 2–3 PR como hold-out puro y hacer que el scoring exija cita al documento del corpus que define la regla del defecto.
- **S3** — Arnés (hoja de ruta §5), verbatim: "Comando único que corre el set contra cualquier endpoint" con aceptación "Mismo comando para 7B base y 1.5B + LoRA". Debe reportar aciertos (recall), falsos positivos por PR, porcentaje de citas correctas y latencia p50/p95, y permitir la tabla base vs LoRA.
- **S4** — Dataset LoRA (hoja de ruta §3 y §5), verbatim: "5–10 casos reales + 150–300 sintéticos, split por prompt" y "Esquema + generador de plantillas" con aceptación "`--dry-run` sin filas descartadas". Los casos reales salen de los PR de entrenamiento (nunca de los hold-out). El split por prompt lo sigue haciendo `training/split_dataset.py`.
- **S5** — Runbook de la ventana (hoja de ruta §6), verbatim: "Ensayo de demo y mediciones p50/p95" y §7 "Puertos / memoria". Un documento con preflight, puertos 8087/8089, comandos exactos, criterios de aceptación y fallos conocidos; los scripts no abren SSH.
- **S6** — Umbral de mejora (hoja de ruta §9.1), verbatim: "definir antes de la ráfaga el % mínimo de hallazgos con cita y el máximo de FP por PR". Umbral confirmado el 2026-12-08 (D-39) y detallado en el runbook §8.

## Tasks

| ID | S | Ruta | Estado |
|---|---|---|---|
| T1 | S2 | inline | Hecho — `expected.json` v2 con `holdout`, validador y 15 tests |
| T2 | S3 | inline | Hecho — paquete `@devsecops/evaluation` (26 tests) |
| T3 | S3 | inline | Hecho — CLI `evaluation/run_golden_set.mjs` y `compare_runs.mjs` con modo mock |
| T4 | S4 | inline | Hecho — prompt compartido y guardia vitest byte a byte |
| T5 | S4 | inline | Hecho — generador con 247 filas, 0 descartes y entropía 8,9 % |
| T6 | S5, S6 | inline | Hecho — runbook, READMEs, estado, hoja de ruta y decisiones |

## Log

- **L1** — 2026-12-08, pedido del usuario verbatim: "hay que preparar todo de nuestro proyecto para el jueves, asi nos conectamos rapido y tenemos gran parte del trabajo lista".
- **L2** — Exploración 2026-12-08: el núcleo tiene 267 tests TS y 24 Python en verde; `fixtures/prs/` ya contiene 10 diffs, 21 defectos esperados, validador y tests. Faltan hold-out, arnés, generador y runbook. `eval` no existe en el repo.
- **L3** — Decisión de alcance: el set dorado se queda en `fixtures/prs/` (ya validado y probado) y el arnés vive en `evaluation/` + `packages/evaluation`; no se duplica el set en otra ruta.
- **L4** — Política de scoring propuesta: match por PR + archivo + línea con tolerancia ±2 y asignación uno a uno; cita válida = evidencia resuelta cuyo documento es el del `id` de frontmatter igual a la regla esperada; recall cuenta defectos, precisión = matches / hallazgos, FP = hallazgos sin defecto asignado.
- **L5** — Hold-out elegido: PR-005, PR-007 y PR-009. Dejan al menos un PR de entrenamiento por categoría (ARCH-001, OWASP-LLM-01/02/03, API-001, STYLE-001, ADR-005).
- **L6** — Engram no está disponible en esta sesión; el espejo de la memoria queda pendiente y se registra aquí.
- **L7** — Defecto encontrado al generar el dataset: la heurística de entropía redactaba rutas del diff (`packages/core/src/domain/review/ReviewPolicy.ts` → `[REDACTED:high_entropy].ts`), así que el modelo nunca veía los archivos. Corregido en `SecretScanner` y en el redactor del generador: se ignoran candidatos con `/` sin marcadores base64. Dos tests nuevos; nota en `security/README.md`.
- **L8** — Verificación 2026-12-08: `pnpm -r build` verde; 297 tests TS en 27 archivos; 36 tests de training, 15 de fixtures y 5 de corpus; validador del set dorado 0 violaciones; dataset 247 filas, 247 prompts distintos, 0 descartes, split 198/49; autochequeo del arnés 21/21 con citas 100 % y FP 0; corrida hold-out con 3 PR y 6 defectos.
- **L9** — Commits: rama `feat/spark-readiness` (ver `git log`); push y PR quedan a decisión del usuario.
- **L10** — Verificación independiente del cambio de seguridad (2026-12-08): PASS, sin bloqueos y 3 avisos. Medio corregido: el patrón `aws_secret_key` cubría solo `=`, así que las formas YAML/JSON etiquetadas quedaban fuera; se amplió a `=`/`:` y comillas, con tests en TS y en el redactor Python. Bajo corregido: paridad del redactor Python fijada con 5 tests. Bajo aceptado: las rutas absolutas del host tampoco se redactan; no hay requisito de prompt que lo exija.
- **L11** — Umbral confirmado por el usuario el 2026-12-08 (D-39): ≥ 9/10 PR con JSON válido, citedRecall hold-out ≥ 0,50, FP/PR ≤ 1,0 y delta ≥ +0,20 sobre la base. Se registra en decisiones, runbook y hoja de ruta; no se cambia durante la ventana.
