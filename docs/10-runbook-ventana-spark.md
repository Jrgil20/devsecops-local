# Runbook — ventana del jueves (set dorado + LoRA)

> Preparado el 2026-12-08 para una ventana de ~60–75 minutos en el DGX Spark. Objetivo: medir la línea base y el LoRA sobre el mismo set dorado, con citas verificables, y decidir con números. Todo el trabajo local ya está hecho: set dorado, arnés, dataset y este guion.

## 1. Reglas de la ventana

- Los scripts del repo **no abren SSH**; los comandos se ejecutan en la shell que ya está conectada al Spark.
- No matar procesos ajenos. Los puertos **8080 y 8084 son del laboratorio** y no se tocan.
- No descargar modelos: todo lo necesario ya está en el Spark.
- Si un comando falla, registrar el mensaje exacto y saltar a la tabla de fallos; no editar scripts para que un chequeo pase.
- El reporte se escribe en `evaluation/runs/` (ignorado por git). Copiarlo al repo solo si se decide publicarlo.

## 2. Material listo

| Pieza | Ruta | Estado |
|---|---|---|
| Set dorado v2 (10 PR, 21 defectos, 3 hold-out) | `fixtures/prs/` | Validado y con tests |
| Arnés y scoring | `evaluation/`, `packages/evaluation/` | 26 tests TS + autochequeo sin modelo |
| Generador del dataset | `training/generate_dataset.py` | 150–300 filas, dry-run sin descartes, entropía ≤ 10 % |
| Prompt compartido | `training/prompts/review-system-prompt.txt` | Guardado por test contra el orquestador |
| Receta LoRA | `training/recipes/qwen2.5-coder-1.5b-review.yaml` | r=16, α=32, 3 épocas, 15 min |

Antes de tocar el Spark, en local:

```bash
cd proyecto
pnpm install --frozen-lockfile
pnpm -r build
pnpm test
python3 -m unittest discover -s training/tests
python3 -m unittest discover -s fixtures/prs/tests
python3 fixtures/prs/validate_expected.py
python3 training/generate_dataset.py --dry-run
node evaluation/run_golden_set.mjs --mock perfect --label self-check
```

El autochequeo debe imprimir `recall=1.00 citedRecall=1.00 precision=1.00 fpPerPr=0.00`. Si no, el checkout o el scoring están mal: no se abre la ventana.

## 3. Preflight en el Spark

```bash
cd ~/devsecops-local
git fetch origin
git switch feat/spark-readiness        # requiere que la rama esté publicada
source scripts/env.sh
node -v && pnpm -v && python3 -V
pnpm install --frozen-lockfile && pnpm -r build && pnpm test
python3 -m unittest discover -s training/tests
node evaluation/run_golden_set.mjs --mock perfect --label spark-self-check
```

Recursos:

```bash
ss -ltn | grep -E ':(8080|8084|8087|8089)\b' || true
nvidia-smi --query-gpu=memory.used,memory.free --format=csv
df -h ~
ls ~/llama.cpp/build/bin/llama-server
ls ~/devsecops-local/models/*.gguf 2>/dev/null
ls ~/models 2>/dev/null
```

| Puerto | Uso | Regla |
|---|---|---|
| 8080 | Modelo maestro del laboratorio | Intocable |
| 8084 | Servicio del laboratorio | Intocable |
| 8087 | LLM de revisión (7B base o 1.5B + LoRA) | Libre antes de arrancar |
| 8089 | bge-m3 (embeddings) | Libre antes de arrancar |

Si 8087 u 8089 están ocupados por otro modelo, **detener y reportar**; no matar el proceso.

## 4. Servir los modelos

Terminal A — embeddings:

```bash
~/llama.cpp/build/bin/llama-server \
  -m ~/models/bge-m3/bge-m3-F16.gguf \
  --host 127.0.0.1 --port 8089 \
  --embeddings -c 8192 -b 8192 -ub 8192
```

Terminal B — LLM de revisión (7B base; cambiar el `-m` cuando toque el LoRA):

```bash
~/llama.cpp/build/bin/llama-server \
  -m ~/models/qwen2.5-coder-7b/Qwen2.5-Coder-7B-Instruct-Q4_K_M.gguf \
  --host 127.0.0.1 --port 8087 \
  -c 16384 -np 1 -ngl 99
```

`-c 16384 -np 1` evita que el contexto se reparta entre slots: cada revisión necesita el diff completo más los fragmentos del corpus.

## 5. Ventana A — línea base (7B, ~10–15 min)

```bash
cd ~/devsecops-local
node evaluation/run_golden_set.mjs \
  --endpoint http://127.0.0.1:8087 --model review \
  --label qwen-7b-base
```

Guardar la carpeta que imprime (`evaluation/runs/<timestamp>/`). Revisar en `RUN.md`:

- `error` distinto de `-` en la tabla por PR → el modelo no devolvió JSON válido; es un resultado, no un bug del arnés.
- `unresolved rules` distinto de `none` → el checkout no tiene el corpus completo.
- Leer 3–5 hallazgos crudos en `run.json` para confirmar que son hallazgos reales y no eco del diff.

Opcional (recomendado, +5 min): repetir con el 1.5B base para aislar cuánto aporta el LoRA.

```bash
# detener el 7B y servir el 1.5B base
~/llama.cpp/build/bin/llama-server \
  -m ~/devsecops-local/models/<1.5b>.gguf \
  --host 127.0.0.1 --port 8087 -c 16384 -np 1 -ngl 99
node evaluation/run_golden_set.mjs --label qwen-1.5b-base
```

## 6. Ventana B — dataset y ráfaga LoRA (~20–25 min)

```bash
cd ~/devsecops-local
python3 training/generate_dataset.py --count 240 --seed 42 \
  --out /tmp/devsecops/reviews.jsonl
python3 training/validate_dataset.py /tmp/devsecops/reviews.jsonl
python3 training/split_dataset.py \
  --input /tmp/devsecops/reviews.jsonl \
  --train-out /tmp/devsecops/train.jsonl \
  --holdout-out /tmp/devsecops/holdout.jsonl
```

El generador reutiliza el trainer de Edge Clean Copilot (misma receta YAML). El checkout de ECC en el Spark es `~/proyecto`; ajustar `$ECC` si está en otra ruta.

```bash
ECC=~/proyecto
python3 "$ECC/training/train_lora.py" \
  --recipe training/recipes/qwen2.5-coder-1.5b-review.yaml \
  --dataset /tmp/devsecops/train.jsonl \
  --output-dir /tmp/devsecops/lora \
  --max-time-minutes 15 --merge
ls /tmp/devsecops/lora            # debe existir merged_model/
```

```bash
"$ECC/training/convert_to_gguf.sh" \
  -i /tmp/devsecops/lora/merged_model \
  -o /tmp/devsecops/gguf \
  -m devsecops-review --clean-f16
ls /tmp/devsecops/gguf            # debe existir *Q4_K_M.gguf
```

Registrar del entrenamiento: minutos reales, pasos, loss final y tamaño del GGUF.

## 7. Ventana C — evaluar el LoRA (~10 min)

```bash
# detener el 7B y servir el LoRA
~/llama.cpp/build/bin/llama-server \
  -m /tmp/devsecops/gguf/devsecops-review-Q4_K_M.gguf \
  --host 127.0.0.1 --port 8087 \
  -c 16384 -np 1 -ngl 99

cd ~/devsecops-local
node evaluation/run_golden_set.mjs \
  --endpoint http://127.0.0.1:8087 --model review \
  --label qwen-1.5b-lora

node evaluation/compare_runs.mjs \
  --base evaluation/runs/<base>/run.json \
  --candidate evaluation/runs/<lora>/run.json
```

La comparación escribe `COMPARE.md` junto al run del LoRA y muestra `all` y `holdout` con deltas.

## 8. Umbral de mejora (confirmado 2026-12-08)

Confirmado por el usuario. No se cambia durante la ventana; si la ráfaga no lo alcanza, la decisión del 9B se toma con los números del reporte.

| Criterio | Umbral | Por qué |
|---|---|---|
| PR con JSON válido | ≥ 9 de 10 | El formato es lo que el LoRA debe garantizar; dos fallos de parseo invalidan la corrida. |
| `citedRecall` en hold-out | ≥ 0.50 (3 de 6 defectos) | Encontrar y citar la mitad de los defectos no vistos ya es un revisor usable. |
| `fpPerPr` en `all` | ≤ 1.0 | Un falso positivo por PR es tolerable en revisión asistida; dos ya es ruido. |
| Mejora sobre la base | `citedRecall` +0.20 o más | Sin delta medido no se afirma mejora; como mínimo, cita lo que antes no citaba. |

Regla de decisión:

1. Menos de 9 PR con JSON válido → problema de formato. Revisar el dataset y la receta; no habilitar el 9B todavía.
2. JSON válido pero `citedRecall` < 0.50 o `fpPerPr` > 1.0 → se abre la condición del 9B de la hoja de ruta.
3. Umbral cumplido → la mejora se documenta con la tabla base vs LoRA y se continúa con UI y demo.

Los números no se escriben en el README ni en el informe hasta que el run sea válido y el reporte esté copiado al repo.

## 9. Fallos conocidos

| Síntoma | Causa probable | Acción |
|---|---|---|
| `embedding failed: http` | bge-m3 no está en 8089 o falta `--embeddings` | Revisar la terminal A; no continuar sin índice. |
| `error: parse` en varios PR | El modelo no respeta el JSON | Registrar; es resultado de calidad, no se parchea el arnés. |
| `expected set version must be 2` | Checkout viejo | `git switch feat/spark-readiness` y `pnpm -r build`. |
| `port already in use` | Otro proceso en 8087/8089 | Detener y reportar; no matar procesos ajenos. |
| `merge_model` no aparece | El trainer cambió de ruta de salida | `ls /tmp/devsecops/lora`; ajustar `convert_to_gguf.sh -i`. |
| `pnpm install --frozen-lockfile` falla | Lock desactualizado | No improvisar: reportar el diff del lock. |

## 10. Cierre de la ventana

- [ ] Copiar `evaluation/runs/<base>/RUN.md` y `<lora>/RUN.md` + `COMPARE.md` al repo si se decide conservarlos.
- [ ] Registrar en `docs/decisions.md` el umbral confirmado y el resultado (D-36/D-37).
- [ ] Actualizar `docs/08-estado-implementacion.md` con los números medidos y los tests nuevos.
- [ ] Si el resultado es válido, actualizar la tabla de la hoja de ruta §3 con el reporte base vs LoRA.
- [ ] Dejar 8087 y 8089 libres al terminar.

## 11. Tiempos medidos (2026-12-10)

| Fase | Tiempo medido |
|---|---|
| Preflight en el Spark (install + build + 297 tests TS + 36 tests Python + autochequeo) | ~2 min |
| Servir bge-m3 (8089) y el 7B (8087) hasta health 200 | ~20 s |
| Set dorado con 7B base, 10 PR | 87 s total (p50 3.5 s, p95 43.3 s) |
| Set dorado con 1.5B base | 38 s total (p50 1.8 s) |
| Set dorado con LoRA v1 | 20 s total (p50 1.8 s) |
| Set dorado con LoRA v1 + JSON schema | 36 s total (p50 2.5 s) |
| Generar + validar + dividir el dataset (247 filas) | ~3 s |
| Entrenamiento LoRA (198 filas, 3 épocas, 150 pasos) | 215 s + 23 s de merge |
| Conversión a GGUF Q4_K_M | ~25 s (quantize 4.3 s) |
| Comparación base vs LoRA | <1 s |

Una iteración completa (dataset, entrenamiento, conversión y evaluación) cuesta ~5.5 min de cómputo; el preflight ~2 min; la línea base del 7B (~87 s) es la corrida mas lenta por un PR atípico (p95 43 s); el entrenamiento (~4 min) domina el resto.

## 12. Cierre 2026-12-10 — contrato congelado y 4B base

Retriever congelado: RRF(riesgos en prosa + router por manifiesto), 5 documentos completos `[DOC-n]`, diff numerado `L<n>`, `enable_thinking: false`, `evidenceRefs` obligatorio y máximo 8 findings por PR.

| Config | All recall | All citas | All FP/PR | Hold recall | Hold citas | Hold FP/PR | JSON | s/PR |
|---|---|---|---|---|---|---|---|---|
| 9B `num3` (τ=0.85) | 0.76 | 0.43 | 1.00 | 0.67 | 0.33 | 0.67 | 9/10 | 35.5 |
| 4B base, router 9B (τ=0.80) | 0.67 | 0.33 | 1.00 | 0.67 | 0.50 | 1.00 | 10/10 | 15.6 |
| 4B standalone, router 4B (τ=0.85) | 0.48 | 0.14 | 0.50 | 0.50 | 0.17 | 0.00 | 10/10 | 9.6 |

- τ calibrado **solo en los 7 PR de train**: 0.80 (4B) y 0.85 (9B).
- El **4B base cumple el gate** sin LoRA (hold citas 0.50, FP/PR 1.00, JSON 10/10).
- El **4B standalone** (mismo 4B para routing y revisión) es más rápido (9.6 s/PR) pero cae a citas 0.17: el router necesita el 9B. Configuración de despliegue: 9B router + 4B reviewer.
- Auditoría: el cap de findings (`383b46f`) no recortó la corrida del 4B (máximo 4 por PR); el 9B citado es `num3` (diff numerado + thinking off); su router seguía siendo el 9B en `8093`.
- Receta `training/recipes/qwen3-4b-review.yaml` lista (max_seq_len 8192, masking de assistant). Dataset v3 en `training/datasets/`: 198 filas, p50 4729 / max 5778 tokens, 29 negativas, posiciones del gold `[32,33,38,33,33]`.
- Pendiente: LoRA 4B (no cupo en la ventana) y `gradient_checkpointing` no está configurado en el trainer.
- Resuelto el 2026-12-15: `gradient_checkpointing` y el LoRA 4B quedaron entrenados y evaluados en §13; el resultado no mejora la base y no se adopta.

## 13. Cierre 2026-12-15 — LoRA 4B (no cumple)

Entrenamiento LoRA Qwen3-4B (198 filas de `train-v3.jsonl`, 3 épocas, 75 pasos de optimizador, LoRA r=16/α=32, lr 1e-4 cosine, masking de assistant, gradient checkpointing `use_reentrant=False`, `max_time_minutes=110`):

| Elemento | Resultado |
|---|---|
| `eval_loss` sobre `holdout-v3` | época 1: 0.7152 · época 2: 0.5217 · **época 3: 0.4800** (mejor) |
| VRAM pico | 22.2 GB |
| Tiempo de entrenamiento | ~75 min (75 pasos × ~58 s) + eval por época; merge incluido |
| Export | `merged_model` → f16 → **`devsecops-review-4b-q4_k_m.gguf`** (2.4 GB, 4.95 BPW) |
| Run de evaluación | `evaluation/runs/2026-12-15T14-10-03-066Z` (label `4b-lora`, mismo arnés y contrato) |
| τ calibrado en train (7 PR) | 0.0 (sin efecto: los hallazgos salen con confianza 0.9) |

Mismo arnés y contrato que §12:

| Config | All rec | All citas | All FP/PR | Hold rec | Hold citas | Hold FP/PR | JSON | s/PR |
|---|---|---|---|---|---|---|---|---|
| 4B base + router 9B (τ=0.80) | 0.67 | 0.33 | 1.00 | 0.67 | 0.50 | 1.00 | 10/10 | 15.6 |
| **4B LoRA + router 9B (τ=0.00)** | **0.24** | **0.10** | **0.10** | **0.17** | **0.17** | **0.33** | **10/10** | **7.5** |

- El LoRA **no cumple** el criterio de esta sesión: All citas 0.10 (< 0.33) y hold citas 0.17 (< 0.50), aunque baja FP/PR (0.10) y latencia (p50 7.97 s, p95 9.15 s, total 74.9 s).
- Diagnóstico: el LoRA aprendió el esquema JSON y se volvió conservador (6 hallazgos en 10 PR, 0–1 por PR frente a la distribución del dataset con 112/198 filas de un solo hallazgo); acierta 5/21 defectos y cita 2/21. En hold-out solo acierta y cita PR-007-D1 (OWASP-LLM-03); PR-005-D1 y PR-009-D1/D2 se pierden. PR-005-D2 sigue sin documento gold en contexto (OWASP-LLM-03 no entra en k=5 para PR-005).
- Decisión: **no se adopta el LoRA**; el reviewer de despliegue sigue siendo **4B base + router 9B** (`τ=0.80`). Se documenta en `docs/decisions.md` (D-40). No se hace barrido de lr ni se toca el scorer; un reintento de LoRA requeriría revisar el balance del dataset (sesgo a un solo hallazgo), no más épocas a ciegas.
- Análisis completo frente a las expectativas del final, causas y plan de mejora: [11-analisis-lora-final.md](./11-analisis-lora-final.md).

## 14. Revisor para la demo — LoRA externo Qwen3.5-4B (2026-12-17)

Para la presentación el reviewer de `8087` pasa a un fine-tune LoRA público de Qwen3.5-4B entrenado para revisión QA/seguridad de diffs, liviano para probar en la laptop sin Spark.

| Elemento | Valor |
|---|---|
| Repo HF | `iknowkungfubar/hermes-qa-security-reviewer-Qwen3.5-4B-GGUF` (Apache-2.0) |
| Base y LoRA | `Qwen/Qwen3.5-4B`; LoRA SFT BF16 `r=16, α=32` + Dr. GRPO RLVR con LoRA `r=8, α=16` |
| Archivo | `~/models/hermes-qa-security-reviewer-qwen3.5-4b/hermes-qa-security-reviewer-qwen3.5-4b-Q5_K_M.gguf` (3.161.425.696 bytes, SHA-256 `feb3e111279d1230f3a69cadbdfadc68c267255c1243bfa60c9b3980ba63436d`) |
| Arranque | `scripts/start.sh --spark` y `scripts/launch-demo.sh` apuntan a esa ruta; el `llama-server` del reviewer usa `--jinja --chat-template-kwargs '{"enable_thinking":false}'` |
| Descarga en Spark | `python3 scripts/download_models.py reviewer` o copiar el GGUF por rsync a la misma ruta |

Prueba local en laptop (i5-10310U, CPU, `bge-m3` en `8089`):

- `node scripts/review-smoke.mjs` (PR-001): JSON válido, 1 finding blocker citado, cadena de auditoría válida.
- `node evaluation/run_golden_set.mjs --retriever hybrid --holdout-only --label hermes-4b-local-hybrid` (`evaluation/runs/2026-12-17T18-14-37-974Z`): JSON 3/3, hold-out recall 0.67 (4/6), precisión 0.67, FP/PR 0.67, p50 133 s/PR en CPU. `citedRecall 0.00` porque el retriever `hybrid` local no trae los documentos de regla que sí trae el `fused` congelado (los 2 defectos no detectados son `STYLE-001`).
- Pendiente en Spark: repetir el arnés con `--retriever fused` (reranker + router 9B) y actualizar D-41 y el informe final con el resultado medido. Las métricas de §12–§13 y D-40 corresponden al reviewer anterior (Qwen3-4B base/LoRA + router 9B).
