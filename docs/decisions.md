# Decisiones del proyecto

Registro de las decisiones tomadas durante la definición. Las que siguen abiertas se marcan como pendientes y no bloquean la documentación fundacional.

| ID | Decisión | Estado | Evidencia |
|---|---|---|---|
| D-01 | Idea seleccionada: Opción 6 — Asistente de Ingeniería de Software y Revisión de Arquitectura (DevSecOps Local). | Confirmada | Brief del usuario, 2026-12-03. |
| D-02 | Interfaz principal: web UI local con carga de repo, diff e imágenes y reporte navegable. | Confirmada | Respuesta del usuario al checkpoint, 2026-12-03. |
| D-03 | Reutilizar de Edge Clean Copilot el pipeline (recetas LoRA, GGUF, `llama-server`, CLI hexagonal, mock y evaluación), no el adaptador ya entrenado. | Confirmada | Brief del usuario y alcance de `05-stack-sugerido.md`. |
| D-04 | Entrada de casos desde repositorios y diffs locales; sin API de GitHub/GitLab en el MVP. | Provisional | Supuesto A3 de la visión; coherente con la restricción de privacidad. |
| D-05 | Modelo de revisión Qwen2.5-Coder-7B-Instruct + LoRA; VLM Qwen2.5-VL-7B-Instruct como opción principal. | Provisional | `05-stack-sugerido.md`; pendiente de validar en el Spark. |
| D-06 | Puertos propuestos: 8087 (LLM), 8088 (VLM), 8089 (embeddings), 8091 (UI). | Pendiente | Confirmar contra los servicios del clúster; ECC usa 8085/8086. |
| D-07 | Stack del MVP: TypeScript hexagonal para el producto y Python solo para entrenamiento y evaluación. | Provisional | Convenciones de ECC y `05-stack-sugerido.md`. |
| D-08 | Corpus de demo público o sintético; nunca código real de una empresa. | Provisional | Supuesto de la visión. |
| D-09 | Nombre de trabajo y repositorio: `DevSecOps Local` / `Jrgil20/devsecops-local` (renombrable si cambia el nombre definitivo). | Provisional | Repositorio creado el 2026-12-03. |
| D-10 | Copia en el Spark: `~/devsecops-local` en `dgx-spark` (`ucab-spark1`), clon de `main`. | Confirmada | Verificado el 2026-12-03 con un clone limpio de `main`. |

## Preguntas abiertas

- ¿Equipo, roles y fecha de demo?
- ¿Ruta y usuario del Spark donde vivirá la copia del proyecto? — Resuelto: `~/devsecops-local` en `dgx-spark`.
- ¿Tamaño y origen del corpus real de ADRs y guías para el LoRA y el RAG?
