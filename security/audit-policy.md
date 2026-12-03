# Política de auditoría

El log de auditoría prueba qué herramienta se ejecutó, con qué argumentos y qué decisión se tomó. Es **append-only con cadena de hashes**: no se declara «inmutable», se declara **verificable**.

## Formato

Un archivo JSONL, una entrada por línea:

```json
{
  "seq": 1,
  "ts": "2026-12-03T15:00:00.000Z",
  "case_id": "case-01",
  "tool": "checks.run",
  "args_redacted": { "command": "tsc-noemit", "path": "src/" },
  "result": "ok",
  "decision": "allow",
  "prev_hash": "GENESIS",
  "hash": "sha256:..."
}
```

| Campo | Regla |
|---|---|
| `seq` | Entero correlativo, empieza en 1. |
| `ts` | ISO-8601 UTC. |
| `case_id` | Identificador del caso de revisión. |
| `tool` | Nombre exacto de la herramienta (`repo.read`, `checks.run`, `cve.lookup`, `report.create`). |
| `args_redacted` | Argumentos con secretos y rutas absolutas ya redactados. |
| `result` | `ok`, `blocked`, `error` o `timeout`. |
| `decision` | `allow` o `deny`. |
| `prev_hash` | Hash de la entrada anterior; `GENESIS` en la primera. |
| `hash` | `sha256` del JSON canónico de la entrada sin el campo `hash`. |

## Cálculo

```text
payload = canonical_json(seq, ts, case_id, tool, args_redacted, result, decision, prev_hash)
hash    = "sha256:" + hex(sha256(payload))
```

`canonical_json` ordena las claves, usa UTF-8 y no incluye espacios.

## Verificación

1. Leer el archivo línea por línea.
2. Recomputar el hash de cada entrada y comparar con el campo `hash`.
3. Comparar `prev_hash` con el hash de la entrada anterior.
4. Si una línea no cuadra, la cadena está rota: el reporte falla y se marca el incidente.

## Retención y acceso

- Retención local mínima: 30 días.
- El archivo se escribe con permisos de solo lectura para el proceso que no sea el auditor.
- No se registran prompts completos ni contenido de archivos; solo identificadores y argumentos redactados.
- El log no se envía fuera del host.

## Pruebas

| Prueba | Resultado esperado |
|---|---|
| 100 tool calls seguidas | 100 entradas, cadena válida |
| Alterar el `result` de una entrada | La verificación falla en esa entrada y en la siguiente |
| Borrar una entrada intermedia | La verificación falla por `prev_hash` |
| Insertar una entrada al final con hash recalculado | La verificación falla si no se recalculó toda la cadena |
| Tool call con secreto en los argumentos | El log muestra `[REDACTED:...]`, nunca el valor |
