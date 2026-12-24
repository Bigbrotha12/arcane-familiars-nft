#!/bin/sh
# Sculpts and paints one detailed creature. Run in island/: scripts/sculpt/build.sh foxfire [draft]
# Needs the Blender flatpak and Python with Pillow. Build one at a time: a full build uses four cores.
set -e
flatpak run --filesystem="$PWD" org.blender.Blender -b --factory-startup --python "$PWD/scripts/sculpt/$1.py" -- $2 2>&1 | grep -v "^Read\|^Blender\|^$"
mkdir -p public/creatures/detailed
cp ".cache/hi/out/$1.json" ".cache/hi/out/$1.bin" public/creatures/detailed/
python3 -I -c "
from PIL import Image
Image.open('.cache/hi/out/$1.png').save('public/creatures/detailed/$1.webp', quality=92, alpha_quality=90, method=5, exact=True)"
ls -l public/creatures/detailed/$1.*
