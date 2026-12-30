#!/usr/bin/env bash
# Fetch pinned llama.cpp source for the Android offline-AI native build.
# Usage (from anywhere):  bash scripts/fetch-llama.sh
# Result: android/llama.cpp at tag b13815 (shallow). Not committed to git.
set -euo pipefail

LLAMA_TAG="b13815"
LLAMA_REPO="https://github.com/ggml-org/llama.cpp.git"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEST="$SCRIPT_DIR/../android/llama.cpp"

if [ -f "$DEST/include/llama.h" ]; then
  if git -C "$DEST" describe --tags --exact-match >/dev/null 2>&1 \
     && [ "$(git -C "$DEST" describe --tags --exact-match)" = "$LLAMA_TAG" ]; then
    echo "llama.cpp $LLAMA_TAG already present at $DEST"
    exit 0
  fi
  echo "Existing $DEST is not tag $LLAMA_TAG; replacing it."
  rm -rf "$DEST"
fi

echo "Cloning llama.cpp $LLAMA_TAG (shallow) into $DEST ..."
git clone --depth 1 --branch "$LLAMA_TAG" "$LLAMA_REPO" "$DEST"
test -f "$DEST/include/llama.h"
echo "OK: llama.cpp $LLAMA_TAG ready."
