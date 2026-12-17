#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [ -f "$ROOT/scripts/env.sh" ]; then
  # shellcheck disable=SC1091
  source "$ROOT/scripts/env.sh"
fi

REQUESTED_MODE="auto"
SPARK_HOST="${SPARK_HOST:-dgx-spark}"
SPARK_REPO_DIR="${SPARK_REPO_DIR:-~/devsecops-local}"
LOCAL_LLM_MODEL="${LLM_MODEL:-$HOME/models/hermes-qa-security-reviewer-qwen3.5-4b/hermes-qa-security-reviewer-qwen3.5-4b-Q5_K_M.gguf}"
LOCAL_LLAMA_SERVER="${LLAMA_SERVER:-$HOME/llama.cpp/build/bin/llama-server}"
APP_URL="http://127.0.0.1:8091"

local_spark_ready() {
  [ -f "$LOCAL_LLM_MODEL" ] && [ -x "$LOCAL_LLAMA_SERVER" ]
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --spark)
      REQUESTED_MODE="spark"
      shift
      ;;
    --mock)
      REQUESTED_MODE="mock"
      shift
      ;;
    -h|--help)
      echo "Uso: $0 [--spark | --mock]"
      exit 0
      ;;
    *)
      echo "Error: argumento desconocido: $1" >&2
      exit 1
      ;;
  esac
done

ACTIVE_MODE=""
TUNNEL_PID=""
CLEANED_UP=0

open_browser() {
  if [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ] && command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$APP_URL" >/dev/null 2>&1 &
  fi
}

cleanup() {
  if [ "$CLEANED_UP" -eq 1 ]; then
    return
  fi
  CLEANED_UP=1

  echo ""
  echo "[launch] deteniendo DevSecOps Local (modo=${ACTIVE_MODE:-none})..."

  if [ "$ACTIVE_MODE" = "remote-spark" ]; then
    if [ -n "$TUNNEL_PID" ] && kill -0 "$TUNNEL_PID" 2>/dev/null; then
      kill -TERM "$TUNNEL_PID" 2>/dev/null || true
      wait "$TUNNEL_PID" 2>/dev/null || true
    fi
    ssh -o BatchMode=yes -o ConnectTimeout=5 "$SPARK_HOST" "cd ${SPARK_REPO_DIR} && ./scripts/stop.sh" || true
  elif [ "$ACTIVE_MODE" = "local-spark" ] || [ "$ACTIVE_MODE" = "mock" ]; then
    "$ROOT/scripts/stop.sh" || true
  fi
}

trap cleanup EXIT INT TERM

if [ "$REQUESTED_MODE" = "mock" ]; then
  ACTIVE_MODE="mock"
elif [ "$REQUESTED_MODE" = "spark" ]; then
  if local_spark_ready; then
    ACTIVE_MODE="local-spark"
  else
    if ! ssh -o BatchMode=yes -o ConnectTimeout=4 "$SPARK_HOST" true >/dev/null 2>&1; then
      echo "Error: --spark solicitado, pero no hay modelos locales ni conectividad SSH con ${SPARK_HOST}." >&2
      exit 1
    fi
    ACTIVE_MODE="remote-spark"
  fi
else
  # Detección automática: DGX Spark local -> túnel SSH a DGX Spark -> fallback mock offline.
  if local_spark_ready; then
    ACTIVE_MODE="local-spark"
  elif ssh -o BatchMode=yes -o ConnectTimeout=4 "$SPARK_HOST" true >/dev/null 2>&1; then
    ACTIVE_MODE="remote-spark"
  else
    ACTIVE_MODE="mock"
  fi
fi

case "$ACTIVE_MODE" in
  local-spark)
    echo "[launch] entorno DGX Spark local detectado. Iniciando pila completa..."
    "$ROOT/scripts/start.sh" --spark
    ;;
  remote-spark)
    echo "[launch] conectividad con ${SPARK_HOST} verificada. Iniciando pila remota..."
    ssh "$SPARK_HOST" "cd ${SPARK_REPO_DIR} && ./scripts/start.sh --spark"
    echo "[launch] abriendo túnel SSH endurecido hacia 127.0.0.1:8091..."
    ssh -N \
      -o ExitOnForwardFailure=yes \
      -o ServerAliveInterval=30 \
      -o ServerAliveCountMax=3 \
      -L 127.0.0.1:8091:127.0.0.1:8091 \
      "$SPARK_HOST" &
    TUNNEL_PID=$!
    echo "[launch] verificando salud a través del túnel local..."
    node "$ROOT/scripts/health.mjs" --mode mock --timeout-ms 30000
    ;;
  mock)
    echo "[launch] iniciando modo offline simulado (--mock)..."
    "$ROOT/scripts/start.sh" --mock
    ;;
esac

open_browser

echo ""
echo "================================================================"
echo " DevSecOps Local en ejecución (${ACTIVE_MODE})"
echo " URL: ${APP_URL}"
echo " Presiona Enter o Ctrl-C en esta terminal para detener el sistema."
echo "================================================================"

if [ -t 0 ]; then
  read -r _ || true
else
  # Sin terminal interactivo: esperar señal SIGINT/SIGTERM.
  while true; do
    sleep 60
  done
fi
