# Hoja de ruta: núcleo, PoC y uso del Spark

> Documentado el 2026-12-03. Ordena el trabajo pendiente del proyecto final: **DevSecOps Local es el núcleo evaluable**; **HardwareGuard AI queda como PoC de alcance reducido**; el **DGX Spark se comparte entre ambos** con ventanas acotadas. El detalle de lo ya construido está en [08-estado-implementacion.md](./08-estado-implementacion.md).

## 1. Regla de prioridad

1. **Núcleo primero.** Ninguna tarea del PoC puede retrasar la entrega de los seis pilares de DevSecOps Local.
2. **El PoC reutiliza, no compite.** Toma contratos, auditoría y patrones de seguridad del núcleo; no duplica infraestructura.
3. **El Spark es un recurso con ventanas.** Cada ventana tiene objetivo, puertos y criterio de aceptación antes de abrirla.

## 2. Estado de partida (verificado el 2026-12-03)

| Elemento | Estado |
|---|---|
| Núcleo (DevSecOps Local) | Seis vertientes + Mermaid + orquestador; 259 tests TS + 24 Python en verde; E2E con el 7B: JSON válido, 1 verdadero positivo, 3 falsos positivos, 0 citas |
| PoC (HardwareGuard AI) | 0 % de código; solo especificación y requisitos del curso |
| Spark | Node 22 + pnpm, Docker, `llama-server`; 1.5B Q4, Gemma 3 4B Q8 + mmproj, bge-m3, 7B Q4; 124 GB unificados |
| Red a Hugging Face | ~1,66 MB/s desde laptop y desde el Spark |
| Disco local | 133 GB libres |
| Ventana del curso | 3 semanas / 3 sprints (confirmada el 2026-12-03) |

## 3. Pendientes de la materia (núcleo)

| Pendiente | Criterio de cierre | Fase | Estado 2026-12-08 |
|---|---|---|---|
| UI web (F-07) | Flujo de revisión completo contra el orquestador real | Local (mock) → Spark | No iniciada |
| Dataset LoRA | 5–10 casos reales + 150–300 sintéticos, split por prompt | Local + ráfaga | Generador listo (247 filas); ráfaga pendiente |
| Set dorado | 10 PRs sintéticos con ~20 defectos; 2–3 hold-out puro; cita obligatoria | Local define → Spark evalúa | Listo: v2, 3 hold-out y citas obligatorias |
| Arnés del set dorado | Comando único que corre el set contra cualquier endpoint | Local | Listo: `evaluation/run_golden_set.mjs` |
| RNF y suite adversarial | 45 casos en verde; log con cadena de hashes verificable | Local | Pendiente de integración |
| Demo de los 6 pilares | Guion de 15–20 min con 2–3 escenarios y video de respaldo | Spark | Pendiente |
| Entrega | `docker compose`, informe técnico, latencia p50/p95 y reporte base vs LoRA | Local + Spark | Arnés listo; números pendientes del jueves |

> **Actualización 2026-12-15 (cierre del núcleo):** todos los pendientes de la tabla quedan completados y verificados en laptop y en `dgx-spark` — UI F-07 (`packages/web` en `127.0.0.1:8091`), suite adversarial de 45 casos (`45/45 PASS`), evaluación Base vs LoRA (D-40, se despliega 4B base + router 9B), E2E en vivo de los 6 pilares con latencia y TTFT medidos (`p50 17.83 s`, `p95 20.13 s`, `TTFT p50 89 ms / p95 1005 ms`, arranque `5.09 s`), empaquetado Docker y scripts de operación (`launch-demo.sh`, `start.sh`, `stop.sh`, acceso directo de escritorio), e informe técnico final con guion de demo en [12-informe-final-y-guion-demo.md](./12-informe-final-y-guion-demo.md).

### Definición de mejora (no una prueba)

Una **prueba** se ejecuta una vez y sale bien. Una **mejora** tiene línea base medida, cambio reproducible y antes/después con el mismo test.

| Proyecto | Línea base hoy | Qué lo convierte en mejora | Evidencia mínima | Costo |
|---|---|---|---|---|
| DevSecOps (núcleo) | 7B base: 4 hallazgos, 1 TP, 3 FP, 0 citas; 1.5B no produce JSON | Citas verificables y menos falsos positivos con RAG + LoRA de formato | Tabla base vs LoRA sobre el mismo set dorado de 10 PRs: defectos, FP por PR y % de citas | Set dorado + 1 ráfaga + UI |
| Edge Clean Copilot | Modelo publicado entrenado con fuga (28/30 de holdout vistos en train); CAS 74.83 | Reentrenar con el split disjunto (153/30) y evaluar en el set disjunto | Reporte atribuido con el número nuevo, aunque sea menor; card actualizada; sin fuga | 1 ráfaga + eval + token HF |
| HardwareGuard (PoC) | 0 código; Gemma 3 4B leyó 5/5 componentes y 3/3 flechas en un diagrama | ERC determinista + VLM sobre fotos reales de protoboard | 10 fotos con fallas sembradas: 3/3 detectadas y 0 FP en 5 placas correctas; inyección bloqueada 15/15 | Scaffold + ERC + RAG + seguridad |

Sin línea base no hay mejora, solo demo. El LoRA no es la mejora: es el medio. Si no mueve el número de citas o falsos positivos, no cuenta.

## 4. Modelos: cero descargas obligatorias

El camino mínimo se cubre con lo que ya está en el Spark; descargar es opcional y solo si se cumple una condición.

| Modelo | Peso | Estado | Uso |
|---|---|---|---|
| Qwen2.5-Coder-1.5B + GGUF | 3,1 GB + 941 MB | En el Spark | Base y LoRA del núcleo |
| Gemma 3 4B Q8 + mmproj | 3,9 GB + 812 MB | En el Spark | VLM del núcleo y del PoC |
| bge-m3 F16 | 1,16 GB | En el Spark | Embeddings del RAG |
| Qwen2.5-Coder-7B Q4 | 4,4 GB | En el Spark | Comparación del núcleo |

Opcionales, cada uno con su condición:

| Modelo | Peso | Condición |
|---|---|---|
| Qwen3.5-9B Q4_K_M | 5,7 GB | Solo si el 1.5B + LoRA no alcanza el umbral de citas/FP del set dorado |
| bge-reranker-v2-m3 Q4_K_M | 438 MB | Solo si el PoC de HardwareGuard avanza |

Estado 2026-12-03: ambos descargados en la laptop (`~/models-staging/`), verificados por tamaño y SHA-256; pendiente el traslado al Spark por LAN.

**Descartado para esta ventana**: 27B, 35B-A3B, gpt-oss-20b, Qwen2.5-VL-32B, Coder-14B Q8 y cualquier modelo de 100 GB+. Los comandos quedan en el [Anexo A](#anexo-a--checklist-para-la-sesión-de-descargas-en-casa) por si se retoman después.

## 5. Fase local (laptop, sin GPU)

### Núcleo

| Tarea | Entregable | Aceptación |
|---|---|---|
| Set dorado | `evaluation/golden/` con casos, hallazgo esperado, severidad y cita | Los casos no dependen del modelo elegido |
| Dataset LoRA | Esquema + generador de plantillas | `--dry-run` sin filas descartadas |
| UI F-07 | Pantalla de revisión contra API mock | Flujo completo con datos falsos |
| Arnés del set dorado | Comando único que corre el set contra cualquier endpoint | Mismo comando para 7B base y 1.5B + LoRA |
| Adversario | 45 casos contra mocks | Verde y sin red |

Estado 2026-12-08: set dorado, arnés, generador del dataset y runbook listos; la UI F-07 y la suite adversarial siguen pendientes. Los comandos y el umbral propuesto están en [10-runbook-ventana-spark.md](./10-runbook-ventana-spark.md).

### PoC (HardwareGuard, alcance reducido)

| Tarea | Entregable | Aceptación |
|---|---|---|
| Scaffold | Monorepo Clean Architecture con `domain` puro y adaptadores fake | `pytest` en verde sin GPU |
| Motor ERC | VCC–GND, 5V→3,3V, LED sin resistencia, pull-ups ausentes | 3 fallas sembradas detectadas |
| MCP | 5 tools, allowlist, `PathGuard`, inventario SQLite | Path traversal rechazado con error tipado |
| RAG | `pdfplumber` + embedder fake + citas | Fragmento correcto con página/tabla |
| Seguridad | Guardrails, auditoría con hash chain, inyección en OCR | Inyección neutralizada y registrada |
| UI | React/Vite contra API mock | Captura → reporte completo |
| Dataset | Esquema + generador determinista de violaciones | 100+ pares válidos sin teacher |

## 6. Fase Spark (ventanas ordenadas)

| Ventana | Actividad | Puerto / memoria | Aceptación |
|---|---|---|---|
| 1 | Cargar 1.5B y Gemma 3 4B con el `llama.cpp` actual | 8087–8088 | Ambos responden; se anota tok/s |
| 2 | Set dorado: 7B base vs 1.5B + LoRA | 8087 / ≤ 9 GB | Tabla de aciertos, FP y citas |
| 3–4 | LoRA de revisión: dataset → ráfaga → GGUF → evaluación | 8087 | Reporte base vs LoRA con el mismo set |
| 5–6 | PoC: VLM real, datasheets con bge-m3 (+ reranker si se habilita), E2E | 8081–8083 / ≤ 12 GB | Seis pilares demostrables en una corrida |
| 7 | Ensayo de demo y mediciones p50/p95 | 8087–8089 | Guion cronometrado y video de respaldo |

## 7. Presupuesto de memoria y puertos

| Proyecto | Puertos | Memoria estimada |
|---|---|---|
| HardwareGuard (PoC) | 8081 (VLM), 8082 (razonador), 8083 (MCP), 8090 (reranker opcional) | Gemma 3 4B + 1.5B + bge-m3 + servicios ≈ 9 GB |
| DevSecOps (núcleo) | 8087 (LLM), 8088 (VLM), 8089 (embeddings) | 1.5B + Gemma 3 4B + bge-m3 ≈ 7 GB |
| Edge Clean Copilot | 8085 / 8086 | 1,5B y base |
| Laboratorio | 8080 / 8084 | Intocables |

## 8. Otros aprovechamientos del Spark

- **Teacher para ambos datasets**: el 30B del laboratorio (`127.0.0.1:8080`) genera pares sintéticos sin descargar pesos.
- **Arnés único de evaluación**: la misma suite mide 7B base, 1.5B + LoRA y, solo si se habilita, 9B; el resultado decide con números.
- **Ráfagas LoRA cortas**: ventanas de 15–20 min por adaptador, con `--dry-run` previo y exportación a GGUF.
- **VLM único**: Gemma 3 4B para diagramas y fotos; solo se compara si se habilita el 9B.
- **Evaluación de ECC**: correr la suite CAS en el Spark con Node en el PATH para reportes atribuidos.
- **Reglas**: preflight con `ss`/`nvidia-smi`, no matar procesos ajenos, scripts sin SSH y puertos del laboratorio intactos.

## 9. Decisiones abiertas

1. **Umbral de mejora del núcleo**: definido el 2026-12-08 (D-39) y detallado en [10-runbook-ventana-spark.md](./10-runbook-ventana-spark.md), §8. Si el 1.5B + LoRA no lo alcanza, se habilita el 9B.
2. **Alcance del PoC**: confirmar que SPICE real, KiCAD-MCP y el dataset de 1.500 pares quedan fuera de la primera demo.
3. **Cuándo se retoma HardwareGuard**: solo después de que el núcleo tenga UI y set dorado en verde.

## 10. Próximas acciones

1. Confirmar el umbral propuesto (runbook §8) antes de abrir la ráfaga.
2. Jueves: correr 7B base y 1.5B + LoRA sobre el set dorado y comparar con `evaluation/compare_runs.mjs`.
3. Actualizar `08-estado-implementacion.md` y esta hoja de ruta con los números medidos.
4. UI F-07 contra el orquestador y suite adversarial de 45 casos.
5. Reentrenar ECC con el split disjunto y evaluar.

## Anexo A — Checklist para la sesión de descargas (en casa)

### Antes de empezar

- [ ] `df -h`: 133 GB libres. No hace falta espacio hasta habilitar un opcional (~6 GB el 9B, ~0,5 GB el reranker).
- [ ] `pip install -U huggingface_hub` (instala el comando `hf`); `rsync` ya está en la laptop.
- [ ] `tmux` o `screen` para que la descarga sobreviva al cierre de la sesión.
- [ ] `hf auth login` es opcional: los modelos son Apache 2.0 y no piden aceptar licencia; la cuenta solo evita límites de tasa.
- [ ] Destinos: staging en `~/models-staging/<modelo>/`; en el Spark, `~/models/<modelo>/`.

### Descargas opcionales (solo con condición)

Si ninguna condición se cumple, no se descarga nada.

```bash
mkdir -p ~/models-staging/qwen3.5-9b
hf download unsloth/Qwen3.5-9B-GGUF Qwen3.5-9B-Q4_K_M.gguf \
  --local-dir ~/models-staging/qwen3.5-9b

mkdir -p ~/models-staging/reranker
hf download gpustack/bge-reranker-v2-m3-GGUF \
  --include "*Q4_K_M.gguf" --local-dir ~/models-staging/reranker
```

Si se corta, **repetir el mismo comando**: `hf download` reanuda. No borrar el directorio parcial.

### Verificación y traslado

```bash
# 1. Integridad: comparar con el SHA-256 de la página del archivo en HF;
#    si no está publicado, anotar el calculado en decisions.md.
sha256sum ~/models-staging/qwen3.5-9b/Qwen3.5-9B-Q4_K_M.gguf

# 2. Traslado por LAN (rápido; no volver a bajar desde el Spark).
rsync -avP --partial ~/models-staging/ dgx-spark:~/models/

# 3. Preflight en el Spark antes de servir: puertos libres y GPU disponible.
ssh dgx-spark "ss -ltn | grep -E ':(8087|8088|8089|8090)' ; nvidia-smi --query-gpu=memory.used,memory.free --format=csv"

# 4. Humo con llama.cpp compilado para qwen35; apagar thinking.
~/llama.cpp/build/bin/llama-server \
  -m ~/models/qwen3.5-9b/Qwen3.5-9B-Q4_K_M.gguf \
  --host 127.0.0.1 --port 8087 -c 8192 -ngl 99 --jinja \
  --chat-template-kwargs '{"enable_thinking":false}'

# 5. Reranker con la API /v1/rerank (mismo llama.cpp).
~/llama.cpp/build/bin/llama-server \
  -m ~/models/reranker/bge-reranker-v2-m3-Q4_K_M.gguf \
  --reranking -c 2048 -b 2048 -ub 2048 --port 8090
```

Prompt de humo (solo si se habilita el 9B): pedir un JSON con un hallazgo y verificar que respeta el esquema y que no emite bloque de razonamiento. Anotar en `decisions.md`: modelo, tamaño, SHA-256, fecha, tok/s y TTFT.

### Qué no se descarga

- **27B, 35B-A3B, gpt-oss-20b, Qwen2.5-VL-32B, Coder-14B Q8, 7B HF (15 GB) y modelos de 100 GB+**: descartados para esta ventana. Se retoman solo con una decisión nueva y una razón medida.
- **El 9B** se habilita únicamente si el 1.5B + LoRA no alcanza el umbral del set dorado.
- **El reranker** se habilita únicamente si el PoC de HardwareGuard avanza.

### Después de la sesión

- [ ] Registrar en `decisions.md` cada modelo con su hash y medición.
- [ ] Marcar en esta hoja de ruta los opcionales habilitados.
- [ ] Si un modelo no carga, anotar el error exacto de `llama-server` antes de probar otra versión.
