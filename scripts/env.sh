#!/usr/bin/env bash
# Adds the user-local Node toolchain to PATH.
# On the Spark the toolchain lives in .tools/node (installed without sudo).
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [ -d "$ROOT/.tools/node/bin" ]; then
  export PATH="$ROOT/.tools/node/bin:$PATH"
fi
