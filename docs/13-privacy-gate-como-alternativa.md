# Privacy Gate como alternativa al modo 100 % local

> Estado: documentación de una opción de diseño. **No está implementada ni adoptada** en DevSecOps Local. Fecha: 2026-12-30.
> La guía genérica para construirla está en [14-patron-privacy-gate.md](./14-patron-privacy-gate.md).

## Resumen

DevSecOps Local protege el código evitando que salga: el modelo corre en la misma red. Un *privacy gate* resuelve el mismo problema de otra forma: permite usar un modelo en la nube, pero revisa el contenido en el equipo antes de enviarlo y decide si lo deja pasar, lo enmascara, lo bloquea o pide aprobación.

**Recomendación:** mantener el modo local como opción por defecto. Considerar el gate solo cuando no haya hardware para el modelo local, o cuando haga falta un modelo en la nube y el dueño del código autorice que salga. El gate no sustituye esa autorización: un detector de datos personales no sabe si un módulo es confidencial.

## Las dos opciones

~~~text
A. Local (actual)
   diff → redacción de secretos → LLM en 127.0.0.1 → reporte

B. Privacy gate (alternativa, no implementada)
   diff → secretos + PII + política ─┬─ allow / redact → LLM en la nube → reporte
                                     └─ block / human-review → no sale nada
~~~

| Criterio | A. 100 % local | B. Privacy gate + nube |
|---|---|---|
| Qué sale del equipo | Nada hacia un proveedor de LLM, con las URL por defecto. | El contenido aprobado o enmascarado. |
| Si el detector falla | El dato llega a un modelo local. | El dato llega a un tercero y no se puede recuperar. |
| Código propietario | No sale. | Sale si la política no lo bloquea; enmascarar PII no lo protege. |
| Hardware | Necesita correr LLM, VLM y embeddings (aquí, el DGX Spark). | Solo el detector; el modelo grande lo pone el proveedor. |
| Calidad de revisión | Limitada por el modelo que cabe en el equipo. | Puede usar modelos mayores. **[NO VERIFICADO]** con el set dorado. |
| Funciona sin internet | Sí. | No. |
| Costo | Hardware y operación propios. | Pago al proveedor, más la operación del gate. |

### Cuándo elegir cada una

| Situación | Opción |
|---|---|
| Código de cliente, regulado o con prohibición de salida | A |
| Entorno sin internet | A |
| Repositorio público o código sintético, sin GPU disponible | B, con bloqueo de secretos |
| Código propio cuya salida está autorizada y que necesita un modelo mayor | B, con política por ruta y revisión humana |
| No está claro quién autoriza la salida | A |

También se pueden combinar: A para todo y B solo para rutas autorizadas expresamente. Es la variante con más piezas que mantener.

## La referencia: Privacy Gate de Perplexity

**Verificado en fuentes primarias, consultadas el 2026-12-30:**

- El gate puede enmascarar datos, mantenerlos en el equipo, rechazar la acción o pedir consentimiento ([Perplexity, 2026-09-01](https://www.perplexity.ai/en-GB/hub/blog/introducing-hybrid-compute-on-mac)).
- La configuración de la app lo ofrece en Windows para los archivos adjuntos y en Mac para archivos y datos ([Centro de ayuda de Perplexity](https://www.perplexity.ai/help-center/en/articles/19800002-get-started)).
- Su clasificador, PII-Tracer, es público con licencia MIT. Tiene unos 600 M de parámetros, detecta nueve categorías (incluida `secret`) y se sirve con `llama-server` ([ficha del modelo GGUF](https://huggingface.co/perplexity-ai/PII-Tracer-GGUF)).
- El archivo GGUF pesa 1.198.177.888 bytes, coherente con los 1,2 GB que muestra la app ([API de Hugging Face](https://huggingface.co/api/models/perplexity-ai/PII-Tracer-GGUF?blobs=true)).
- El detector omite datos. Según sus autores, con una sola ventana de 4.096 tokens el recall de caracteres es 0,955 entre 1.000 y 10.000 caracteres, y baja a 0,687 en conversaciones más largas. Con ventanas solapadas al 50 %, el recall general sube de 0,830 a 0,965 ([PII-TRACE, 2026-09-01](https://www.perplexity.ai/es-MX/hub/blog/pii-trace-detecting-personal-data-before-it-leaves-the-device)).

**Observado en la app por el autor el 2026-12-29, sin fuente pública localizada [NO VERIFICADO]:** PDF, imágenes, audio y video se envían sin chequeo; el motor se duerme a los 5 minutos y tarda unos 10 segundos más al despertar; los cambios se aplican al reiniciarlo.

Dos consecuencias para este proyecto:

1. PII-Tracer usa `llama-server`, que ya forma parte del stack. Las cabezas de clasificación van en un archivo aparte y el cliente de ejemplo es Python, así que haría falta un adaptador para TypeScript.
2. Sus métricas provienen de conversaciones y benchmarks de PII, no de diffs. Su utilidad sobre código está **[NO VERIFICADA]**.

## Qué tiene ya este repositorio

Revisado sobre `main` en `ac566d9`.

| Pieza del gate | Estado | Evidencia o brecha |
|---|---|---|
| Detección de secretos | Parcial | `SecretScanner` aplica 10 patrones y entropía. Su cobertura debe ampliarse y medirse antes de usarlo como control de salida. |
| Redacción antes del modelo | Parcial | `ReviewOrchestrator` redacta el diff. Los fragmentos del corpus entran al prompt sin pasar por el escáner. |
| Detección de PII | No existe | Un correo, un teléfono y una cédula sintéticos pasaron sin cambios. |
| Decisión `allow/redact/block/human-review` | No existe | Los secretos se redactan y la revisión continúa; no hay bloqueo por política. |
| Rutas prohibidas | Declarado, sin uso | `deny_globs` está en `secret-patterns.json`, pero ningún código lo lee. |
| Destino fijo | Parcial | El servidor web exige `127.0.0.1`, pero `--llm-url`, `--vlm-url`, `--embeddings-url`, `--router-url` y `--reranker-url` aceptan cualquier URL. |
| Imágenes | Parcial | Se eliminan metadatos; los secretos visibles en los píxeles no se inspeccionan. |
| Cobertura completa | No existe | El diff se recorta a 12.000 caracteres por defecto en lugar de bloquear por tamaño. |
| Auditoría | Existe | Cadena SHA-256 en JSONL. Hoy se escribe después de la inferencia; un gate debe registrar la decisión antes del envío. |

> **Advertencia:** apuntar `--llm-url` a un proveedor en la nube **no** convierte este proyecto en la opción B. Enviaría PII y código sin política de salida.

## Qué haría falta para implementarla

| Orden | Cambio | Criterio de aceptación |
|---|---|---|
| 1 | Ampliar las pruebas de `SecretScanner` y aplicar `deny_globs`. | Ningún secreto sintético de la batería ampliada sobrevive; un diff de `.env` se rechaza. |
| 2 | Limitar las URL de modelos a loopback, salvo un modo explícito. | Una URL externa sin ese modo impide arrancar. |
| 3 | Escanear el prompt final completo, no solo el diff. | Un secreto sintético en el corpus no llega al receptor de prueba. |
| 4 | Añadir un puerto `IEgressPolicy` con las cuatro decisiones y bloqueo ante error. | Un detector caído, un exceso de tamaño o una auditoría caída producen cero bytes enviados. |
| 5 | Añadir reglas de PII y evaluar PII-Tracer con ventanas solapadas. | Mejora medida frente a las reglas solas, sobre diffs sintéticos etiquetados. |
| 6 | Crear el adaptador de nube, desactivado por defecto. | Comparación A/B con el set dorado: recall, falsos positivos, latencia, costo y fugas. |

Los pasos 1 a 3 mejoran también el modo local y no dependen de adoptar la opción B. `IEgressPolicy` es un nombre propuesto; no existe en el código.

La opción B contradice la restricción actual de no exigir red externa ni credenciales ([alcance del MVP](./01-alcance.md)). Adoptarla requiere una decisión nueva en [decisions.md](./decisions.md).
