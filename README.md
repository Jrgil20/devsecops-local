# Proyecto del curso — DevSecOps Local

Asistente de ingeniería de software y revisión de arquitectura que corre 100 % local sobre el DGX Spark. Cubre los seis pilares del proyecto final integrador: LLM local, VLM, MCP, RAG, LoRA y seguridad para LLMs.

## Documentación fundacional

- [Visión del proyecto](./docs/00-vision.md)
- [Alcance del MVP](./docs/01-alcance.md)
- [Requisitos funcionales](./docs/02-requisitos-funcionales.md)
- [Requisitos no funcionales](./docs/03-requisitos-no-funcionales.md)
- [Features y mapeo a los seis pilares](./docs/04-features.md)
- [Stack sugerido](./docs/05-stack-sugerido.md)
- [Plan de trabajo](./docs/06-plan-de-trabajo.md)
- [Seguridad del asistente](./docs/07-seguridad.md)
- [Estado de implementación](./docs/08-estado-implementacion.md)
- [Decisiones del proyecto](./docs/decisions.md)
- [Requisitos del curso](./docs/requirements.md)
- [Base de seguridad](./security/README.md) — allowlist, patrones de secretos, payloads y auditoría

## Estado

- [x] Requisitos del curso capturados
- [x] Idea elegida: Opción 6 — DevSecOps Local
- [x] Documentación fundacional (visión, alcance, RF, RNF, features, stack, plan)
- [x] Bases de seguridad (threat model, allowlist, patrones de secretos, auditoría)
- [x] Repositorio propio y esqueleto del monorepo
- [x] Seis vertientes con adaptadores, tests y mediciones en el Spark
- [ ] Orquestador, UI y demo end-to-end sobre el DGX Spark

## Relacionado

- Propuesta pausada: [`../proyecto-hardwareguard/`](../proyecto-hardwareguard/) — HardwareGuard AI (solo documentación; no implementar).
