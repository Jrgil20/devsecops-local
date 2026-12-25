# Alcance del MVP: DevSecOps Local

## Incluido (IN)

- Ingreso de un caso desde la web UI: selector visual de carpetas locales, `git diff` local (working/staged/refs), subida de `.diff`/`.patch`/`.mmd` y hasta 4 imágenes; importación opcional de PR/repo público de GitHub únicamente bajo el flag explícito `--allow-github`.
- Revisión del diff con hallazgos por archivo y línea, severidad, explicación y sugerencia accionable.
- Verificación de reglas de arquitectura contra ADRs y reglas de capas.
- Ejecución de linters y pruebas permitidas dentro de un sandbox y anexo de resultados al reporte.
- Consulta de CVEs locales para las dependencias modificadas.
- Interpretación de diagramas Mermaid con parser determinista y de imágenes (draw.io, pizarra, captura) con VLM; contraste con código y ADRs.
- Cámara como entrada opcional de laboratorio, nunca como caso principal del demo.
- Interpretación de capturas de UI o consola y correlación con archivos del repositorio.
- RAG sobre guías de estilo, ADRs, normas OWASP internas y documentación de APIs, con citas.
- Corpus inicial de 17 documentos curados en inglés técnico; reporte final en español.
- Reporte consolidado con severidad y confianza; exportación en Markdown y JSON; creación de issues locales.
- Demo en 2–3 escenarios separados (PR, diagrama y adversario), con video de respaldo.
- Hardening: detección de secretos, defensa ante prompt injection, whitelist de comandos, sandbox sin red, auditoría y minimización de salida.
- Dashboard web local con progreso de la revisión y traza de herramientas.
- Servicios atados a `127.0.0.1` y acceso remoto solo por túnel SSH.

## Excluido (OUT)

| Capacidad | Motivo |
|---|---|
| Dependencia de GitHub o GitLab (API con tokens, App, webhooks) | DevSecOps Local **no necesita** red externa ni credenciales y es más seguro offline por defecto. Solo existe importación **opcional** (`--allow-github`) de PRs/repos públicos sin tokens ni webhooks, para que usarlo no sea una limitación. |
| Auto-fix y auto-commit | Requiere garantías de corrección y permisos de escritura que exceden el MVP; el asistente propone, no aplica cambios. |
| Autenticación multiusuario y RBAC | El demo corre con un operador único; el acceso se restringe a loopback y túnel SSH, sin RBAC ni sesiones. |
| Despliegue productivo, alta disponibilidad y SLA | Es un integrador académico verificable en vivo, no un servicio en producción. |
| Fine-tuning del VLM | Se usa un VLM preentrenado; el ajuste LoRA se reserva al LLM de revisión. |
| Indexación de monorepos completos | El corpus y el repositorio de demo se acotan para sostener latencia y precisión. |
| Ejecución de comandos arbitrarios | Prohibido por diseño; solo corre la whitelist aprobada. |
| Chat libre generalista | El producto es un flujo de revisión con entradas y salidas definidas, no un asistente conversacional abierto. |
| Revisión de lenguajes distintos de TypeScript/JavaScript | Supuesto del MVP para acotar reglas, linters y set de evaluación. |
| Edición automática de diagramas | El asistente señala inconsistencias; no modifica archivos draw.io ni pizarras. |

## Ideas futuras

- Integración con una GitHub App self-hosted o con GitLab local.
- Revisión multi-lenguaje con reglas y linters por ecosistema.
- Detección de drift de arquitectura sobre el historial completo, no solo el diff.
- Aprendizaje del feedback del revisor mediante ejemplos dinámicos (few-shot).
- Panel de métricas de calidad de revisión por equipo.
- Exportación a SARIF para integrarse en un CI local.

## Criterio de corte

Una capacidad entra al MVP solo si cumple las tres condiciones: (1) demuestra al menos uno de los seis pilares en la demo en vivo, (2) puede verificarse con el set dorado o la suite adversarial, y (3) no exige red externa ni credenciales de terceros. Lo que no cumpla las tres queda en OUT o en ideas futuras.
