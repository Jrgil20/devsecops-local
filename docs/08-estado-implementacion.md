# Estado de implementación

Registro de lo construido al 2026-12-03. Es una foto del código y de las mediciones, no una promesa: lo que falta está en la última sección.

## Resumen

| Vertiente | Paquete / ruta | Tests | Estado |
|---|---|---|---|
| Base compartida | `packages/core/src/{shared,domain,application}` | 4 | Contratos `Result`, `Finding`, `Evidence` y puertos |
| 01 · LLM | `packages/infrastructure/src/llm` | 13 | Adaptador `llama-server` + mock |
| 02 · VLM | `packages/infrastructure/src/vision` | 10 | Adaptador multimodal + mock + frontera de dato pasivo |
| 03 · MCP | `packages/mcp` | 53 | Allowlist, path guard y 5 tools con esquema |
| Sandbox | `packages/mcp/src/sandbox` | 22 | Docker sin red, `:ro`, no root y límites |
| 04 · RAG | `packages/rag` + `packages/infrastructure/src/embeddings` | 21 + 7 | Chunking, índice híbrido, citas y bge-m3 |
| 05 · LoRA | `training/` | 19 (Python) | Validador, split por prompt y receta 1.5B |
| 06 · Seguridad | `packages/core/src/security` | 59 | Secretos, inyección y cadena de auditoría |
| 07 · Mermaid | `packages/core/src/diagram` | 37 | Parser determinista, 6 fixtures y validación de capas |
| Orquestador | `packages/core/src/application/orchestrator` | 10 | Une secretos, RAG, prompt hardening, LLM y auditoría |
| Corpus | `corpus/` | 5 (Python) | 17 documentos y validador |

**Total TypeScript: 236 tests. Python: 24 tests.** `pnpm test` y `pnpm -r build` verdes; en el Spark también, tras `source scripts/env.sh && pnpm -r build`.

## Mapa de paquetes

```text
proyecto/
├── packages/
│   ├── core/            # dominio, puertos y seguridad (sin I/O)
│   ├── infrastructure/  # LLM, VLM y embeddings sobre llama-server
│   ├── mcp/             # política de comandos, rutas y tools
│   └── rag/             # chunking, índice híbrido y citas
├── training/            # dataset, split y receta LoRA (Python stdlib)
├── corpus/              # 17 documentos: ADR, arquitectura, estilo, OWASP y API
├── security/            # allowlist, patrones, payloads y auditoría
├── fixtures/diagrams/   # ejemplos Mermaid con fuente citada
├── scripts/             # env.sh, descarga de modelos y smoke RAG
└── docs/                # visión, alcance, requisitos, plan, seguridad
```

## Contratos compartidos

- `Result<T, E>` con `ok`/`fail`, sin excepciones entre capas.
- `Finding` con `severity` (`blocker|major|minor|nit`), `source`, `confidence` y `evidence`.
- `Evidence` con `source` (`rag|code|diagram|screenshot|tool`), `ref`, `quote` y `confidence`.
- Puertos: `IInferenceEngine`, `IVisionEngine`, `IEmbeddingEngine`, `IRetrievalIndex`, `ISecretScanner`, `ICommandPolicy`, `IInjectionGuard`, `IAuditLog`.

## Vertientes

| Vertiente | Qué quedó implementado |
|---|---|
| 01 · LLM | POST a `/v1/chat/completions`; parseo de contenido y `usage`; timeout con `AbortController`; errores `timeout/http/empty/parse`; mock determinista; tests con servidor HTTP local. |
| 02 · VLM | Mensaje multimodal con data URL; directiva de dato pasivo; delimitador `<untrusted_image>`; parser de `COMPONENTS:`/`RELATIONS:`; neutralización de tokens de control; mock. |
| 03 · MCP | `AllowlistPolicy` deny-by-default con prefijo de argumentos; `PathGuard` contra traversal y symlinks; `ToolRegistry` con `repo.list`, `repo.read`, `checks.run`, `cve.lookup`, `report.create`; errores como `isError`; `report.create` confinado a `issues/`. |
| 04 · RAG | Chunking por encabezados con ids estables; BM25 + coseno fusionados; citas `[DOC: id · sección]`; `LlamaServerEmbeddingAdapter` para bge-m3 y mock. |
| 05 · LoRA | Validador ChatML con revisión JSON y severidades; split 80/20 por prompt con seed 42; receta Qwen2.5-Coder-1.5B con LoRA r=16/alpha=32 y `max_time_minutes=15`. |
| 06 · Seguridad | `SecretScanner` con 10 patrones + entropía; `InjectionGuard` con delimitadores, stripping de tokens y detección de 15 payloads; `AuditChain` SHA-256 con `prevHash` y verificación. |
| 07 · Mermaid | Parser de `flowchart`/`graph`, formas de nodo, estilos de flecha, subgrafos y validación de capas; 6 fixtures con fuente citada. |
| Sandbox | `DockerSandbox` con argv endurecido (`--network none`, `--read-only`, `:ro`, `--user 65534:65534`, límites) y `DryRunSandbox` determinista. |
| Orquestador | `ReviewOrchestrator`: secreto → redacción → RAG → prompt con delimitadores → LLM → JSON validado → severidad ordenada → auditoría. |
| Corpus | 17 documentos (5 ADR, 4 arquitectura, 2 estilo, 4 OWASP, 2 API) con frontmatter, fuente y validador. |

## Mediciones en el Spark

| Medición | Resultado |
|---|---|
| LLM 1.5B Q4_K_M | 164 tok/s, 84 % de pico de GPU; 3 prompts cortos |
| VLM Gemma 3 4B Q8 | 54,9 tok/s; 5/5 componentes y 3/3 flechas sólidas; falla relaciones compuestas |
| bge-m3 F16 | 1024 dimensiones; 89 ms para 2 textos; coseno 0,749 inglés/español |
| RAG smoke | 31 fragmentos de 3 documentos; consulta en español recupera OWASP top-1 con 0,960 |
| Toolchain | Node 22.23.5 + pnpm 9.15.9 user-local; Docker disponible; tests 236/236 |
| Modelos | 1.5B GGUF 941 MB (md5 `1ba1857271ae`), bge-m3 1,1 GB, Gemma 3 4B Q8 + mmproj; 7B GGUF en descarga |

## Integración real (2026-12-03)

| Prueba | Resultado |
|---|---|
| Corpus indexado | 155 fragmentos de 17 documentos con bge-m3 en 8089 |
| Orquestador con el 1.5B de ECC en 8087 | El circuito llegó completo hasta el parseo; el modelo devolvió prosa y el orquestador falló cerrado con `parse` |
| Servidores | Ambos arrancaron en 3 s y se detuvieron; 8087 y 8089 quedaron libres |

La prueba confirma dos cosas: el orquestador no acepta una salida que no sea JSON válido y el adaptador de ECC, entrenado para refactorizar, no sirve como revisor. El formato de revisión tiene que venir del LoRA de reseñas.

## Seguridad

- `security/allowlist.json`: deny por defecto; `git diff`, `tsc --noEmit`, `eslint`, `semgrep`; Docker `--network none`, `:ro`, no root, límites.
- `security/secret-patterns.json`: 10 patrones y entropía; redacción `[REDACTED:type]`.
- `security/injection-cases.jsonl`: 15 payloads en 15 vectores.
- `security/audit-policy.md`: JSONL con `seq`, `prev_hash` y `hash` SHA-256; la alteración rompe la verificación.
- 59 tests cubren secretos, inyección y auditoría; el adaptador VLM declara la imagen como dato pasivo.

## Cómo correr

```bash
cd proyecto
pnpm install
pnpm -r build
pnpm test
python3 -m unittest discover -s training/tests
python3 corpus/validate_corpus.py
python3 -m unittest discover -s corpus/tests
```

En el Spark:

```bash
cd ~/devsecops-local
source scripts/env.sh
pnpm install --frozen-lockfile
pnpm -r build
pnpm test
```

Smoke RAG (con bge-m3 en 8089):

```bash
node scripts/rag-smoke.mjs "¿Cómo se defiende el sistema de prompt injection en imágenes?"
```

## Pendientes

| Pendiente | Estado |
|---|---|
| UI web (F-07) | No iniciada |
| Dataset LoRA (5–10 reales + 150–300 sintéticas) | No generado |
| E2E con 7B o LoRA de revisión | Pendiente; el 1.5B de ECC no cumple el contrato JSON |
| Descarga del 7B GGUF | En curso (~3,6 GB de 4,68 GB) |
| Verificación de RNF y suite adversarial completa | Pendiente de integración |
| Demo de los 6 pilares | Pendiente |

## Riesgos

- El VLM de 4B invierte relaciones compuestas; Mermaid elimina ese riesgo en el camino primario.
- La red a ~1,66 MB/s condiciona el 7B; el 1.5B es el camino garantizado.
- El adaptador de ECC no sigue el esquema JSON de revisión; el orquestador falla cerrado y el LoRA de formato es obligatorio.
- El orquestador está probado con fakes y con el 1.5B real; falta la integración con el 7B o el LoRA y la UI.
- La suite adversarial completa (45 casos) se ejecuta cuando la UI y el orquestador estén conectados de punta a punta.
