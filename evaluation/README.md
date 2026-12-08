# Evaluación del núcleo

Arnés del set dorado: corre los diez PR de `fixtures/prs/` contra cualquier endpoint compatible con `llama-server`, puntúa el resultado y lo deja como reporte reproducible. El mismo comando sirve para el 7B base y para el 1.5B + LoRA; solo cambian `--endpoint`, `--model` y `--label`.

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

# 7B base
node evaluation/run_golden_set.mjs \
  --endpoint http://127.0.0.1:8087 --model review --label qwen-7b-base

# 1.5B + LoRA, mismo comando
node evaluation/run_golden_set.mjs \
  --endpoint http://127.0.0.1:8087 --model review --label qwen-1.5b-lora

# Tabla comparativa
node evaluation/compare_runs.mjs \
  --base evaluation/runs/<base>/run.json \
  --candidate evaluation/runs/<lora>/run.json

# Autochequeo sin modelo (21/21, citas 100 %, FP 0)
node evaluation/run_golden_set.mjs --mock perfect --label self-check
```

Opciones útiles: `--holdout-only`, `--pr PR-003`, `--top-k`, `--max-diff-chars`, `--out`, `--timeout-ms`. `--help` lista el resto.

## Política de scoring

Documentada también en `fixtures/prs/README.md`:

1. **Match**: mismo PR y archivo, línea dentro de ±2 de la línea post-imagen esperada; asignación uno a uno, la más cercana primero.
2. **Cita obligatoria**: un match cuenta como citado solo si una evidencia resuelta apunta al documento del corpus cuyo `id` de frontmatter es la regla esperada (`ARCH-001` → `adr/ADR-001.md`). `cited recall` es la métrica principal; `citation rate` mide la fracción de aciertos que citan.
3. **Falsos positivos**: hallazgos sin defecto asignado. Un hallazgo sin `file`/`line` nunca hace match y cuenta como FP.
4. **Particiones**: `all`, `train` (7 PR) y `holdout` (PR-005, PR-007, PR-009). La tabla de hold-out es la que sostiene la afirmación de generalización.
5. **Latencia**: p50/p95 por PR con nearest-rank sobre la duración medida por el arnés.

## Requisitos de la ventana

- `llama-server` con el modelo en 8087 (`-np 1 -c 16384`, ver el runbook).
- bge-m3 en 8089 para indexar los 17 documentos del corpus.
- `security/secret-patterns.json` presente: el arnés redacta secretos antes del prompt, igual que el orquestador.
- El arnés no abre SSH, no mata procesos y no toca los puertos del laboratorio (8080/8084).

## Artefactos

| Archivo | Contenido |
|---|---|
| `run.json` | Documento del run (etiqueta, modelo, endpoint, fecha, score completo) y las salidas crudas por PR. |
| `RUN.md` | Reporte legible: agregados, tabla por PR, defectos no detectados y falsos positivos. |
| `COMPARE.md` | Base vs candidato para `all` y `holdout`, con Δ. |

`compare_runs.mjs` rechaza comparar runs puntuados sobre conjuntos de expectativas distintos.
