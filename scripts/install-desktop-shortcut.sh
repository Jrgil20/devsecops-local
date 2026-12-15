#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CUSTOM_DIR=""

while [ "$#" -gt 0 ]; do
  case "$1" in
    --dir)
      shift
      CUSTOM_DIR="${1:-}"
      if [ -z "$CUSTOM_DIR" ]; then
        echo "Error: falta la ruta para --dir" >&2
        exit 1
      fi
      shift
      ;;
    -h|--help)
      echo "Uso: $0 [--dir <ruta_destino>]"
      exit 0
      ;;
    *)
      echo "Error: argumento desconocido: $1" >&2
      exit 1
      ;;
  esac
done

TARGET_DIRS=()
if [ -n "$CUSTOM_DIR" ]; then
  mkdir -p "$CUSTOM_DIR"
  TARGET_DIRS+=("$CUSTOM_DIR")
else
  if [ -d "$HOME/Desktop" ]; then
    TARGET_DIRS+=("$HOME/Desktop")
  fi
  if [ -d "$HOME/Escritorio" ]; then
    TARGET_DIRS+=("$HOME/Escritorio")
  fi
  if [ "${#TARGET_DIRS[@]}" -eq 0 ]; then
    mkdir -p "$HOME/Desktop"
    TARGET_DIRS+=("$HOME/Desktop")
  fi
fi

write_desktop_file() {
  local target_dir="$1"
  local desktop_file="${target_dir}/DevSecOps-Local.desktop"

  cat > "$desktop_file" <<EOF
[Desktop Entry]
Version=1.0
Type=Application
Terminal=true
Name=DevSecOps Local
Comment=Asistente DevSecOps 100% Local (DGX Spark / Mock)
Exec=${REPO_ROOT}/scripts/launch-demo.sh
Path=${REPO_ROOT}
Icon=security-high
Categories=Development;Security;
EOF

  chmod +x "$desktop_file"

  if command -v gio >/dev/null 2>&1; then
    gio set "$desktop_file" metadata::trusted true >/dev/null 2>&1 || true
  fi

  echo "[desktop] acceso directo instalado en: ${desktop_file}"
}

for dir in "${TARGET_DIRS[@]}"; do
  write_desktop_file "$dir"
done
