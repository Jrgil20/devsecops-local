# Stack sugerido: DevSecOps Local

La recomendación es una propuesta, no una decisión cerrada. Cada elección se vincula con una restricción o un requisito ya documentado. El stack base (TypeScript hexagonal, `pnpm`, `llama.cpp`/GGUF, LoRA y Vitest) se reutiliza de Edge Clean Copilot y no se replantea.

## Restricciones consideradas

- Operación 100 % local sobre el NVIDIA DGX Spark (pilar 01), sin APIs ni credenciales de terceros.
- Reutilización del pipeline de Edge Clean Copilot: recetas LoRA, conversión a GGUF, `llama-server`, patrón «Cold Staging, Hot Burst» y convenciones hexagonales.
- TypeScript/JavaScript como lenguaje del MVP, con `pnpm` como único gestor.
- El Spark es compartido: ventanas acotadas, puertos aislados y límites de tiempo en entrenamiento.
- Demo en vivo: la UI y los servicios deben arrancar con un comando y responder en segundos.
- Los modelos y la UI escuchan en `127.0.0.1`; el acceso remoto va por túnel SSH (RNF-013).
- Corpus de 17 documentos curados y repositorio de demo acotado (≤ 300 líneas por diff).
- Red medida a ~1,66 MB/s hacia Hugging Face; se prioriza lo ya cacheado en el Spark.

## Recomendación

| Área | Tecnología sugerida | Justificación |
|---|---|---|
| LLM de revisión | `llama-server` + Qwen2.5-Coder-1.5B-Instruct + LoRA, GGUF Q4_K_M, `-c 32768`, puerto 8087 | Camino crítico garantizado: la base ya está cacheada y el 1.5B ya fue entrenado con éxito en ECC. El 7B queda como comparación si la descarga y las ventanas alcanzan. |
| VLM | Gemma 3 4B-it Q8_0 + `mmproj` ya presentes en el Spark, `-c 8192`, puerto 8088 | Cero descarga. Validado el 2026-12-03: 54,9 tok/s y 5/5 componentes; las relaciones compuestas requieren preguntar de a una. Qwen2.5-VL-7B solo si aporta una mejora medida. |
| Embeddings | `bge-m3` F16 GGUF servido por `llama-server` en `/v1/embeddings`, puerto 8089 | Un solo runtime para LLM y embeddings. Validado el 2026-12-03: 1024 dimensiones, 89 ms para 2 textos y coseno 0,749 entre inglés y español. |
| Diagramas | Parser Mermaid propio en TypeScript + VLM para imágenes | Mermaid es texto: cero OCR y validación de capas determinista. El VLM cubre draw.io, pizarras y capturas; la cámara queda como prueba opcional. |
| Modelo maestro | Qwen3-Coder-30B en `127.0.0.1:8080` del laboratorio | Generación sintética sin descargar pesos ni competir por el puerto del proyecto. |
| Índice de recuperación | `HybridIndex` propio (BM25 + coseno bge-m3) con snapshot JSON determinista en disco | Implementación del MVP sin bindings nativos: evita compilar `sqlite-vec` en ARM64/GB10 y mantiene el índice en un archivo versionado y deduplicado por `chunk.id`. El snapshot permite reindexar sin duplicar y verificar hashes por documento (RF-009, RNF-004). |
| Núcleo y backend | TypeScript ESM + Fastify + capas `domain`/`application`/`infrastructure` | Mantiene la regla de dependencias y el patrón de puertos/adaptadores de ECC (RNF-010, RNF-011). |
| Servidor MCP | `@modelcontextprotocol/sdk` en TypeScript, transporte stdio y HTTP local | Un solo lenguaje para backend y herramientas; la whitelist y el sandbox se implementan en el mismo borde (RF-017). |
| Sandbox | Docker con `--network none`, montaje `:ro`, usuario no root y límites de CPU/memoria/tiempo | Aísla linters y tests del host y cumple el mínimo privilegio (RNF-006). Alternativa: `bubblewrap` si no hay Docker. |
| Whitelist | `mcp-allowlist.json` versionado con `git diff`, `tsc --noEmit`, `eslint` y `semgrep`; deny por defecto | Reduce la superficie de ejecución a comandos de lectura y análisis estático (RF-017). |
| Base de CVEs | Snapshot local de OSV/NVD en SQLite, acotado al ecosistema npm | Consulta offline y reproducible (RF-004). |
| Frontend | React + Vite + Tailwind + shadcn/ui, progreso por SSE | Dashboard local con upload de imágenes y trazas expandibles (RF-020, RF-021). |
| Entrenamiento LoRA | `train_lora.py` y recetas YAML de ECC, con `--max-time-minutes` y `--merge` | Reutiliza el flujo probado y respeta las ventanas del Spark. |
| Evaluación | Python con `unittest`, set dorado JSONL y suite adversarial, reportes atribuidos | Continúa el harness de ECC y permite comparar base vs. LoRA con evidencia. |
| Empaquetado | `pnpm` workspaces: `core`, `mcp`, `web`, `shared` | Separa los adaptadores del núcleo y permite probar el flujo completo con `--mock`. |
| Operación | `docker compose` + `scripts/start.sh` / `stop.sh`, salud por servicio y bind a `127.0.0.1` | Cumple el arranque reproducible ≤ 5 min (RNF-009) y el acceso por túnel SSH (RNF-013). |

## Alternativa

| Área | Tecnología alternativa | Ventaja y costo de cambio |
|---|---|---|
| Backend y MCP | Python (FastAPI + FastMCP + LlamaIndex) | Ecosistema RAG más maduro y menos glue code; costo: dos lenguajes, se pierde la reutilización directa de la CLI hexagonal de ECC y hay que duplicar puertos y pruebas. |
| Índice vectorial | SQLite FTS5 + `sqlite-vec` (o Chroma/Qdrant) | Mejor búsqueda híbrida y filtros a mayor escala; costo: compilación nativa en ARM64/GB10 o un servicio más que operar. Se pospone como alternativa futura hasta medir que el snapshot JSON no alcanza para el corpus curado. |
| Sandbox | `bubblewrap` + `firejail` | Menos dependencias que Docker; costo: configuración frágil entre distribuciones y menos aislamiento de red verificable. |
| Entrada de casos | GitHub App self-hosted | Flujo de PR más realista; costo: credenciales, red y alcance fuera del MVP (ver `01-alcance.md`). |
| UI | CLI + reporte HTML estático | Menos trabajo y reutiliza la CLI; costo: peor demo para imágenes y trazas, y se pierde la interfaz validada con el usuario. |

## Riesgos y decisiones pendientes

- **Calidad del 1.5B:** puede quedar corto para hallazgos complejos; se mitiga con RAG, salida estructurada y un golden set que mida el aporte real del LoRA. El 7B es la comparación si la descarga termina.
- **Lectura de diagramas:** las pizarras fotografiadas son propensas a error de OCR; el demo usará exportaciones de draw.io y capturas nítidas.
- **Escape del sandbox:** el aislamiento con Docker sin red y copia de solo lectura debe probarse con la suite adversarial, no asumirse.
- **Puertos del Spark:** 8087, 8088, 8089 y 8091 se verificaron libres el 2026-12-03; 8080 y 8090 están ocupados por el laboratorio y no se tocan.
- **Datos del LoRA:** 5–10 reseñas reales + 150–300 sintéticas, con ≥ 40 prompts distintos y split por prompt.
- **Latencia:** 90 s de p95 puede ser ajustado si se encadenan tools; se medirá temprano y se recortará el alcance de F-03 si es necesario.

## Siguiente paso

Ejecutar el sprint 1: esqueleto del monorepo con adaptador mock, corpus de 17 documentos y servidor MCP con sandbox. El repositorio, la copia en el Spark y las descargas de modelos ya están en curso.
