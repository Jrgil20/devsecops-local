# Análisis del LoRA 4B frente a las expectativas del final

> **Actualización 2026-12-17:** para la demo el reviewer de `8087` cambió a un LoRA externo (`hermes-qa-security-reviewer-qwen3.5-4b`, D-41, runbook §14). Este documento describe la comparativa Base vs LoRA Qwen3-4B medida el 2026-12-15.

> Documentado el 2026-12-15. Resume qué tan lejos quedó el LoRA Qwen3-4B de las expectativas de la entrega final, por qué ocurrió y qué acciones tienen más sentido antes de presentar. La evidencia numérica cruda está en [10-runbook-ventana-spark.md](./10-runbook-ventana-spark.md) §13 y [decisions.md](./decisions.md) D-40.

## 1. Resumen ejecutivo

- El LoRA 4B **no mejora la base** y **no cumple** el umbral de mejora (D-39): All citas 0.10 vs 0.33 de la base, hold-out citas 0.17 vs 0.50, All recall 0.24 vs 0.67. Sí gana en FP/PR (0.10 vs 1.00), precisión (0.83 vs 0.58) y latencia (7.5 s/PR vs 15.6 s/PR), pero a costa de dejar de encontrar y citar defectos.
- La configuración de despliegue para el demo sigue siendo **Qwen3-4B base (reviewer) + Qwen3.5-9B (router) + retriever `fused` + reranker**, con τ=0.80 calibrado solo en train. Es la que mejor equilibra citas hold-out, formato JSON y latencia.
- Para la final, el **pilar LoRA se presenta como experimento reproducible con resultado negativo documentado**: receta, dataset v3, adaptadores por época, GGUF Q4_K_M, evaluación con el mismo arnés y decisión basada en números. La hoja de ruta ya fija la regla: "El LoRA no es la mejora: es el medio. Si no mueve el número de citas o falsos positivos, no cuenta".
- Las brechas frente a las expectativas ideales del final (RNF/D-20) siguen siendo **recall ≥ 80 %**, **precisión ≥ 70 %** y **+0.20 de citedRecall sobre la base**; el LoRA no las cierra y tampoco la configuración desplegada actual. Lo que sí se cumple: formato JSON 10/10, latencia p95 ≤ 90 s, FP/PR ≤ 1.0 y citedRecall hold-out ≥ 0.50.

## 2. Expectativas del final vs. resultado medido

Umbrales de `00-vision.md`, RNF-002/003/004, D-20 y D-39. Salvo latencia y JSON, las métricas de revisión son tras el post-proceso congelado (dedup por `(file, docId, ±3 líneas)` + τ calibrado solo en los 7 PR de train).

| Expectativa del final | Umbral | 4B base + router 9B (τ=0.80) | 4B LoRA + router 9B (τ=0.00) | Estado |
|---|---|---|---|---|
| Recall de defectos (all) | ≥ 0.80 | 0.67 | 0.24 | **No cumple** (brecha −0.13 en la mejor config) |
| Precisión (all) | ≥ 0.70 | 0.58 | 0.83 | Base no cumple; LoRA sí en precisión pero pierde recall |
| PR con JSON válido | ≥ 9/10 (≥ 90 %) | 10/10 | 10/10 | **Cumple** |
| Latencia p50 / p95 (diff ≤ 300 líneas) | p50 ≤ 60 s, p95 ≤ 90 s | 15.3 s / 19.9 s | 7.97 s / 9.15 s | **Cumple** |
| Primer token | ≤ 5 s | p50 89 ms / p95 1005 ms (1.01 s) en 3 corridas E2E en vivo en Spark | no instrumentado | **Cumple** |
| `citedRecall` hold-out | ≥ 0.50 | 0.50 | 0.17 | Base cumple justo; LoRA no cumple |
| `fpPerPr` (all) | ≤ 1.0 | 1.00 | 0.10 | **Cumple** |
| Mejora sobre la base (`citedRecall`) | +0.20 o más | referencia | −0.33 (hold-out) | **No cumple** |
| Hit Rate@k (hold-out) | ≥ 0.80 | 5/6 = 0.83 en los 3 PR hold-out auditados | ídem (mismo retriever) | Parcial; falta medición consolidada de los 10 PR |
| Seis pilares integrados + UI + suite adversarial | Demo en vivo y evidencia por pilar | UI F-07 en `127.0.0.1:8091`, suite adversarial 45/45, E2E 6 pilares en Spark | — | **Cumple** (ver [12-informe-final-y-guion-demo.md](./12-informe-final-y-guion-demo.md)) |

Lectura para la presentación:

- La línea base **4B base + router 9B** es defendible en formato, latencia, FP/PR y citas hold-out (0.50), pero **no alcanza** el recall 80 % ni la precisión 70 % de la visión. El LoRA **empeora** esas dos métricas de detección, aunque mejore precisión y ruido al ser más conservador.
- El cambio de modelo a 9B tampoco resuelve el umbral: `9B num3` (τ=0.85) da All recall 0.76 y citas 0.43, con All FP/PR 1.00 y hold-out citas 0.33 (< 0.50), JSON 9/10 y p95 217 s (> 90 s por un PR con `parse` lento). No es una mejora válida para la final bajo el contrato actual.
- La comparación Base vs. LoRA exigida por D-21 está hecha con el mismo arnés y contrato; el resultado negativo es evidencia legítima, no un fallo de presentación, siempre que se explique la decisión.

## 3. Por qué quedó así

1. **Sesgo del dataset hacia un solo hallazgo.** En `train-v3.jsonl` (198 filas): 112 filas con 1 hallazgo, 56 con 2, 1 con 3 y 29 negativas. El LoRA reprodujo esa prior: en los 10 PR generó 0–1 hallazgo por PR (6 hallazgos en total, 1 FP), con confianza 0.9 en todos. Acertó 5/21 defectos y citó 2/21. Aprendió formato y prudencia, no a enumerar todos los defectos del diff.
2. **Sobreajuste al hold-out sintético sin transferencia al set dorado.** `eval_loss` bajó de forma consistente (0.7152 → 0.5217 → 0.4800) sobre `holdout-v3.jsonl` (49 filas sintéticas y PRs no-test), pero esa mejora no se tradujo en recall sobre los 10 PR del set dorado. El dataset y el set dorado no comparten la misma distribución de hallazgos; el `eval_loss` no es un sustituto del `citedRecall`.
3. **El post-proceso no puede rescatar hallazgos ausentes.** τ calibrado en train salió 0.0 (los hallazgos salen con 0.9 y el recall es plano entre 0 y 0.9); subir τ solo lleva todo a cero. No se tocó el scorer ni el contrato congelado, como corresponde.
4. **Techo de recuperación en hold-out.** En PR-005 el documento gold `OWASP-LLM-03.md` no entra en los k=5 del retriever `fused`; ningún reviewer podría citar PR-005-D2 con ese contexto. Es una limitación de recuperación (Hit Rate@k), no del LoRA, y afecta a ambas configuraciones. Aun así, el LoRA falla además PR-005-D1, PR-007-D2, PR-009-D1 y PR-009-D2, cuatro de los seis defectos hold-out.
5. **No hay evidencia de fallo de exportación o fusión.** El JSON sale válido 10/10, el merge y la conversión a GGUF terminaron sin errores (2.4 GB, 4.95 BPW) y las pérdidas de entrenamiento son coherentes; el comportamiento observado apunta a lo aprendido por el adaptador, no a un problema de empaquetado.

## 4. Qué se puede hacer para mejorar

Ordenado por costo y riesgo para la entrega final. No se propone barrido de lr ni cambios al scorer; cualquier cambio de contrato (retriever, k, prompt) requiere una nueva versión congelada y reevaluar ambos modelos.

| Prioridad | Acción | Costo | Qué esperar / criterio de éxito |
|---|---|---|---|
| 1 (cierre para la final) | Mantener **4B base + router 9B (τ=0.80)** como reviewer de despliegue y presentar el LoRA como experimento reproducible con resultado negativo | 0 | Se conserva el mejor rendimiento medido: JSON 10/10, p95 19.9 s, hold-out citas 0.50, FP/PR 1.00. El pilar LoRA queda evidenciado por receta, datasets, adaptadores, GGUF y corrida comparativa |
| 2 (barato, < 5 min) | Evaluar los adaptadores ya guardados `epoch_1` y `epoch_2` en el Spark con el mismo arnés (están en `~/models/devsecops-review-4b/`) | ~75 s por corrida + export si mejoran | Descartar que la época 3 (mejor `eval_loss`) haya colapsado el recall frente a épocas más tempranas. Si alguna sube hold-out citas ≥ 0.50, reexportar a GGUF y comparar |
| 3 (mayor impacto para el pilar LoRA) | Rebalancear el dataset v4: reducir el peso de filas con 1 hallazgo y aumentar casos multi-hallazgo (2–3 defectos por PR) alineados con el set dorado; mantener 29 negativas o ajustar su proporción; seguir excluyendo PR-005/007/009 para no filtrar hold-out | 1 ventana (~90 min de entrenamiento + eval) | Subir los hallazgos por PR de 0–1 a 2–3 y alcanzar hold-out citas ≥ 0.50 sin disparar FP/PR > 1.0. Si no, no adoptar |
| 4 (si se necesita más recall del reviewer) | Explorar un objetivo/currículo que penalice terminar temprano (por ejemplo, ejemplos con múltiples hallazgos y verificación de enumeración completa), un solo cambio por experimento | 1 ventana | Medir con el mismo arnés; no hacer sweeps de lr. Documentar como nueva decisión si se adopta |
| 5 (mejora de techo, separada del LoRA) | Nuevo contrato de recuperación para cubrir el hueco de PR-005-D2 (`OWASP-LLM-03` fuera de k=5): ajustar k, query o reranker y medir Hit Rate@k en los 10 PR | Corto en local + Spark | Hit Rate@k ≥ 0.80 en el set completo y sin perder latencia p95 ≤ 90 s. Requiere versión congelada nueva y reevaluar base y LoRA |
| 6 (no recomendado ahora) | Promover el 9B como reviewer | — | No cumple hold-out citas 0.33 (< 0.50) ni latencia p95 ≤ 90 s; FP/PR 1.00 (all) / 0.67 (hold-out). Solo como comparación si se relaja la latencia |

Para la demo final, el mensaje honesto es: **se midió, se comparó y se decidió con números**. El sistema usa la base 4B con router 9B porque maximiza citas verificables y mantiene el formato y la latencia; el LoRA tiene pipeline completo y reproducible, pero el balance del dataset hizo que prefiriera el silencio (alta precisión, bajo recall). La mejora del pilar LoRA pasa por rebalancear datos y volver a medir, no por presentar el adaptador actual como si cumpliera el umbral.

## 5. Evidencia y artefactos

- Entrenamiento: `~/models/devsecops-review-4b/{epoch_1,epoch_2,epoch_3,lora_adapters,merged_model}`, log `~/models/devsecops-review-4b-train.log`.
- Export: `~/models/devsecops-review-4b/devsecops-review-4b-q4_k_m.gguf` (2.4 GB).
- Evaluación LoRA: `evaluation/runs/2026-12-15T14-10-03-066Z` (`run.json`, `RUN.md`), label `4b-lora`, τ=0.0.
- Línea base 4B base + router 9B: `evaluation/runs/2026-12-10T16-56-26-262Z`.
- Referencia 9B `num3`: `evaluation/runs/2026-12-10T16-49-24-227Z`.
- Scripts de análisis usados sin cambios: `evaluation/scripts/fp_analysis_train.mjs`, `evaluation/scripts/holdout_audit.mjs`.
- Registro: runbook §13, `decisions.md` D-40, commits `1d6d9bb` y `d90e57e` en `feat/spark-readiness`.

### Reproducción del contrato congelado en el Spark

Con el reviewer en `8087` (`4B base`, `4B LoRA` o un checkpoint `epoch_1`/`epoch_2` exportado desde `~/models/devsecops-review-4b/`), `bge-m3` en `8089`, reranker en `8092` y router 9B en `8093`:

```bash
cd ~/devsecops-local
source scripts/env.sh

# 1. Corrida bajo el contrato congelado (nota: omitir --retriever usa hybrid por defecto)
node evaluation/run_golden_set.mjs \
  --endpoint http://127.0.0.1:8087 --model review \
  --embeddings http://127.0.0.1:8089 \
  --retriever fused \
  --router-endpoint http://127.0.0.1:8093/v1/chat/completions \
  --label <4b-base|4b-lora|4b-lora-e1|4b-lora-e2>

# 2. Post-proceso congelado (dedup + calibración de τ solo en train) y auditoría hold-out
node evaluation/scripts/fp_analysis_train.mjs evaluation/runs/<timestamp>/run.json
node evaluation/scripts/holdout_audit.mjs evaluation/runs/<timestamp>/run.json

# 3. Comparación cruda directa contra la línea base 4B + router 9B
node evaluation/compare_runs.mjs \
  --base evaluation/runs/2026-12-10T16-56-26-262Z/run.json \
  --candidate evaluation/runs/<timestamp>/run.json
```
