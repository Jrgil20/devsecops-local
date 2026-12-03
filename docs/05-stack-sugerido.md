# Stack sugerido: DevSecOps Local (nombre provisional)

La recomendación es una propuesta, no una decisión cerrada. Cada elección se vincula con una restricción o un requisito ya documentado.

## Restricciones consideradas

- Operación 100 % local sobre el NVIDIA DGX Spark (pilar 01), sin APIs ni credenciales de terceros.
- Reutilización del pipeline de Edge Clean Copilot: recetas LoRA, conversión a GGUF, `llama-server`, patrón «Cold Staging, Hot Burst» y convenciones hexagonales.
- TypeScript/JavaScript como lenguaje del MVP, con `pnpm` como único gestor.
- El Spark es compartido: ventanas acotadas, puertos aislados y límites de tiempo en entrenamiento.
- Demo en vivo: la UI y los servicios deben arrancar con un comando y responder en segundos.
- Corpus y repositorio de demo acotados (≤ 200 documentos, ≤ 300 líneas por diff).

## Recomendación

| Área | Tecnología sugerida | Justificación |
|---|---|---|
| LLM de revisión | `llama-server` + Qwen2.5-Coder-7B-Instruct + LoRA, GGUF Q4_K_M, puerto 8087 | Reutiliza el pipeline de ECC y cabe en la memoria unificada del Spark; el LoRA aporta el formato y la severidad del equipo (RNF-005). |
| VLM | Qwen2.5-VL-7B-Instruct GGUF con `mmproj`, puerto 8088 | Mejor lectura de diagramas y capturas que un VLM pequeño; alternativa ya cacheada: Gemma 3 4B. |
| Embeddings | `bge-m3` GGUF servido por `llama-server` en `/v1/embeddings`, puerto 8089 | Un solo runtime para LLM, VLM y embeddings; sin servicio adicional ni descarga en el demo. |
| Índice vectorial | SQLite + `sqlite-vec` en un archivo local | Cero servicios, respaldo y copia triviales, suficiente para ≤ 200 documentos (RF-009). |
| Núcleo y backend | TypeScript ESM + Fastify + capas `domain`/`application`/`infrastructure` | Mantiene la regla de dependencias y el patrón de puertos/adaptadores de ECC (RNF-010, RNF-011). |
| Servidor MCP | `@modelcontextprotocol/sdk` en TypeScript, transporte stdio y HTTP local | Un solo lenguaje para backend y herramientas; la whitelist y el sandbox se implementan en el mismo borde (RF-017). |
| Sandbox | Docker sin red, copia de solo lectura, usuario no root, límites de CPU/memoria/tiempo | Aísla linters y tests del host y cumple el mínimo privilegio (RNF-006). Alternativa: `bubblewrap` si no hay Docker. |
| Base de CVEs | Snapshot local de OSV/NVD en SQLite, acotado al ecosistema npm | Consulta offline y reproducible (RF-004). |
| Frontend | React + Vite + Tailwind + shadcn/ui, progreso por SSE | Dashboard local con upload de imágenes y trazas expandibles (RF-020, RF-021). |
| Entrenamiento LoRA | `train_lora.py` y recetas YAML de ECC, con `--max-time-minutes` y `--merge` | Reutiliza el flujo probado y respeta las ventanas del Spark. |
| Evaluación | Python con `unittest`, set dorado JSONL y suite adversarial, reportes atribuidos | Continúa el harness de ECC y permite comparar base vs. LoRA con evidencia. |
| Empaquetado | `pnpm` workspaces: `core`, `mcp`, `web`, `shared` | Separa los adaptadores del núcleo y permite probar el flujo completo con `--mock`. |
| Operación | `scripts/start.sh` / `stop.sh` + verificación de salud por servicio | Cumple el arranque reproducible ≤ 5 min (RNF-009). |

## Alternativa

| Área | Tecnología alternativa | Ventaja y costo de cambio |
|---|---|---|
| Backend y MCP | Python (FastAPI + FastMCP + LlamaIndex) | Ecosistema RAG más maduro y menos glue code; costo: dos lenguajes, se pierde la reutilización directa de la CLI hexagonal de ECC y hay que duplicar puertos y pruebas. |
| Índice vectorial | Chroma o Qdrant | Mejor búsqueda híbrida y filtros; costo: un servicio más que operar, más memoria en el Spark y un punto de fallo adicional para un corpus pequeño. |
| Sandbox | `bubblewrap` + `firejail` | Menos dependencias que Docker; costo: configuración frágil entre distribuciones y menos aislamiento de red verificable. |
| Entrada de casos | GitHub App self-hosted | Flujo de PR más realista; costo: credenciales, red y alcance fuera del MVP (ver `01-alcance.md`). |
| UI | CLI + reporte HTML estático | Menos trabajo y reutiliza la CLI; costo: peor demo para imágenes y trazas, y se pierde la interfaz validada con el usuario. |

## Riesgos y decisiones pendientes

- **Calidad del LLM de 7B:** puede quedar por debajo de un revisor cloud; se mitiga con RAG, salida estructurada y un set dorado que mida el aporte real del LoRA.
- **Lectura de diagramas:** las pizarras fotografiadas son propensas a error de OCR; el demo usará exportaciones de draw.io y capturas nítidas.
- **Escape del sandbox:** el aislamiento con Docker sin red y copia de solo lectura debe probarse con la suite adversarial, no asumirse.
- **Puertos del Spark:** 8087, 8088, 8089 y 8091 están propuestos; hay que confirmar que no chocan con otros proyectos del clúster (ECC usa 8085/8086).
- **Datos del LoRA:** el corpus de reseñas es chico; se planea generación sintética con un modelo maestro y curaduría manual, como en ECC.
- **Latencia:** 90 s de p95 puede ser ajustado si se encadenan tools; se medirá temprano y se recortará el alcance de F-03 si es necesario.
- **Nombre y repositorio:** el nombre definitivo y la ruta del repositorio siguen pendientes.

## Siguiente paso

Validar estos documentos, crear el repositorio del proyecto con esta documentación como base y arrancar el esqueleto del monorepo con el adaptador mock antes de tocar el Spark.
