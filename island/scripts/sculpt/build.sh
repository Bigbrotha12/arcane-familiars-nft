#!/bin/sh
# Sculpts and paints one creature: the detailed version for the codex and the light one for the game.
# Run in island/: scripts/sculpt/build.sh foxfire [draft|game]   (draft: rough, codex only; game: light one only)
# Needs the Blender flatpak and Python with Pillow. Build one at a time. Blender gets at most 3 GB and three cores (MEMORY, CPU).
set -e
log=$(mktemp)
trap 'rm -f "$log"' EXIT
nice -n 15 flatpak run --filesystem="$PWD" org.blender.Blender -b --factory-startup --python "$PWD/scripts/sculpt/$1.py" -- $2 >"$log" 2>&1 &
app=$!
# Flatpak moves the app into a scope of its own, so the limits go on that. No limits, no build.
scope=
for _ in $(seq 50); do
  scope=$(sed -n 's|.*/\(app-flatpak-org.blender.Blender-[0-9]*\.scope\)$|\1|p' "/proc/$app/cgroup" 2>/dev/null || true)
  [ -n "$scope" ] && break
  sleep 0.1
done
if [ -z "$scope" ] || ! systemctl --user set-property --runtime "$scope" MemoryMax="${MEMORY:-3G}" MemorySwapMax=0 CPUQuota="${CPU:-300%}"; then
  kill "$app" 2>/dev/null || true
  echo "could not limit Blender, stopped" >&2
  exit 1
fi
status=0
wait "$app" || status=$?
grep -v "^Read\|^Blender\|^$" "$log" || true
[ "$status" = 0 ] || { echo "Blender failed ($status)" >&2; exit "$status"; }
publish() { # from, to, quality
  mkdir -p "public/creatures/$2"
  cp "$1/$id.json" "$1/$id.bin" "public/creatures/$2/"
  python3 -I -c "
from PIL import Image
Image.open('$1/$id.png').save('public/creatures/$2/$id.webp', quality=$3, alpha_quality=90, method=5, exact=True)"
  ls -l "public/creatures/$2/$id".*
}
id=$1
[ "$2" = game ] || publish .cache/hi/out detailed 92
[ "$2" = draft ] || publish .cache/hi/out/game game 88
