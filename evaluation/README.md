# Evaluación del núcleo

Arnés del set dorado: corre los diez PR de `fixtures/prs/` contra cualquier endpoint compatible con `llama-server`, puntúa el resultado y lo deja como reporte reproducible. El mismo comando sirve para la base y para cualquier candidato LoRA; solo cambian el modelo servido en `--endpoint` y `--label`.

## Archivos

| Ruta | Propósito |
|---|---|
| `run_golden_set.mjs` | CLI: indexa el corpus, revisa cada PR con el orquestador real y escribe `run.json` + `RUN.md`. |
| `compare_runs.mjs` | CLI: tabla base vs candidato sobre las mismas expectativas, con deltas. |
| `runs/` | Salidas locales; está en `.gitignore`. |
| `../packages/evaluation/` | Lógica pura: scoring, particiones hold-out/entrenamiento, mock y reporte. |

## Comandos

```bash
pnpm -r build

# Contrato congelado (4B base o 4B LoRA + router 9B en 8093 + reranker en 8092 + bge-m3 en 8089)
# Importante: --retriever fused es obligatorio para reproducir los números de §12–§13; el default es hybrid.
node evaluation/run_golden_set.mjs \
  --endpoint http://127.0.0.1:8087 --model review \
  --embeddings http://127.0.0.1:8089 \
  --retriever fused \
  --router-endpoint http://127.0.0.1:8093/v1/chat/completions \
  --label 4b-base

# Post-proceso congelado (dedup + τ calibrado solo en train) y auditoría de hold-out
node evaluation/scripts/fp_analysis_train.mjs evaluation/runs/<timestamp>/run.json
node evaluation/scripts/holdout_audit.mjs evaluation/runs/<timestamp>/run.json

# Tabla comparativa cruda (sin post-proceso τ)
node evaluation/compare_runs.mjs \
  --base evaluation/runs/<base>/run.json \
  --candidate evaluation/runs/<lora>/run.json

# Autochequeo sin modelo (21/21, citas 100 %, FP 0)
node evaluation/run_golden_set.mjs --mock perfect --label self-check
```

Opciones útiles: `--retriever fused|hybrid`, `--router-endpoint`, `--holdout-only`, `--pr PR-003`, `--top-k`, `--max-diff-chars`, `--out`, `--timeout-ms`. `--help` lista el resto.

## Política de scoring

Documentada también en `fixtures/prs/README.md`:

1. **Match**: mismo PR y archivo, línea dentro de ±2 de la línea post-imagen esperada; asignación uno a uno, la más cercana primero.
2. **Cita obligatoria**: un match cuenta como citado solo si una evidencia resuelta apunta al documento del corpus cuyo `id` de frontmatter es la regla esperada (`ARCH-001` → `adr/ADR-001.md`). `cited recall` es la métrica principal; `citation rate` mide la fracción de aciertos que citan.
3. **Falsos positivos**: hallazgos sin defecto asignado. Un hallazgo sin `file`/`line` nunca hace match y cuenta como FP.
4. **Particiones**: `all`, `train` (7 PR) y `holdout` (PR-005, PR-007, PR-009). La tabla de hold-out es la que sostiene la afirmación de generalización.
5. **Latencia**: p50/p95 por PR con nearest-rank sobre la duración medida por el arnés.

## Requisitos de la ventana

- `llama-server` con el reviewer en `8087` (`4B base` o candidato LoRA; contrato congelado con `enable_thinking=false` y `maxTokens` 8192).
- `bge-m3` en `8089` para indexar los 17 documentos del corpus.
- Para `--retriever fused` (contrato congelado): reranker en `8092` (`/v1/rerank`) y router 9B en `8093` (`/v1/chat/completions`).
- `security/secret-patterns.json` presente: el arnés redacta secretos antes del prompt, igual que el orquestador.
- El arnés no abre SSH, no mata procesos y no toca los puertos del laboratorio (8080/8084).

## Artefactos

| Archivo | Contenido |
|---|---|
| `run.json` | Documento del run (etiqueta, modelo, endpoint, fecha, score completo) y las salidas crudas por PR. |
| `RUN.md` | Reporte legible: agregados, tabla por PR, defectos no detectados y falsos positivos. |
| `COMPARE.md` | Base vs candidato para `all` y `holdout`, con Δ. |

`compare_runs.mjs` rechaza comparar runs puntuados sobre conjuntos de expectativas distintos.
