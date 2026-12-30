#!/usr/bin/env bash
# Build dist/amo/cirropane-firefox-v<version>[-$XPI_SUFFIX].xpi and its .sha256.
# File order, timestamps, and permissions are fixed so identical sources produce identical bytes.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

VERSION="$(python3 -c "import json; print(json.load(open('manifest.json'))['version'])")"
OUT_DIR="${OUT_DIR:-$ROOT_DIR/dist/amo}"
XPI_NAME="cirropane-firefox-v${VERSION}${XPI_SUFFIX:+-$XPI_SUFFIX}.xpi"
XPI_PATH="$OUT_DIR/$XPI_NAME"

STAGE_DIR="$(mktemp -d)"
trap 'rm -rf "$STAGE_DIR"' EXIT

mkdir -p "$OUT_DIR" "$STAGE_DIR/assets"
rm -f "$XPI_PATH" "${XPI_PATH}.sha256"

cp manifest.json LICENSE "$STAGE_DIR/"
cp -R assets/icons assets/themes "$STAGE_DIR/assets/"
cp -R src "$STAGE_DIR/"

# Ship only allowed runtime file types (no .DS_Store, caches, or editor leftovers).
find "$STAGE_DIR" -type f ! -name manifest.json ! -name LICENSE \
  ! -name '*.js' ! -name '*.html' ! -name '*.css' ! -name '*.png' -delete

export TZ=UTC LC_ALL=C
find "$STAGE_DIR" -type f -exec chmod 644 {} + -exec touch -t 202601010000 {} +
(cd "$STAGE_DIR" && find . -type f | sed 's|^\./||' | sort | zip -q -X -D "$XPI_PATH" -@)

(cd "$OUT_DIR" && shasum -a 256 "$XPI_NAME" > "${XPI_NAME}.sha256")
echo "Packaged: dist/amo/$XPI_NAME"
cat "${XPI_PATH}.sha256"
