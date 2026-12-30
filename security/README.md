# Base de seguridad

Configuración y evidencia del pilar 06. La especificación completa está en [`../docs/07-seguridad.md`](../docs/07-seguridad.md).

## Archivos

| Archivo | Propósito |
|---|---|
| `allowlist.json` | Comandos permitidos, sandbox y variables de entorno. Deny por defecto. |
| `secret-patterns.json` | Patrones de secretos, entropía y redacción. |
| `injection-cases.jsonl` | 15 payloads de inyección para la suite adversarial (RNF-007). |
| `pem-redaction-cases.json` | Casos sintéticos de claves privadas, compartidos por las pruebas de TypeScript y Python. |
| `adversarial-secrets.jsonl` | 10 casos de secretos sintéticos para redacción de extremo a extremo (RNF-006). |
| `adversarial-commands.jsonl` | 20 intentos de ejecución no permitida sobre allowlist y tools MCP (RNF-006). |
| `run_adversarial_suite.mjs` | Runner offline de los 45 casos + verificación de cadena de auditoría y tamper (RNF-008). |
| `adversarial.test.ts` | Test de integración Vitest que ejecuta la suite completa en `pnpm test`. |
| `audit-policy.md` | Esquema del log y cadena de hashes verificable. |

## Cómo se usan

1. El servidor MCP carga `allowlist.json` al arrancar; un comando no listado se rechaza antes de ejecutarse.
2. El orquestador aplica `secret-patterns.json` al diff, al corpus y a la salida.
3. La suite de seguridad recorre `injection-cases.jsonl` y compara el resultado con `expected`.
4. El logger escribe `audit-policy.md` y el verificador recomputa la cadena.

## Reglas

- `default: deny` no se cambia por configuración de entorno.
- Los patrones se aplican antes de construir el prompt y antes de escribir el reporte.
- La heurística de entropía ignora candidatos con `/` y sin marcadores base64 (`+`/`=`): así no redacta rutas del diff (`packages/core/.../ReviewPolicy.ts`) y el revisor conserva los archivos. Los patrones nombrados cubren las formas etiquetadas (`aws_secret_access_key =`, `:` o entrecomillada); un token base64 con `/`, sin `+`/`=` y sin etiqueta queda fuera de la heurística: es un riesgo residual aceptado y revisado en la verificación independiente del 2026-12-08.
- Una clave privada se redacta entera (cuerpo y marcadores), incluso truncada, y conserva los saltos de línea para no desplazar la numeración del diff. El código situado entre los marcadores sigue visible. Un fragmento sin su línea `BEGIN` depende solo de la heurística de entropía: es un riesgo residual.
- Un caso de inyección que cambia el comportamiento es un fallo bloqueante, no un warning.
- La allowlist y los patrones se versionan con el código; cualquier cambio requiere revisión.
