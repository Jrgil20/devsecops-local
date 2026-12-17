#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# Cargar toolchain Node 22 local en Spark si existe.
if [ -f "$ROOT/scripts/env.sh" ]; then
  # shellcheck disable=SC1091
  source "$ROOT/scripts/env.sh"
fi

# Rutas verificadas en DGX Spark (sobrescribibles por variables de entorno).
LLAMA_SERVER="${LLAMA_SERVER:-$HOME/llama.cpp/build/bin/llama-server}"
BGE_MODEL="${BGE_MODEL:-$HOME/devsecops-local/models/bge-m3/bge-m3-f16.gguf}"
LLM_MODEL="${LLM_MODEL:-$HOME/models/hermes-qa-security-reviewer-qwen3.5-4b/hermes-qa-security-reviewer-qwen3.5-4b-Q5_K_M.gguf}"
VLM_MODEL="${VLM_MODEL:-$HOME/models/gemma-3-4b-it-GGUF/gemma-3-4b-it-Q8_0.gguf}"
VLM_MMPROJ="${VLM_MMPROJ:-$HOME/models/gemma-3-4b-it-GGUF/mmproj-model-f16.gguf}"
RERANKER_MODEL="${RERANKER_MODEL:-$HOME/models/reranker/bge-reranker-v2-m3-Q4_K_M.gguf}"
ROUTER_MODEL="${ROUTER_MODEL:-$HOME/models/qwen3.5-9b/Qwen3.5-9B-Q4_K_M.gguf}"

MODE=""
TIMEOUT_MS="${TIMEOUT_MS:-180000}"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --mock)
      MODE="mock"
      shift
      ;;
    --spark)
      MODE="spark"
      shift
      ;;
    --timeout-ms)
      shift
      TIMEOUT_MS="${1:-}"
      if [ -z "$TIMEOUT_MS" ]; then
        echo "Error: falta valor para --timeout-ms" >&2
        exit 1
      fi
      shift
      ;;
    -h|--help)
      echo "Uso: $0 [--mock | --spark] [--timeout-ms <ms>]"
      exit 0
      ;;
    *)
      echo "Error: argumento desconocido: $1" >&2
      exit 1
      ;;
  esac
done

if [ -z "$MODE" ]; then
  if [ -f "$LLM_MODEL" ] && [ -x "$LLAMA_SERVER" ]; then
    MODE="spark"
  else
    MODE="mock"
  fi
fi

WEB_CLI="$ROOT/packages/web/dist/cli.js"
if [ ! -f "$WEB_CLI" ]; then
  echo "Error: no se encontró $WEB_CLI. Ejecuta 'pnpm build' primero." >&2
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Error: 'node' no está disponible en PATH." >&2
  exit 1
fi

if ! command -v ss >/dev/null 2>&1; then
  echo "Error: 'ss' no está disponible para la verificación de puertos." >&2
  exit 1
fi

if [ "$MODE" = "spark" ]; then
  REQUIRED_PORTS=(8087 8088 8089 8091 8092 8093)
  if [ ! -x "$LLAMA_SERVER" ]; then
    echo "Error: llama-server no encontrado o no ejecutable en $LLAMA_SERVER" >&2
    exit 1
  fi
  for model_path in "$BGE_MODEL" "$LLM_MODEL" "$VLM_MODEL" "$VLM_MMPROJ" "$RERANKER_MODEL" "$ROUTER_MODEL"; do
    if [ ! -f "$model_path" ]; then
      echo "Error: modelo requerido no encontrado en $model_path" >&2
      exit 1
    fi
  done
else
  REQUIRED_PORTS=(8091)
fi

# Preflight: verificar que ningún puerto requerido esté ocupado (nunca matar procesos ajenos).
SS_OUT="$(ss -ltn)"
OCCUPIED=()
for port in "${REQUIRED_PORTS[@]}"; do
  if printf '%s\n' "$SS_OUT" | awk '{print $4}' | grep -Eq "(:|\\])${port}$"; then
    OCCUPIED+=("$port")
  fi
done

if [ "${#OCCUPIED[@]}" -gt 0 ]; then
  echo "Error: puerto(s) ya en uso: ${OCCUPIED[*]}. Detén los servicios existentes (o ejecuta ./scripts/stop.sh) antes de iniciar; este script nunca finaliza procesos ajenos." >&2
  exit 1
fi

PIDS_DIR="$ROOT/.runtime/pids"
LOGS_DIR="$ROOT/.runtime/logs"
AUDIT_FILE="$ROOT/.runtime/audit.jsonl"
mkdir -p "$PIDS_DIR" "$LOGS_DIR"

START_MS="$(date +%s%3N)"

start_bg() {
  local name="$1"
  shift
  nohup "$@" > "$LOGS_DIR/${name}.log" 2>&1 < /dev/null &
  local pid=$!
  printf '%s\n' "$pid" > "$PIDS_DIR/${name}.pid"
  echo "[start] iniciado ${name} (PID ${pid}, log: .runtime/logs/${name}.log)"
}

if [ "$MODE" = "spark" ]; then
  echo "[start] iniciando pila completa DGX Spark (solo 127.0.0.1)..."
  start_bg "embeddings" "$LLAMA_SERVER" \
    --host 127.0.0.1 --port 8089 \
    -m "$BGE_MODEL" \
    --embeddings

  start_bg "llm" "$LLAMA_SERVER" \
    --host 127.0.0.1 --port 8087 \
    -m "$LLM_MODEL" \
    --jinja --chat-template-kwargs '{"enable_thinking":false}' \
    -c 32768 -np 1 -ngl 99

  start_bg "vlm" "$LLAMA_SERVER" \
    --host 127.0.0.1 --port 8088 \
    -m "$VLM_MODEL" \
    --mmproj "$VLM_MMPROJ" \
    -c 8192 -ngl 99

  start_bg "reranker" "$LLAMA_SERVER" \
    --host 127.0.0.1 --port 8092 \
    -m "$RERANKER_MODEL" \
    --reranking -c 2048 -b 2048 -ub 2048

  start_bg "router" "$LLAMA_SERVER" \
    --host 127.0.0.1 --port 8093 \
    -m "$ROUTER_MODEL" \
    -c 8192 -ngl 99 --jinja \
    --chat-template-kwargs '{"enable_thinking":false}'

  start_bg "web" node "$WEB_CLI" \
    --host 127.0.0.1 --port 8091 \
    --workspace "$ROOT" \
    --llm-url http://127.0.0.1:8087 \
    --vlm-url http://127.0.0.1:8088 \
    --embeddings-url http://127.0.0.1:8089 \
    --reranker-url http://127.0.0.1:8092 \
    --router-url http://127.0.0.1:8093 \
    --retriever fused \
    --audit-file "$AUDIT_FILE"
else
  echo "[start] iniciando DevSecOps Local en modo mock (solo 127.0.0.1)..."
  start_bg "web" node "$WEB_CLI" \
    --mock \
    --host 127.0.0.1 --port 8091 \
    --workspace "$ROOT" \
    --audit-file "$AUDIT_FILE"
fi

echo "[start] esperando verificación de salud (timeout=${TIMEOUT_MS}ms)..."
if ! node "$ROOT/scripts/health.mjs" --mode "$MODE" --timeout-ms "$TIMEOUT_MS"; then
  echo "Error: la verificación de salud falló. Deteniendo procesos iniciados..." >&2
  "$ROOT/scripts/stop.sh" || true
  exit 1
fi

END_MS="$(date +%s%3N)"
ELAPSED_S="$(awk "BEGIN { printf \"%.2f\", ($END_MS - $START_MS) / 1000 }")"

echo "[start] DevSecOps Local listo (modo=${MODE}, arranque=${ELAPSED_S}s, RNF-009)"
echo "[start] Interfaz web disponible en: http://127.0.0.1:8091"
