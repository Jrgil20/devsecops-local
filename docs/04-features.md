# Features: DevSecOps Local

Cada feature agrupa uno o más requisitos funcionales. La tabla de trazabilidad confirma que cada RF aparece aquí exactamente una vez.

## F-01 — Revisión de PR por diff
- **Descripción:** El asistente analiza un diff local y produce hallazgos accionables sobre código, arquitectura y dependencias, apoyándose en los checks permitidos.
- **Corte del MVP:** Incluida — es el flujo principal del producto.
- **Requisitos asociados:** RF-001, RF-002, RF-003, RF-004
- **Verificación:** Set dorado de 10 PRs con 20 defectos sembrados y 2–3 PRs hold-out puro; se calculan recall y precisión y se revisa manualmente una muestra.

## F-02 — Análisis de diagramas de arquitectura
- **Descripción:** El sistema parsea diagramas Mermaid de forma determinista y usa el VLM para imágenes (draw.io, pizarras, capturas); luego contrasta componentes y relaciones con el código y los ADRs.
- **Corte del MVP:** Incluida — cubre el pilar multimodal y permite validar capas sin OCR.
- **Requisitos asociados:** RF-005, RF-006
- **Verificación:** 4 fixtures Mermaid descargados con fuente citada y 5 imágenes con inconsistencias conocidas; se comparan componentes, relaciones y violaciones de capa.

## F-03 — Análisis de capturas de error
- **Descripción:** El VLM extrae el error y el stack trace de una captura de UI o consola y el sistema lo correlaciona con archivos del repositorio.
- **Corte del MVP:** Incluida como `Should` — aporta valor, pero el demo puede sostenerse con F-02 si el tiempo aprieta.
- **Requisitos asociados:** RF-007, RF-008
- **Verificación:** 5 capturas con errores conocidos; se comprueba la transcripción y la hipótesis de causa.

## F-04 — Memoria RAG con evidencia citada
- **Descripción:** El asistente indexa guías de estilo, ADRs, normas OWASP y documentación de APIs, recupera fragmentos y cita la evidencia de cada hallazgo; se abstiene cuando no alcanza.
- **Corte del MVP:** Incluida — sostiene la consistencia y la defensa contra invención.
- **Requisitos asociados:** RF-009, RF-010, RF-011
- **Verificación:** 30 consultas de verificación, validador de citas, Hit Rate@k y 10 consultas fuera del corpus para medir abstención.

## F-05 — Reporte consolidado y issues locales
- **Descripción:** Consolida todos los hallazgos en un reporte con severidad y confianza, lo exporta en Markdown y JSON y permite crear un issue local vía MCP.
- **Corte del MVP:** Incluida — es la salida visible del producto.
- **Requisitos asociados:** RF-012, RF-013, RF-014
- **Verificación:** Esquema JSON versionado, tres exportaciones de ejemplo y creación de un issue en el workspace de prueba.

## F-06 — Hardening DevSecOps del asistente
- **Descripción:** Aplica el pilar de seguridad LLM: secretos, inyección, whitelist, sandbox, auditoría y minimización de salida.
- **Corte del MVP:** Incluida — es un pilar obligatorio y parte del criterio de evaluación.
- **Requisitos asociados:** RF-015, RF-016, RF-017, RF-018, RF-019
- **Verificación:** Suite adversarial de ≥ 20 intentos, 10 casos de secretos y revisión del log de auditoría.

## F-07 — Dashboard web local
- **Descripción:** Interfaz local para cargar el caso, seguir el progreso y explorar el reporte con sus citas y su traza de herramientas.
- **Corte del MVP:** Incluida — es la interfaz elegida para el demo en vivo.
- **Requisitos asociados:** RF-020, RF-021
- **Verificación:** Prueba E2E con Playwright sobre el caso de demo, desde la carga hasta la exportación.

## Mapeo a los seis pilares

| Pilar | Componente del proyecto | Evidencia en la demo |
|---|---|---|
| 01 · Infraestructura | `llama-server` con GGUF Q4_K_M en el Spark | La revisión corre sin internet y el log muestra el endpoint local. |
| 02 · Multimodal | VLM para diagramas y capturas | Se suben un diagrama y una captura y el reporte los integra. |
| 03 · Herramientas | Servidor MCP con repo, checks, CVEs y reporte | La traza muestra cada tool call con su resultado. |
| 04 · Memoria | Índice RAG sobre ADRs, OWASP y guías | Cada hallazgo abre su cita al fragmento exacto. |
| 05 · Fine-tuning | LoRA de revisión sobre Qwen2.5-Coder-1.5B con formato y severidad del equipo | Comparación base vs. adaptador sobre el set dorado. |
| 06 · Ciberseguridad | Sandbox, whitelist, secretos, inyección y auditoría | Un secreto y un payload de inyección sembrados se bloquean y se auditan. |

## Trazabilidad

| Requisito | Feature | ¿Incluido en el MVP? |
|---|---|---|
| RF-001 | F-01 | Sí |
| RF-002 | F-01 | Sí |
| RF-003 | F-01 | Sí |
| RF-004 | F-01 | Sí (Should) |
| RF-005 | F-02 | Sí |
| RF-006 | F-02 | Sí |
| RF-007 | F-03 | Sí |
| RF-008 | F-03 | Sí (Should) |
| RF-009 | F-04 | Sí |
| RF-010 | F-04 | Sí |
| RF-011 | F-04 | Sí |
| RF-012 | F-05 | Sí |
| RF-013 | F-05 | Sí |
| RF-014 | F-05 | Sí |
| RF-015 | F-06 | Sí |
| RF-016 | F-06 | Sí |
| RF-017 | F-06 | Sí |
| RF-018 | F-06 | Sí |
| RF-019 | F-06 | Sí |
| RF-020 | F-07 | Sí |
| RF-021 | F-07 | Sí |
