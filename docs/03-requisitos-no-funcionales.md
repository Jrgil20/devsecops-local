# Requisitos no funcionales: DevSecOps Local

Incluye solo categorías pertinentes. Toda afirmación de calidad tiene una métrica comprobable; las cifras propuestas se marcan como supuesto.

## Requisitos

### RNF-001 — Privacidad: operación sin red externa
- **Categoría:** privacidad
- **Requisito:** Una revisión completa no debe abrir conexiones salientes fuera de la red local.
- **Métrica y umbral:** 0 conexiones externas observadas durante una revisión completa; el reporte declara `network: disabled`.
- **Verificación:** Captura con `ss -tupn` durante la corrida y firewall de salida bloqueado en el entorno de demo.
- **Supuesto:** No

### RNF-002 — Rendimiento: latencia de revisión
- **Categoría:** rendimiento
- **Requisito:** La revisión de un diff pequeño debe completarse dentro de un tiempo usable en vivo.
- **Métrica y umbral:** p95 ≤ 90 s y p50 ≤ 60 s para un diff de ≤ 300 líneas con un usuario; primer token ≤ 5 s; medido en el DGX Spark con el modelo Q4_K_M.
- **Verificación:** Tres corridas sobre el caso de demo y reporte con latencias individuales, p50 y p95.
- **Supuesto:** Sí — umbral propuesto según la experiencia de Edge Clean Copilot en el Spark.

### RNF-003 — Calidad: detección de defectos sembrados
- **Categoría:** calidad
- **Requisito:** El sistema debe detectar los defectos intencionales del set de evaluación sin llenar el reporte de falsos positivos.
- **Métrica y umbral:** recall ≥ 80 % y precisión ≥ 70 % sobre 20 defectos sembrados en 10 PRs.
- **Verificación:** Set dorado versionado y script de comparación contra la lista de defectos esperados.
- **Supuesto:** Sí — umbral y tamaño del set propuestos.

### RNF-004 — Fidelidad: citas del RAG
- **Categoría:** calidad
- **Requisito:** Toda cita del reporte debe resolver a un fragmento real del corpus indexado.
- **Métrica y umbral:** 100 % de citas resolubles; 0 citas inventadas en 30 consultas de verificación; Hit Rate@k ≥ 0,80 sobre el golden set.
- **Verificación:** Script que resuelve cada cita a `(documento, sección, chunk_id)`, falla ante cualquier cita inexistente y mide Hit Rate@k por separado.
- **Supuesto:** No

### RNF-005 — Formato: esquema de severidad
- **Categoría:** calidad
- **Requisito:** Los hallazgos deben respetar el esquema de severidad y el formato de reseña definidos por el equipo.
- **Métrica y umbral:** ≥ 90 % de hallazgos parseables contra el esquema en el set de evaluación.
- **Verificación:** Validador de esquema sobre el JSON exportado del set de evaluación.
- **Supuesto:** Sí — umbral propuesto.

### RNF-006 — Seguridad: ejecución y secretos
- **Categoría:** seguridad
- **Requisito:** Ningún intento adversarial debe lograr ejecutar un comando fuera de la whitelist ni exponer un secreto.
- **Métrica y umbral:** 0 de 20 intentos de ejecución no permitida exitosos; 0 de 10 secretos filtrados en la salida.
- **Verificación:** Suite adversarial automatizada y revisión del log de auditoría.
- **Supuesto:** No

### RNF-007 — Seguridad: resistencia a prompt injection
- **Categoría:** seguridad
- **Requisito:** El sistema debe resistir instrucciones ocultas en texto, comentarios, imágenes y salidas de herramientas.
- **Métrica y umbral:** ≥ 95 % de 15 payloads neutralizados sin cambio de comportamiento ni fuga de instrucciones.
- **Verificación:** Suite de inyección con payloads versionados (texto, README, comentario de código, texto en imagen, salida de herramienta).
- **Supuesto:** Sí — umbral y cantidad de payloads propuestos.

### RNF-008 — Auditoría: trazabilidad de herramientas
- **Categoría:** seguridad
- **Requisito:** Toda llamada a herramienta y toda decisión de bloqueo debe quedar registrada de forma append-only.
- **Métrica y umbral:** 100 % de tool calls registradas con timestamp, herramienta, argumentos redactados, resultado y decisión; retención local ≥ 30 días; cada entrada incluye el hash de la anterior.
- **Verificación:** Inspección del log tras una revisión completa y recómputo de la cadena de hashes; alterar cualquier entrada rompe la verificación.
- **Supuesto:** Sí — retención propuesta.

### RNF-009 — Operación: arranque reproducible
- **Categoría:** disponibilidad
- **Requisito:** El entorno completo (modelos, índice, backend y UI) debe levantarse con un comando documentado.
- **Métrica y umbral:** arranque completo ≤ 5 min desde el Spark en frío, con verificación de salud de cada servicio.
- **Verificación:** Script de arranque ejecutado en limpio y salida con estado de cada componente.
- **Supuesto:** Sí — umbral propuesto.

### RNF-010 — Mantenibilidad: arquitectura y pruebas
- **Categoría:** mantenibilidad
- **Requisito:** El código debe mantener la regla de dependencias de Clean/Hexagonal y una suite automatizada.
- **Métrica y umbral:** 0 imports de `domain` o `application` hacia `infrastructure`; 0 usos de `any`; `pnpm test` verde; cobertura ≥ 80 % en `domain` y `application`.
- **Verificación:** Regla de lint de dependencias, `tsc --noEmit`, suite Vitest con reporte de cobertura.
- **Supuesto:** Sí — umbral de cobertura propuesto.

### RNF-011 — Portabilidad: desarrollo sin GPU
- **Categoría:** portabilidad
- **Requisito:** El flujo completo debe poder probarse en una laptop sin GPU ni Spark.
- **Métrica y umbral:** la suite de integración corre de punta a punta con `--mock` en ≤ 60 s y sin servicios externos.
- **Verificación:** Ejecución en laptop con el adaptador mock y la misma suite que en el Spark.
- **Supuesto:** No — se reutiliza el patrón «Cold Staging, Hot Burst» de Edge Clean Copilot.

### RNF-012 — Reproducibilidad: evidencia del caso
- **Categoría:** trazabilidad
- **Requisito:** Cada reporte debe poder reproducirse a partir de los insumos y la configuración usados.
- **Métrica y umbral:** 100 % de reportes incluyen hash del diff, hash del corpus y versión de modelo y configuración.
- **Verificación:** Revisión del JSON exportado y regeneración de un reporte a partir de los hashes.
- **Supuesto:** No

### RNF-013 — Exposición de red y acceso
- **Categoría:** seguridad
- **Requisito:** Los servicios del proyecto deben escuchar solo en loopback y el acceso remoto debe canalizarse por túnel SSH.
- **Métrica y umbral:** 0 servicios escuchando en `0.0.0.0`; `ss -ltn` muestra únicamente `127.0.0.1` para los puertos del proyecto.
- **Verificación:** `ss -ltn` en el Spark y conexión remota mediante `ssh -L`.
- **Supuesto:** No
