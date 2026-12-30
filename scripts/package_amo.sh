#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

VERSION="$(python3 -c "import json; print(json.load(open('manifest.json'))['version'])")"
OUT_DIR="$ROOT_DIR/dist/amo"
XPI_NAME="cirropane-firefox-v${VERSION}.xpi"
XPI_PATH="$OUT_DIR/$XPI_NAME"

mkdir -p "$OUT_DIR"
rm -f "$XPI_PATH" "${XPI_PATH}.sha256"

zip -r -X "$XPI_PATH" \
  manifest.json \
  LICENSE \
  assets/icons \
  assets/themes \
  src \
  -x "*.DS_Store" "*/__pycache__/*" "*.pyc"

shasum -a 256 "$XPI_PATH" | awk -v name="$XPI_NAME" '{print $1 "  " name}' > "${XPI_PATH}.sha256"
echo "Packaged: $XPI_PATH"
cat "${XPI_PATH}.sha256"
