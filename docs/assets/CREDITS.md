# Art credits

Sourced art follows the "Game Assets" policy in `AGENTS.md`: CC0 or CC-BY
only, one row per source, and every CC-BY work also listed on the in-app
`/credits` page (`frontend/src/components/legal/Credits.tsx`). Licence texts
go in `docs/assets/licenses/`.

## Skybound Meadow (3D game, `island/`)

Code, 3D models, world, effects, music composition and sound effects were made
for this game. No outside artwork is used.

How the pictures were made (checked 2026-12-28 for commercial use):

- Portraits: renders of our own 3D models, or made with Qwen-Image-Edit 2511
  (Apache 2.0) and cut out with BiRefNet (MIT). Both licences allow commercial
  use. The first portraits, from DreamShaper XL, were replaced by renders because
  the terms of that model's Turbo version are unclear for commercial use.
- Card and ending pictures, and the pictures on the website: recorded in the game.
- Only add pictures from models whose licence allows commercial use.

| Component | Title | Author | Source | Licence | Use |
| --- | --- | --- | --- | --- | --- |
| `island/` renderer | three.js | three.js authors | https://threejs.org | MIT | 3D rendering |
| QR codes for saves | qr | Paul Miller | https://github.com/paulmillr/qr | MIT | Writes and reads the QR code in a save picture |
| Music rendering | FluidR3 GM soundfont | Frank Wen | https://github.com/pianobooster/fluid-soundfont | MIT | Rendered the Skybound Meadow music |
| Fonts | Fredoka, DM Sans, JetBrains Mono | their respective authors | https://fonts.google.com/ | SIL Open Font License 1.1 | Game and site typefaces |
