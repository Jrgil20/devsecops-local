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
- [Hoja de ruta: núcleo, PoC y Spark](./docs/09-roadmap-nucleo-poc-spark.md)
- [Runbook de la ventana del jueves](./docs/10-runbook-ventana-spark.md)
- [Análisis del LoRA 4B frente a las expectativas del final](./docs/11-analisis-lora-final.md)
- [Informe final y guion de demo](./docs/12-informe-final-y-guion-demo.md)
- [Privacy Gate como alternativa al modo 100 % local](./docs/13-privacy-gate-como-alternativa.md) — opción documentada, no implementada
- [Patrón Privacy & Secret Gate](./docs/14-patron-privacy-gate.md) — guía de diseño reutilizable
- [Set dorado y política de scoring](./fixtures/prs/README.md)
- [Arnés de evaluación](./evaluation/README.md)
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
- [x] Set dorado v2 con hold-out, arnés de evaluación y generador del dataset LoRA
- [x] Evaluación base vs LoRA en el Spark (resultado negativo documentado; se mantiene 4B base + router 9B, ver [análisis LoRA](./docs/11-analisis-lora-final.md) y D-40)
- [x] UI y demo end-to-end sobre el DGX Spark (318 tests TS + 57 Python, suite adversarial 45/45, E2E 6 pilares verificado; ver [informe final y guion de demo](./docs/12-informe-final-y-guion-demo.md))
- [ ] PoC HardwareGuard AI (alcance reducido, después del núcleo) — ver hoja de ruta

## Inicio rápido

```bash
# Lanzamiento en un clic (detecta Spark local, abre túnel SSH a dgx-spark o cae a --mock)
./scripts/launch-demo.sh

# Modo offline en laptop sin GPU (UI en http://127.0.0.1:8091)
./scripts/start.sh --mock

# En el DGX Spark (levanta los 6 servicios en 127.0.0.1 en ~5 s)
./scripts/start.sh --spark

# Instalar acceso directo de escritorio (DevSecOps-Local.desktop)
./scripts/install-desktop-shortcut.sh
```

### Opción sin Spark (Google Colab T4)

Cuando no tienes acceso al DGX Spark, usa [`notebooks/colab-workflow.ipynb`](./notebooks/colab-workflow.ipynb) ([guía](./notebooks/README.md)) para entrenar LoRA (`1.5b-lora`) o QLoRA 4-bit (`4b-qlora`), exportar a GGUF `Q4_K_M` y correr la evaluación ligera (`hybrid`) persistiendo artefactos en Google Drive o Hugging Face Hub.

## Relacionado

- PoC planificado: [`hardwareguard-ai`](https://github.com/Jrgil20/hardwareguard-ai) — HardwareGuard AI (solo documentación hasta que el núcleo esté encaminado).
