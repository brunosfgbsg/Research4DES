#!/usr/bin/env bash
# Gera release/Research4DES-vX.Y.Z.zip com o código da versão e a app compilada (dist/).
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./package.json').version")
NAME="Research4DES-v${VERSION}"
OUT="release/${NAME}"
rm -rf "$OUT" "release/${NAME}.zip"
mkdir -p "$OUT"
git archive --format=tar HEAD | tar -x -C "$OUT"
npm run build >/dev/null
cp -R dist "$OUT/app"
(cd release && zip -qr "${NAME}.zip" "${NAME}")
rm -rf "$OUT"
echo "release/${NAME}.zip"
