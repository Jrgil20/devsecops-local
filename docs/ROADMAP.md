# Roadmap de Cierre — `devsecops-local`

Plan de trabajo para llevar el repositorio a estado de portafolio cerrado. Complementa [`docs/08-estado-implementacion.md`](08-estado-implementacion.md) y [`docs/09-roadmap-nucleo-poc-spark.md`](09-roadmap-nucleo-poc-spark.md).

## Fase 1 — Revisión del PR #1 (LoRA Qwen3.5-4B)
- [ ] Revisar diff y pruebas de [PR #1](https://github.com/Jrgil20/devsecops-local/pull/1) (`feat(reviewer): switch demo reviewer to LoRA fine-tuned Qwen3.5-4B`).
- [ ] Confirmar que el modo `--mock` y la suite adversarial (`security/`) siguen pasando al 100 %.
- [ ] Mergear o solicitar ajustes en PR #1.

## Fase 2 — Licencia y CI en GitHub Actions (sin GPU)
- [ ] Añadir archivo `LICENSE` en la raíz (referenciado en Issue #2).
- [ ] Crear `.github/workflows/ci.yml` que ejecute en pushes y PRs a `main`:
  - `pnpm install --frozen-lockfile`
  - `pnpm typecheck` y `pnpm -r build`
  - `pnpm test` (suite Vitest en modo mock)
  - `pytest` sobre `training/`, `fixtures/` y `corpus/` + validadores (`validate_expected.py`, `validate_corpus.py`).
- [ ] Verificar badge de CI en verde en `README.md` y cerrar Issue #2.

## Fase 3 — Validación opcional en GPU (DGX Spark)
- [ ] Re-ejecutar `scripts/spark-e2e-verify.mjs` tras integrar el PR #1 y actualizar métricas en `MODEL_CARD.md` si cambian.
