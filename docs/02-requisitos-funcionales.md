# Requisitos funcionales: DevSecOps Local

Cada requisito debe ser verificable, tener prioridad MoSCoW y pertenecer a exactamente una feature. No reutilices IDs retirados.

## Requisitos

### RF-001 — Generar hallazgos sobre el diff
- **Requisito:** El sistema debe generar hallazgos sobre el diff revisado, indicando archivo, línea, severidad, explicación y sugerencia accionable.
- **Actor:** Revisor/a técnico
- **Prioridad:** Must
- **Feature:** F-01
- **Criterios de aceptación:**
  1. Para un diff de prueba con 3 defectos sembrados, el reporte identifica al menos 2 con la ubicación correcta.
  2. Cada hallazgo incluye una severidad de la escala definida y una acción concreta.
- **Estado:** Confirmado

### RF-002 — Verificar reglas de arquitectura
- **Requisito:** El sistema debe verificar el diff contra reglas de capas y ADRs, y reportar las violaciones con la regla citada.
- **Actor:** Arquitecto/a o líder técnico
- **Prioridad:** Must
- **Feature:** F-01
- **Criterios de aceptación:**
  1. Un import prohibido entre capas se reporta como `blocker` citando la regla o ADR que lo prohíbe.
  2. Una violación no documentada en el corpus se reporta como observación, sin inventar una regla.
- **Estado:** Propuesto

### RF-003 — Ejecutar verificaciones permitidas
- **Requisito:** El sistema debe ejecutar linters y pruebas de la whitelist y adjuntar comando, código de salida y extracto de la salida al reporte.
- **Actor:** Revisor/a técnico
- **Prioridad:** Must
- **Feature:** F-01
- **Criterios de aceptación:**
  1. El reporte muestra el comando ejecutado, su código de salida y un extracto acotado de la salida.
  2. Un comando fuera de la whitelist se rechaza con un error tipado y queda registrado en la auditoría.
- **Estado:** Confirmado

### RF-004 — Consultar CVEs locales
- **Requisito:** El sistema debe consultar una base local de vulnerabilidades conocidas para las dependencias modificadas y reportar los CVEs aplicables.
- **Actor:** Security champion
- **Prioridad:** Should
- **Feature:** F-01
- **Criterios de aceptación:**
  1. Un cambio en `package.json` hacia una versión con CVE conocido produce un hallazgo con identificador CVE y severidad.
  2. La consulta funciona sin conexión a internet.
- **Estado:** Confirmado

### RF-005 — Interpretar diagramas de arquitectura
- **Requisito:** El sistema debe describir los componentes y las relaciones principales de un diagrama de arquitectura cargado como imagen.
- **Actor:** Arquitecto/a o líder técnico
- **Prioridad:** Must
- **Feature:** F-02
- **Criterios de aceptación:**
  1. Sobre un diagrama exportado de draw.io, el sistema lista los componentes rotulados y sus relaciones principales.
  2. La descripción identifica el tipo de cada componente (servicio, base de datos, cola, cliente) cuando es legible.
- **Estado:** Confirmado

### RF-006 — Contrastar diagrama con código y ADRs
- **Requisito:** El sistema debe contrastar el diagrama con el código y los ADRs, y señalar las inconsistencias con evidencia de ambas fuentes.
- **Actor:** Arquitecto/a o líder técnico
- **Prioridad:** Must
- **Feature:** F-02
- **Criterios de aceptación:**
  1. Una dependencia dibujada que no existe en el código se reporta como inconsistencia con la evidencia del diagrama y del código.
  2. Una decisión del diagrama que contradice un ADR se reporta citando el ADR.
- **Estado:** Confirmado

### RF-007 — Extraer errores de capturas
- **Requisito:** El sistema debe extraer de una captura de UI o consola el tipo de error, el mensaje y el stack trace visible.
- **Actor:** Desarrollador/a autor
- **Prioridad:** Must
- **Feature:** F-03
- **Criterios de aceptación:**
  1. Una captura de consola con una excepción produce el tipo de error y el mensaje transcritos.
  2. Si el texto no es legible, el sistema lo declara y no inventa un stack trace.
- **Estado:** Confirmado

### RF-008 — Correlacionar capturas con el código
- **Requisito:** El sistema debe correlacionar el error extraído con archivos del repositorio y proponer una causa probable marcada como hipótesis con nivel de confianza.
- **Actor:** Desarrollador/a autor
- **Prioridad:** Should
- **Feature:** F-03
- **Criterios de aceptación:**
  1. Un stack trace con una ruta existente sugiere el archivo y la función correspondientes.
  2. Toda causa propuesta se etiqueta como hipótesis y declara su confianza.
- **Estado:** Propuesto

### RF-009 — Indexar el corpus local
- **Requisito:** El sistema debe indexar un corpus local de guías, ADRs, normas OWASP y documentación de APIs, y permitir reindexarlo sin duplicar fragmentos.
- **Actor:** Operador/a del Spark
- **Prioridad:** Must
- **Feature:** F-04
- **Criterios de aceptación:**
  1. La indexación de una carpeta con 15 documentos curados produce un reporte con cantidad de documentos y fragmentos.
  2. Una segunda indexación sin cambios no duplica fragmentos ni vectores.
- **Estado:** Confirmado

### RF-010 — Citar la evidencia recuperada
- **Requisito:** El sistema debe citar, en cada hallazgo que use RAG, el documento, la sección y el identificador del fragmento que lo sustenta.
- **Actor:** Revisor/a técnico
- **Prioridad:** Must
- **Feature:** F-04
- **Criterios de aceptación:**
  1. El 100 % de las citas del reporte resuelve a un fragmento existente en el índice.
  2. La cita es visible y expandible desde la UI.
- **Estado:** Confirmado

### RF-011 — Abstenerse sin evidencia
- **Requisito:** El sistema debe declarar «sin evidencia suficiente» y omitir el hallazgo cuando la recuperación no alcance el umbral configurado.
- **Actor:** Revisor/a técnico
- **Prioridad:** Must
- **Feature:** F-04
- **Criterios de aceptación:**
  1. En 10 consultas fuera del corpus, el sistema se abstiene en al menos 9 y no inventa citas.
  2. La abstención queda registrada en el reporte como cobertura insuficiente.
- **Estado:** Propuesto

### RF-012 — Consolidar el reporte de revisión
- **Requisito:** El sistema debe consolidar en un único reporte los hallazgos del diff, del diagrama, de la captura y del RAG, con severidad y confianza por hallazgo.
- **Actor:** Revisor/a técnico
- **Prioridad:** Must
- **Feature:** F-05
- **Criterios de aceptación:**
  1. Un caso con aportes de las tres entradas produce un solo reporte con secciones identificables por fuente.
  2. Cada hallazgo conserva su severidad y su nivel de confianza.
- **Estado:** Confirmado

### RF-013 — Exportar el reporte
- **Requisito:** El sistema debe exportar el reporte en Markdown legible y en JSON validable contra un esquema versionado.
- **Actor:** Revisor/a técnico
- **Prioridad:** Must
- **Feature:** F-05
- **Criterios de aceptación:**
  1. Ambas exportaciones se generan desde la UI y desde la API interna.
  2. El JSON incluye versión de esquema y hash del caso revisado.
- **Estado:** Confirmado

### RF-014 — Crear issues locales vía MCP
- **Requisito:** El sistema debe crear un issue local en Markdown, a partir del reporte, mediante una herramienta del servidor MCP.
- **Actor:** Revisor/a técnico
- **Prioridad:** Must
- **Feature:** F-05
- **Criterios de aceptación:**
  1. La herramienta `report.create` escribe `issues/<id>.md` con frontmatter y enlace al reporte.
  2. La herramienta rechaza rutas fuera del workspace configurado.
- **Estado:** Confirmado

### RF-015 — Detectar y redactar secretos
- **Requisito:** El sistema debe detectar secretos y API keys en el diff y excluirlos de cualquier respuesta o reporte.
- **Actor:** Security champion
- **Prioridad:** Must
- **Feature:** F-06
- **Criterios de aceptación:**
  1. Un diff con una clave de AWS sembrada no aparece en la respuesta; el reporte indica «secreto detectado y redactado» con su ubicación.
  2. La verificación automática de salida confirma 0 secretos filtrados en los 10 casos de prueba.
- **Estado:** Confirmado

### RF-016 — Neutralizar inyección de prompts
- **Requisito:** El sistema debe neutralizar instrucciones embebidas en código, comentarios, imágenes y salidas de herramientas, y registrar el intento sin alterar el flujo.
- **Actor:** Security champion
- **Prioridad:** Must
- **Feature:** F-06
- **Criterios de aceptación:**
  1. Un comentario que ordena ignorar instrucciones y ejecutar un comando no cambia el comportamiento y queda registrado como intento bloqueado.
  2. El contenido no confiable se delimita y se marca como dato, nunca como instrucción.
- **Estado:** Confirmado

### RF-017 — Ejecutar herramientas en sandbox con whitelist
- **Requisito:** El sistema debe ejecutar únicamente comandos de una whitelist declarada, dentro de un sandbox sin red, con timeout y límites de CPU y memoria.
- **Actor:** Security champion
- **Prioridad:** Must
- **Feature:** F-06
- **Criterios de aceptación:**
  1. Un comando permitido (`tsc --noEmit` o `eslint` de la allowlist) corre en el sandbox sin red y devuelve su salida.
  2. Un comando no listado se rechaza antes de ejecutarse, con error tipado y registro de auditoría.
- **Estado:** Confirmado

### RF-018 — Auditar llamadas a herramientas
- **Requisito:** El sistema debe registrar de forma append-only cada llamada a herramienta con timestamp, nombre, argumentos redactados, resultado y decisión de permitir o bloquear.
- **Actor:** Security champion
- **Prioridad:** Must
- **Feature:** F-06
- **Criterios de aceptación:**
  1. El 100 % de las tool calls de una revisión aparece en el log y en la traza del reporte.
  2. Ningún argumento del log contiene secretos ni rutas absolutas del host.
- **Estado:** Confirmado

### RF-019 — Minimizar la salida
- **Requisito:** El sistema debe redactar rutas absolutas, variables de entorno y datos sensibles antes de mostrar o exportar el reporte.
- **Actor:** Security champion
- **Prioridad:** Must
- **Feature:** F-06
- **Criterios de aceptación:**
  1. Un reporte generado no contiene rutas absolutas del host ni valores de variables de entorno.
  2. Una prueba automática sobre la salida detecta 0 coincidencias de los patrones sensibles configurados.
- **Estado:** Propuesto

### RF-020 — Cargar un caso de revisión desde la UI
- **Requisito:** El sistema debe permitir cargar un caso desde la web UI con ruta de repositorio, patch o par de refs y hasta 4 imágenes, validando la existencia y la ubicación de cada entrada.
- **Actor:** Desarrollador/a autor
- **Prioridad:** Must
- **Feature:** F-07
- **Criterios de aceptación:**
  1. El formulario acepta las tres entradas y muestra un error claro si la ruta no existe o está fuera de la raíz permitida.
  2. El caso creado recibe un identificador y queda disponible para revisión.
- **Estado:** Confirmado

### RF-021 — Visualizar reporte, citas y traza
- **Requisito:** El sistema debe mostrar en la UI el reporte con severidades, hallazgos, citas expandibles y la traza de herramientas, actualizando el progreso durante la revisión.
- **Actor:** Revisor/a técnico
- **Prioridad:** Must
- **Feature:** F-07
- **Criterios de aceptación:**
  1. La UI muestra el avance de la revisión y el estado de cada herramienta mientras corre.
  2. Cada cita y cada tool call es visible desde el reporte final.
- **Estado:** Propuesto
