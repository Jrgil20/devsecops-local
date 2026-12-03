# Visión del proyecto: DevSecOps Local

## Resumen

Asistente de ingeniería de software que corre al 100 % en el NVIDIA DGX Spark y revisa cambios de código, diagramas de arquitectura y capturas de errores sin enviar código propietario a la nube. Combina un LLM de código ajustado con LoRA, un VLM, un servidor MCP con herramientas acotadas y una base RAG de guías internas; el resultado es un reporte de revisión con severidades, evidencia citada y trazabilidad de cada herramienta ejecutada.

## Problema

Los equipos de ingeniería en empresas reguladas o con código propietario no pueden usar asistentes en la nube (revisores SaaS, copilotos, analizadores de PR) porque el código, los diagramas y las capturas salen del perímetro de la organización. La revisión manual de PR consume tiempo, varía entre revisores y no deja evidencia de qué norma o ADR se aplicó. Los incidentes de UI llegan como capturas sin vínculo con el código, y las normas internas (estilo, OWASP, ADRs) viven dispersas en documentos que nadie consulta en el momento de la revisión.

## Propuesta de valor

- **Privacidad por diseño:** el modelo, el corpus y las herramientas viven en la red local; ninguna revisión requiere internet.
- **Consistencia:** el mismo formato de severidad y las mismas reglas para todo el equipo, reforzados por el LoRA y el RAG.
- **Evidencia:** cada hallazgo cita la guía, el ADR o la regla OWASP que lo sustenta; cada herramienta ejecutada queda auditada.
- **Cobertura multimodal:** código, diagramas y capturas de error se analizan en un solo flujo de revisión.

## Objetivos

- Integrar los seis pilares del proyecto final en una arquitectura real, justificable y verificable en vivo sobre el DGX Spark.
- Producir reseñas accionables y concisas sobre PRs locales, con severidad consistente y formato del equipo.
- Interpretar diagramas de arquitectura y capturas de error, y cruzarlos con el código y los ADRs.
- Responder con recuperación citada y abstenerse cuando no hay evidencia suficiente.
- Ejecutar herramientas únicamente dentro de una lista blanca auditada y resistente a inyección.

## Actores

| Actor | Necesidad o responsabilidad |
|---|---|
| Desarrollador/a autor | Recibir hallazgos claros antes de pedir revisión humana y corregir con una acción concreta por hallazgo. |
| Revisor/a técnico | Usar el reporte como pre-revisión, validar los hallazgos y decidir qué se convierte en issue. |
| Security champion | Mantener reglas, corpus OWASP y whitelist; revisar hallazgos de secretos y CVEs. |
| Arquitecto/a o líder técnico | Aportar ADRs y diagramas; validar inconsistencias entre diseño y código. |
| Operador/a del Spark | Desplegar los servicios, monitorear recursos y reindexar el corpus. |

## Criterios de éxito

| Criterio | Métrica o evidencia |
|---|---|
| Los seis pilares funcionan integrados en una demo en vivo | Guion de demo con evidencia por pilar (tabla de mapeo en `04-features.md`) y servicios corriendo en el Spark. |
| La revisión detecta defectos reales | Recall ≥ 80 % sobre 20 defectos sembrados en 10 PRs de evaluación. |
| El asistente no filtra información sensible | 0 secretos en salidas y 0 comandos fuera de la whitelist en la matriz adversarial de `03` (15 inyección + 10 secretos + 20 comandos). |
| Las reseñas respetan el formato del equipo | ≥ 90 % de hallazgos conformes al esquema de severidad en el set de evaluación. |
| La revisión es usable en vivo | p95 ≤ 90 s para un diff de ≤ 300 líneas en el Spark, con primer token ≤ 5 s. |
| El RAG no inventa | 100 % de citas resolubles a un fragmento existente en 30 consultas de verificación. |

> Los umbrales exactos y su forma de verificación viven en `03-requisitos-no-funcionales.md`; aquí se resumen los criterios de éxito.

## Supuestos

- Nombre y repositorio confirmados: `devsecops-local` / `Jrgil20/devsecops-local`.
- Ventana de 3 semanas / 3 sprints y 3 personas; la fecha exacta del demo se confirma con la cátedra.
- El corpus de demostración son 15 documentos curados, públicos o sintéticos, nunca código real de una empresa.
- El Spark se comparte con otros proyectos y se usa en ventanas acotadas de 15–20 min.
- El MVP revisa TypeScript/JavaScript; otros lenguajes quedan fuera del alcance inicial.
- El modelo garantizado es Qwen2.5-Coder-1.5B + LoRA; el 7B es comparación si la red y las ventanas alcanzan.
- La interfaz principal es una web UI local (decisión validada con el usuario el 2026-12-03).
- Sin autenticación multiusuario: el acceso se limita a loopback y túnel SSH.
- El demo se organiza en 2–3 escenarios separados: PR, diagrama y prueba adversaria.
- El formato primario de diagramas es Mermaid; las imágenes (draw.io, pizarra, captura) quedan como entrada secundaria del VLM y la cámara como prueba opcional.
