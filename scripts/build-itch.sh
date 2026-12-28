#!/usr/bin/env bash
# Builds the itch.io edition of the game (island/): the first journey only, zipped for the upload form.
# Usage: build-itch.sh   ->  island/dist/itch/ and island/dist/arcane-familiars-itch.zip
set -euo pipefail
bash "$(dirname "$0")/build-island.sh" --install
cd "$(dirname "$0")/../island"
npx tsc --noEmit
VITE_EDITION=itch npx vite build --outDir dist/itch --emptyOutDir
rm -f dist/arcane-familiars-itch.zip
(cd dist/itch && zip -qr ../arcane-familiars-itch.zip .)
# itch.io refuses more than 1,000 files, 500 MB in all or 200 MB in one file.
files="$(find dist/itch -type f | wc -l)"
mb="$(du -sm dist/itch | cut -f1)"
echo "$files files, $mb MB unpacked, $(du -m dist/arcane-familiars-itch.zip | cut -f1) MB zipped"
[ "$files" -le 1000 ] && [ "$mb" -le 500 ] || { echo "too big for itch.io" >&2; exit 1; }
