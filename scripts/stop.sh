#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PIDS_DIR="$ROOT/.runtime/pids"

if [ ! -d "$PIDS_DIR" ]; then
  echo "[stop] no existe directorio .runtime/pids; nada que detener."
  exit 0
fi

shopt -s nullglob
PID_FILES=("$PIDS_DIR"/*.pid)

if [ "${#PID_FILES[@]}" -eq 0 ]; then
  echo "[stop] no hay archivos PID registrados."
  exit 0
fi

is_pid_running() {
  local pid="$1"
  if ! kill -0 "$pid" 2>/dev/null; then
    return 1
  fi
  if [ -r "/proc/${pid}/status" ]; then
    local state
    state="$(awk '/^State:/ {print $2; exit}' "/proc/${pid}/status" 2>/dev/null || true)"
    if [ "$state" = "Z" ] || [ "$state" = "X" ]; then
      return 1
    fi
  fi
  return 0
}

for pid_file in "${PID_FILES[@]}"; do
  name="$(basename "$pid_file" .pid)"
  pid="$(tr -d '[:space:]' < "$pid_file" || true)"

  if ! [[ "$pid" =~ ^[0-9]+$ ]]; then
    echo "[stop] archivo PID inválido para ${name}; eliminando registro."
    rm -f "$pid_file"
    continue
  fi

  if ! is_pid_running "$pid"; then
    echo "[stop] ${name} (PID ${pid}) ya no está en ejecución; limpiando registro."
    rm -f "$pid_file"
    continue
  fi

  if [ ! -r "/proc/${pid}/cmdline" ]; then
    echo "[stop] aviso: no se puede leer /proc/${pid}/cmdline para ${name}; no se enviará señal." >&2
    rm -f "$pid_file"
    continue
  fi

  cmdline="$(tr '\0' ' ' < "/proc/${pid}/cmdline" 2>/dev/null || true)"
  if [[ "$cmdline" != *"llama-server"* && "$cmdline" != *"packages/web"* ]]; then
    echo "[stop] aviso: PID ${pid} (${name}) no pertenece a llama-server ni packages/web; omitiendo por seguridad." >&2
    rm -f "$pid_file"
    continue
  fi

  echo "[stop] enviando SIGTERM a ${name} (PID ${pid})..."
  kill -TERM "$pid" 2>/dev/null || true

  stopped=0
  for _ in $(seq 1 50); do
    if ! is_pid_running "$pid"; then
      stopped=1
      break
    fi
    sleep 0.2
  done

  if [ "$stopped" -eq 1 ]; then
    echo "[stop] ${name} (PID ${pid}) detenido correctamente."
  else
    echo "[stop] aviso: ${name} (PID ${pid}) no terminó dentro de 10 s tras SIGTERM." >&2
  fi

  rm -f "$pid_file"
done
