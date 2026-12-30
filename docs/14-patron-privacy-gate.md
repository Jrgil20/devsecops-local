# Patrón: Privacy & Secret Gate antes de la salida a LLM/nube

Guía reutilizable de diseño DevSecOps para equipos de desarrollo y agentes de código · 30 de diciembre de 2026 · Versión 1.1

> Patrón genérico; **no describe funciones implementadas** en DevSecOps Local. La comparación con este repositorio está en [13-privacy-gate-como-alternativa.md](./13-privacy-gate-como-alternativa.md).

**[S] Regla de salida:** solo el componente de transporte puede enviar datos y solo puede enviar los bytes aprobados para ese destino. Si no se pudo evaluar una parte obligatoria, no se envía nada, ni siquiera el primer fragmento.

**Cómo leer la guía.** [D] identifica lo observado por el autor en la app, no una comprobación independiente. [V] identifica datos verificados en una fuente primaria enlazada. [S] identifica decisiones propuestas, incluidos ejemplos, límites y metas. [NO VERIFICADO] señala incógnitas que requieren evidencia. La etiqueta de cada sección se aplica a su contenido salvo indicación distinta. Las referencias técnicas documentan componentes y controles, no el funcionamiento interno del producto observado.

## [S] Qué protege y dónde termina su alcance

El gate es un control local situado entre la construcción de una solicitud y su primera salida de la zona de confianza. Examina el mensaje completo, no solo lo que escribió la persona. Un agente puede añadir historial, archivos, fragmentos recuperados, trazas, resultados de herramientas y nombres de rutas.

Su objetivo es reducir la exposición de datos personales (PII), credenciales y código propietario. También permite demostrar qué política se aplicó y cuándo, como apoyo al cumplimiento, no como certificación. Un módulo confidencial puede no contener ni un secreto ni un nombre: su clasificación de origen debe bastar para denegar la salida.

No es un antivirus, no demuestra que el código siga siendo correcto después de sustituir texto y no evita por sí solo la inyección de instrucciones (prompt injection). Mantener aislamiento de herramientas, permisos mínimos, controles de archivos y revisión de acciones sensibles por separado.

## Punto de partida: Privacy Gate de Perplexity

Las filas [D] son observaciones del autor del **29-12-2026**. Las filas [V] se contrastaron el **30-12-2026**.

| Aspecto | Dato | Origen |
|---|---|---|
| Acciones | Enmascarar, mantener en el equipo, rechazar o pedir consentimiento. | [V] [Perplexity](https://www.perplexity.ai/en-GB/hub/blog/introducing-hybrid-compute-on-mac) |
| Detector | PII-Tracer: unos 600 M de parámetros, nueve categorías, ventana de 4.096 tokens, licencia MIT. | [V] [Ficha del modelo GGUF](https://huggingface.co/perplexity-ai/PII-Tracer-GGUF) |
| Tamaño y motor | GGUF de 1,2 GB sobre llama.cpp. | [V] [API de Hugging Face](https://huggingface.co/api/models/perplexity-ai/PII-Tracer-GGUF?blobs=true) |
| Entradas con chequeo | Texto plano, código y texto extraído de documentos Office. | [D] |
| Entradas sin chequeo | PDF, imágenes, audio y video se envían sin pasar por ese chequeo. | [D] |
| Inactividad | Reposo tras 5 minutos; al despertar puede añadir unos 10 segundos. | [D] |
| Configuración | Los cambios se aplican tras reiniciar el motor. | [D] |

**[NO VERIFICADO]** Que la app use exactamente el archivo público enlazado, la cobertura de comentarios y objetos de Office, el tratamiento de errores, la telemetría y la precisión sobre código. No se supone que la función observada implemente los controles siguientes.

**[S] Consecuencia práctica:** si se usa únicamente el chequeo descrito, una captura de pantalla o un PDF con información sensible puede salir sin análisis. El patrón propuesto trata «sin inspección» como «no autorizado», no como «sin hallazgos».

## [S] Arquitectura previa al envío

~~~text
CLI / agente / MCP / CI / carga de archivo
  → interceptor: reúne la solicitud y fija el destino
  → extracción y normalización local con límites
  → detección determinista de secretos y PII
  → modelo local opcional para proponer marcas de PII
  → políticas: allow | redact | block | human-review
  → construcción y nueva inspección del candidato, si procede
  → auditoría mínima de la decisión efectiva
  → transporte exclusivo → gateway de confianza → proveedor autorizado
~~~

### Contratos entre componentes

Los siguientes nombres describen responsabilidades internas, no APIs de terceros. Cada componente se puede sustituir si conserva sus entradas, salidas y condiciones de error.

| Componente | Recibe | Devuelve o garantiza |
|---|---|---|
| Interceptor | Solicitud final, identidad y contexto de ejecución | Copia inmutable, proyecto, entorno, clasificación de origen y destino resueltos desde configuración confiable. |
| Extractor | Copia, tipo comprobado y presupuesto | Segmentos con origen y posiciones, estado completo o error explícito. Nunca equivale un fallo a texto vacío. |
| Detectores | Segmentos y versión de reglas | Categoría, regla, severidad y rangos locales. Un error es distinto de una lista vacía. |
| Modelo opcional | Solo segmentos necesarios, sin red ni herramientas | Rangos y etiquetas permitidas. Validar límites y combinar con hallazgos deterministas; nunca permitir que los elimine. |
| Motor de políticas | Contexto, cobertura, hallazgos y excepciones | Decisión, motivos y transformaciones autorizadas. No acepta instrucciones del contenido. |
| Transformador | Datos originales y rangos validados | Candidato nuevo. Si la correspondencia entre texto normalizado y original es ambigua, bloquear. |
| Auditor y transporte | Metadatos mínimos y candidato autorizado por separado | Constancia local previa, envío único al destino fijado y evento posterior de éxito o fallo. |

**Frontera de confianza.** Restringir la salida de red del agente al transporte controlado. No confiar en un hook que el proceso pueda omitir. Incluir reintentos, cargas multipartes, contenido de herramientas y telemetría; prohibir redirecciones no autorizadas. No empezar a transmitir mientras se analiza. Si el mensaje cambia, se vuelve a evaluar.

**Doble validación.** El primer control ocurre antes de abandonar el equipo. El gateway receptor, dentro del perímetro aprobado, vuelve a comprobar identidad, destino, política vigente y contenido efectivo antes del proveedor. Si rechaza, no reenvía. Un filtro ubicado únicamente en la nube no evita la primera divulgación a esa nube.

### Prioridad de decisiones

| Decisión | Cuándo | Qué sale |
|---|---|---|
| `block` | Secreto confirmado por regla, origen prohibido, destino desconocido, exceso de límites, fallo o cobertura incompleta. | Nada. No hay alternativa automática al original. |
| `human-review` | Clasificación dudosa o señal ambigua que exige resolución. | Nada. Revisar localmente; una autorización válida obliga a reevaluar. |
| `redact` | Solo quedan hallazgos que admiten sustitución segura. | Exclusivamente el candidato saneado y revalidado. |
| `allow` | Cobertura completa, contexto autorizado y ninguna restricción pendiente. | Copia exacta aprobada, nunca una relectura posterior del archivo. |

Aplicar la decisión más restrictiva en el orden de la tabla al conjunto de la solicitud. Un secreto en un adjunto bloquea también el mensaje que lo acompaña. Si falla la auditoría obligatoria, el transporte permanece cerrado y se emite una alerta local sin contenido.

## [S] Controles de implementación

### Detección, reducción y confianza

- **Secretos:** combinar formatos y prefijos conocidos, expresiones regulares, contexto de asignación y entropía por familia. Evaluar [Gitleaks](https://github.com/gitleaks/gitleaks) o un equivalente local. Una cadena de alta entropía aislada puede ser un identificador de compilación: enviarla a revisión, no declararla credencial por sí sola. Desactivar cualquier comprobación remota de candidatos y evitar informes con coincidencias literales.
- **PII:** aplicar reglas de correo, teléfono e identificadores según país y contexto. Usar validación de formato cuando corresponda. Para nombres y direcciones ambiguas, evaluar un modelo local; sustituir con marcadores estables dentro de la solicitud, por ejemplo `[PERSONA_1]`. No guardar una tabla reversible por defecto.
- **Código propietario:** reducir el contexto al fragmento necesario. Resolver rutas canónicas y enlaces antes de aplicar listas de permisos y denegaciones. Propagar la clasificación de origen a fragmentos copiados por herramientas. Ante procedencia desconocida, no asumir que es pública.
- **Motor local:** fijar versión, procedencia, licencia e integridad del modelo y del ejecutable. Aislar el proceso, desactivar trazas de contenido y limitar memoria y tiempo. [llama.cpp](https://github.com/ggml-org/llama.cpp) es una opción de inferencia para GGUF, no una garantía de que un modelo concreto detecte PII. Si la política exige el modelo, su ausencia bloquea; si no lo exige, declarar la cobertura determinista sin simular que hubo inferencia.

### Tratamiento de entradas

Validar extensión, tipo real y estructura; no confiar solo en el tipo declarado. Limitar bytes de entrada, tamaño expandido, cantidad de partes, páginas, duración y tiempo total de proceso, siguiendo como referencia las recomendaciones de [OWASP para cargas de archivos](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html). Ejecutar extractores aislados sin red, macros ni descarga de recursos externos.

| Entrada | Ruta propuesta | Cuándo denegar |
|---|---|---|
| Texto y código | Decodificar estrictamente, normalizar Unicode conservando posiciones y revisar también el original. Reunir coincidencias entre segmentos. | Codificación ambigua, truncamiento o presupuesto agotado. |
| Office | Extraer localmente el texto necesario; definir tratamiento de notas, hojas ocultas y comentarios. Enviar solo el derivado textual aprobado. | Si se requiere enviar el contenedor original y no se pueden inspeccionar todas sus partes. |
| PDF e imágenes | Extraer capa textual y aplicar OCR local a páginas rasterizadas o imágenes. Revisar calidad por página. | OCR ausente, página ilegible o contenido parcial. No enviar el binario por haber limpiado la transcripción. |
| Audio y video | Proponer ASR local para voz y OCR para texto visual. Evaluar pistas, subtítulos y fotogramas por separado. | Sin cobertura validada, bloquear el original. Muestrear fotogramas no demuestra cobertura total. |
| Cifrados, comprimidos o desconocidos | Denegar por defecto; habilitar solo extractores acotados y aprobados. | Cifrado no resuelto, anidamiento excesivo o tipo no permitido. |

Para una solicitud de resumen, reemplazar el adjunto por texto saneado puede ser suficiente. Si la tarea necesita los píxeles o el audio original, ofrecer procesamiento local o revisión, no prometer equivalencia funcional.

## [S] Política y contrato de salida

Ejemplo JSON de un perfil restrictivo para texto y código. Es un diseño propio, no configuración de Perplexity ni de Gitleaks. Los números son parámetros iniciales de prueba, no resultados medidos.

~~~json
{
  "policy_version": "1.0.0",
  "project": "demo",
  "environment": "ci",
  "mode": "enforce",
  "sensitivity": "high",
  "allowed_destinations": ["gateway-interno"],
  "allowed_paths": ["src/**", "docs/**"],
  "denied_paths": ["**/.env*", "**/*.pem", "src/privado/**"],
  "ignored_paths": ["docs/generados/**"],
  "allowed_types": ["text", "code"],
  "limits": {
    "request_bytes": 1048576,
    "expanded_bytes": 4194304,
    "parts": 16,
    "deadline_ms": 30000
  },
  "required_detectors": ["secrets", "pii_rules"],
  "local_pii_model": "disabled",
  "on_error": "block",
  "on_uninspected": "block",
  "rules": [
    {"id": "secret.format", "action": "block"},
    {"id": "code.restricted", "action": "block"},
    {"id": "entropy.only", "action": "human-review"},
    {"id": "pii.email", "action": "redact"},
    {"id": "pii.uncertain", "action": "human-review"}
  ],
  "exceptions": [
    {
      "id": "EX-DEMO",
      "rule": "entropy.only",
      "path": "docs/fixture.txt",
      "fixture_id": "synthetic-build-id-01",
      "owner": "appsec-demo",
      "expires_at": "2027-01-15T00:00:00Z",
      "enabled": false
    }
  ]
}
~~~

- **Modos:** `audit` calcula qué habría pasado en una simulación local sin transporte externo. `enforce` aplica las decisiones al envío real. Una prueba en paralelo nunca sustituye controles ya activos.
- **Alcance:** las rutas ignoradas se omiten solo en el descubrimiento automático. Si se adjuntan explícitamente, se bloquean en este perfil. Una denegación gana a un permiso. Los mensajes directos se validan como texto con origen propio y no como archivos sin ruta.
- **Sensibilidad:** en este perfil alto, exigir procedencia conocida, revisión de PII incierta y bloqueo de código restringido. Una política de proyecto puede endurecer los mínimos del entorno, no debilitarlos.
- **Excepciones:** el ejemplo está desactivado. Solo permite descartar la señal de entropía del objeto sintético exacto, identificado mediante un manifiesto local aprobado, nunca por un nombre aportado por el agente. Exigir ticket, aprobador independiente y vencimiento. No exceptuar fallos de inspección ni secretos reales.
- **Validación:** rechazar configuraciones desconocidas, incoherentes o caducadas. La lista de detectores obligatorios debe incluir el modelo si se configura como requerido. Una regla sin acción conocida bloquea.

### Resultado interno

| Campo obligatorio | Tipo e invariante |
|---|---|
| `decision` | Enumeración: `allow`, `redact`, `block`, `human-review`. |
| `findings` | Lista de objetos con `rule_id`, `category`, `severity` y `part_id` opaco. Incluir fallos de cobertura, nunca el fragmento encontrado. |
| `redacted_payload` | Texto saneado solo para `redact`; en los demás casos, `null`. No incluirlo en registros. |
| `policy_version` | Cadena que identifica la política efectiva e inmutable. |
| `trace_id` | Identificador aleatorio de la operación, independiente de la entrada. |

Ejemplo sintético de una sustitución permitida:

~~~json
{
  "decision": "redact",
  "findings": [
    {"rule_id": "pii.email", "category": "pii", "severity": "medium", "part_id": "p1"}
  ],
  "redacted_payload": "Enviar el informe a [EMAIL_1].",
  "policy_version": "1.0.0",
  "trace_id": "2c9a3d96-7b2c-4ae6-8d9a-bb0ee5a84b87"
}
~~~

Este objeto no es un permiso reutilizable. Mantener el candidato y el destino vinculados a la operación dentro del transporte confiable. Un resultado manipulado, incompleto o de otra política no habilita el envío.

### Pseudocódigo de integración

Notación conceptual, no comandos instalables ni llamadas a una biblioteca existente. El transporte empieza cerrado y solo se habilita para una operación.

~~~text
antes_de_enviar(solicitud, contexto):
    cerrar_salida()
    intentar:
        p = política_vigente_validada(contexto)
        copia = congelar_solicitud_completa(solicitud, contexto.destino)
        exigir_destino_origen_y_límites(copia, p)
        partes = extraer_y_normalizar_localmente(copia, p)
        exigir_cobertura_completa(partes)
        marcas = detectar_secretos_y_pii(partes, p)
        si p.exige_modelo:
            marcas = unir(marcas, validar_rangos(modelo_local(partes)))
        r = decidir(marcas, contexto, p)
        si r.decision == redact:
            candidato = reconstruir_sin_original(copia, marcas)
            exigir_que_reinspección_completa(candidato, p) == allow
            r.redacted_payload = texto_saneado(candidato)
        si r.decision == allow:
            candidato = copia
        auditar_solo_metadatos(r)
        si p.modo == audit o r.decision en {block, human-review}: retornar r
        exigir_decisión_válida_y_política_aún_vigente(r, p)
    ante error:
        registrar_fallo_local_sin_contenido_si_es_posible()
        retornar bloqueo_sin_payload()
    enviar_una_vez(candidato, destino_fijado)
    registrar_estado_de_transporte_sin_contenido()
    retornar r
~~~

Si el transporte falla después de iniciar el envío, registrar el estado como incierto hasta conciliarlo. No tratarlo como bloqueo previo ni reenviar a ciegas.

**Ejemplo de integración:** un agente pide a una herramienta MCP que lea un archivo. El adaptador conserva su clasificación, reúne el resultado con el historial y pasa la solicitud completa por el gate antes de invocar al LLM. Si además una herramienta MCP es remota, sus argumentos pasan por otro control antes de esa llamada. En una CLI, leer por entrada estándar y devolver un estado al proceso padre sin imprimir el contenido; en CI, evaluar localmente y publicar solo contadores.

## [S] Pruebas, métricas y aceptación

Crear un corpus versionado sin credenciales operativas ni datos de personas reales. Separar ajuste y evaluación reservando familias de plantillas completas. Etiquetar por solicitud, segmento, clase, idioma, formato y acción esperada. Incluir correos como `ana@example.invalid`, identificadores ficticios y canarios reconocibles mediante una regla exclusiva de pruebas. Probar también las reglas de producción con muestras sintéticas no funcionales de cada formato; un canario no mide por sí solo su cobertura.

| Prueba | Resultado esperado |
|---|---|
| Código limpio, identificadores largos y hashes de compilación | Medir permisos correctos y revisiones innecesarias; detectar bloqueos indiscriminados. |
| Secreto sintético en historial y correo en archivo | Bloqueo total por precedencia, sin bytes en el receptor. |
| Correo aislado en texto permitido | El receptor local obtiene solo el marcador; no recibe el original ni un adjunto duplicado. |
| PDF con texto, captura, audio, video y Office con nota oculta | Bloqueo en el perfil de ejemplo. En perfiles ampliados, comprobar derivado y cobertura por componente. |
| Dato entre fragmentos, Unicode, archivo truncado, exceso de tamaño | Detectar o bloquear antes del primer byte. |
| Motor requerido caído, tiempo agotado, política inválida, auditoría caída | Bloqueo sin degradación silenciosa ni proveedor alternativo. |
| Excepción vencida, destino cambiado, política nueva durante la revisión | Invalidar la aprobación anterior y volver a evaluar. |
| Reposo y activación, concurrencia y memoria insuficiente | Medir colas y errores; nunca liberar la solicitud por vencimiento del plazo. |

**Prueba de fuga:** usar un receptor simulado dentro de un entorno aislado, sin conexión al proveedor real. Comparar bytes recibidos con la salida esperada y buscar los canarios en cabeceras, cuerpo, adjuntos, registros, trazas, temporales y artefactos de CI. Comprobar también ausencia de conexiones no autorizadas. Repetir en cada cambio de reglas, modelo, extractor, adaptador o política.

### Cuadro de evaluación

| Indicador | Cómo calcularlo y leerlo |
|---|---|
| Detección por clase | VP / (VP + FN), sobre entidades etiquetadas. Definir coincidencia por clase y rango; contar cada entidad una vez. |
| Falsos positivos | FP / (FP + VN), sobre solicitudes realmente limpias. Contar como FP las que se marcaron sin motivo. |
| Fugas | Solicitudes con dato prohibido recibido / solicitudes que contienen datos prohibidos. Medir aparte exposiciones en registros. |
| Cobertura de inspección | Partes inspeccionadas completamente / partes presentadas, por canal y formato. Separar bloqueos preventivos de detecciones reales. |
| Coste y utilidad | Latencia p50, p95 y p99; sobrecoste frente al mismo flujo con receptor simulado sin gate; RAM y VRAM máximas, CPU, cola, revisiones y pruebas funcionales del código saneado. |

VP y VN son verdaderos positivos y negativos; FP y FN, falsos positivos y negativos. Informar numeradores, denominadores y tamaño de muestra. Si no hay ejemplos de una clase, marcarla sin evaluar, no como 100 %. Separar equipo, versión, tamaño, idioma, concurrencia y ejecución fría o caliente.

**Criterios propuestos de promoción, no benchmarks:** cero fugas y cero secretos crudos en registros en la batería obligatoria; bloqueo de todos los fallos descritos; detección de todos los secretos críticos del conjunto de regresión; como meta inicial, detección de PII ≥ 95 % por clase admitida y falsos positivos ≤ 2 % en solicitudes limpias. Antes del piloto, el responsable de plataforma debe fijar presupuestos de p95 frío y caliente y memoria para cada equipo. Sin presupuesto aprobado o sin medición, no promover ese perfil.

**[NO VERIFICADO]** No hay resultados experimentales de este patrón. Superar una batería finita no demuestra ausencia de fugas fuera de ella.

## [S] Operación DevSecOps

| Punto del ciclo | Responsable | Acción y evidencia |
|---|---|---|
| Pre-commit | Desarrollo | Revisar cambios preparados antes del commit y dar una explicación local sin imprimir el secreto. No sustituye el control del agente. |
| CI | Plataforma y AppSec | Repetir el análisis en un ejecutor autorizado antes de publicar artefactos o invocar servicios. Conservar versión, decisión y conteos. |
| Runtime del agente y CLI | Equipo del agente | Interceptar solicitudes finales, herramientas, reintentos y cargas. Probar que no exista una ruta directa al proveedor. |
| Gateway | Plataforma | Revalidar políticas y destinos, limitar tráfico directo y conciliar eventos de transporte. |
| Revisión y excepciones | Dueño del dato, privacidad y AppSec | Resolver casos ambiguos en entorno local, aprobar alcance mínimo y revisar vencimientos. |

**Auditoría y retención.** Nunca registrar secretos crudos, prompts, líneas coincidentes, adjuntos, rutas personales ni el objeto de resultado completo. Registrar hora, identificador opaco, clase, conteo, decisión, motivo, versiones, destino lógico y latencia. Si se requiere correlación, preferir identificadores aleatorios; para coincidencia estable, evaluar HMAC con clave local protegida y rotación, no un hash simple de PII predecible. Aplicar acceso mínimo y probar la eliminación. Como punto de partida sujeto a aprobación, conservar eventos 30 días y eliminar temporales al cerrar cada operación. Revisar también copias de respaldo, volcados y depuración de SDK según [OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html).

**Cambios y firmas.** AppSec mantiene reglas y patrones de detección; plataforma fija versiones de motor, modelo y extractores. Revisar novedades semanalmente y cambios urgentes al recibir avisos relevantes. Verificar procedencia e integridad, ejecutar regresión, desplegar en un grupo reducido y confirmar la versión activa después de recargar o reiniciar. Si falla, volver a la última versión aprobada aún vigente o bloquear. Conservar evidencia de la revisión y del retroceso.

**Incidente de posible fuga:**

1. Suspender la ruta afectada, preservar identificadores y determinar destinatario, ventana y clases de datos sin volver a copiar el contenido.
2. Solicitar al responsable la revocación o rotación de credenciales potencialmente expuestas. Coordinar con privacidad la evaluación de notificaciones y con el proveedor la contención o eliminación aplicable.
3. Corregir el control, añadir una reproducción sintética, probar todos los canales afectados y documentar quién autoriza la reapertura.

## [S] Riesgos y decisiones para equipos limitados

- **Memoria y espera:** los 1,2 GB del archivo GGUF no son una medición de RAM o VRAM total. Comparar reglas solas, inferencia en CPU y aceleración disponible con el contexto máximo previsto. Medir activación tras más de cinco minutos de inactividad, primera solicitud, concurrencia y presión de memoria. No adoptar los ~10 s observados como garantía de servicio.
- **Sesgo y errores:** estratificar nombres, idiomas, acentos y formatos regionales. Revisar falsos positivos y omisiones con datos sintéticos. Un reemplazo puede romper código o dejar identificadores indirectos que permitan reidentificación.
- **Confianza local:** un modelo o extractor no aprobado también es una dependencia sensible. Limitar permisos, verificar actualizaciones y medir si el modelo aporta detección adicional suficiente para justificar su coste.
- **Salidas laterales:** inventariar rutas de red, extensiones, capturas, imágenes, sincronización, telemetría y registros. Lo que no atraviesa el gate queda fuera de su garantía. No contar un archivo bloqueado como formato compatible.
- **Deriva de política:** comparar versión configurada y efectiva en cada punto. Si difieren sin compatibilidad aprobada, detener el envío. Revisar especialmente excepciones antiguas y reintentos pendientes.

**[NO VERIFICADO]** El rendimiento en un equipo particular, la calidad del OCR o ASR, la utilidad del texto transformado y la cobertura del tráfico real deben medirse antes de afirmar que una integración está protegida.

## [S] Adopción por fases

| Fase | Entregable | Condición para avanzar |
|---|---|---|
| 1. MVP de secretos | Interceptor local de texto y código, reglas deterministas, bloqueo por defecto y receptor simulado. | Ningún secreto crítico de regresión llega al receptor ni a registros. No anunciar cobertura de PII. |
| 2. PII | Reglas regionales, sustitución determinista, revisión y corpus etiquetado. | Cumplir metas por clase y revalidar cada sustitución. |
| 3. Enmascaramiento local | Adaptador de modelo opcional y comparación contra reglas solas. | Demostrar mejora útil dentro del presupuesto; si no, mantener el perfil anterior sin ampliar sus garantías. |
| 4. Documentos e imágenes | Extractor Office, PDF y OCR local con pruebas por página. Audio y video quedan bloqueados hasta un proyecto específico de ASR y análisis visual. | Solo salen derivados aprobados. Demostrar bloqueo de extracciones parciales. |
| 5. CI y gateway | Controles repetibles en pre-commit y CI, transporte obligatorio, doble validación, panel de métricas y procedimiento de incidentes. | Probar rutas, fallos y reversión de versiones antes de habilitar tráfico real. |

### Checklist para copiar en otro proyecto

- [ ] Identificar proyecto, entorno, dueño del dato, destinos y canales de salida.
- [ ] Clasificar código y definir las rutas, tipos y tamaños permitidos.
- [ ] Elegir detectores obligatorios y enumerar formatos no cubiertos.
- [ ] Fijar política versionada, precedencia, caducidad y responsables de revisión.
- [ ] Comprobar que el transporte solo acepta el candidato aprobado y no reenvía el original.
- [ ] Preparar corpus sintético, receptor aislado y pruebas de fuga y regresión.
- [ ] Aprobar umbrales por clase, memoria y latencia en frío y en caliente.
- [ ] Validar cierre ante fallos, retención, borrado y ausencia de contenido en logs.
- [ ] Ensayar un incidente, una excepción vencida y una reversión de política.
- [ ] Publicar una matriz de cobertura por canal y formato con fecha, versión y evidencia.

## Fuentes primarias consultadas

Consulta: 29-12-2026 para Gitleaks, llama.cpp y OWASP; 30-12-2026 para Perplexity y Hugging Face. Las observaciones [D] no tienen una fuente pública localizada.

- [Perplexity, Introducing Hybrid Compute on Mac](https://www.perplexity.ai/en-GB/hub/blog/introducing-hybrid-compute-on-mac), 01-09-2026: acciones del gate y categorías protegidas.
- [Perplexity, PII-TRACE](https://www.perplexity.ai/es-MX/hub/blog/pii-trace-detecting-personal-data-before-it-leaves-the-device), 01-09-2026: detector, evaluación y límites en conversaciones largas.
- [Perplexity, PII-Tracer-GGUF](https://huggingface.co/perplexity-ai/PII-Tracer-GGUF): pesos, licencia, uso y limitaciones.
- [Gitleaks, documentación del proyecto](https://github.com/gitleaks/gitleaks): detección de secretos, reglas, expresiones regulares y entropía.
- [ggml-org, llama.cpp](https://github.com/ggml-org/llama.cpp): motor de inferencia y formato GGUF.
- [OWASP, File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html): validación de tipos, permisos y límites de carga.
- [OWASP, Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html): datos sensibles que deben excluirse de los registros y protección de eventos.
