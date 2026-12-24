#!/usr/bin/env bash
# Builds the 3D game (island/) into the site build, served at /skybound/.
# island/ keeps its own lockfile because its toolchain differs from the workspaces.
# With --install it only makes sure the game's packages are there: the site's codex reads the game's source.
set -euo pipefail
cd "$(dirname "$0")/../island"
[ -d node_modules ] || npm ci --no-workspaces --no-audit --no-fund
[ "${1:-}" = "--install" ] && exit 0
npx tsc --noEmit
npx vite build --outDir ../frontend/dist/skybound --emptyOutDir
