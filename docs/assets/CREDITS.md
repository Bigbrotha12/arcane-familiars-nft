# Art credits

Sourced art follows the "Game Assets" policy in `AGENTS.md`: CC0 or CC-BY
only, one row per source, and every CC-BY work also listed on the in-app
`/credits` page (`frontend/src/components/legal/Credits.tsx`). Licence texts
are in `game/public/assets/licenses/`. Licences were checked on each source
page on 2026-11-16.

## Skybound Meadow (3D game, `island/`)

Code, 3D models, world, effects, music composition and sound effects were made
for this game. Portraits are the original Arcane Familiars 2D game art (see the
classic game record below).

| Component | Title | Author | Source | Licence | Use |
| --- | --- | --- | --- | --- | --- |
| `island/` renderer | three.js | three.js authors | https://threejs.org | MIT | 3D rendering |
| Music rendering | FluidR3 GM soundfont | Frank Wen | https://github.com/pianobooster/fluid-soundfont | MIT | Rendered the Skybound Meadow music |
| Fonts | Fredoka, DM Sans, JetBrains Mono | their respective authors | https://fonts.google.com/ | SIL Open Font License 1.1 | Game and site typefaces |

## Classic 2D game

Art not listed here (areas 1–3, the original familiars, items, the light /
water / fire effects) was generated for this project.

| Repo path(s) (under `game/public/assets/`) | Title | Author | Source | Licence | Changes |
| --- | --- | --- | --- | --- | --- |
| `rooms/ember-hollow/room-01..03.png`, `battle_bg/battle_bg_ember_titan.png` | Fire Rpg background | Ironthunder | https://opengameart.org/content/fire-rpg-background | CC-BY 4.0 | Cropped to 4:3, resized, colour-graded, glow/vignette added; room-03 mirrored |
| `rooms/sunken-archive/room-01.png`, `rooms/sunken-archive/room-03.png` | Blue Ocean Rpg background | Ironthunder | https://opengameart.org/content/blue-ocean-rpg-background | CC-BY 4.0 | Cropped, resized, teal grade, vignette; room-03 mirrored |
| `rooms/sunken-archive/room-02.png`, `battle_bg/battle_bg_archive_keeper.png` | Temple background | Ironthunder | https://opengameart.org/content/temple-background | CC-BY 4.0 | Cropped, resized, teal or gold grade, vignette |
| `battle_bg/battle_bg_meadow_guardian.png` | Forest scene | Ironthunder | https://opengameart.org/content/forest-scene | CC-BY 4.0 | Cropped, resized, warm grade, glow, vignette |
| `rooms/frostpeak-summit/room-01..03.png`, `battle_bg/battle_bg_frost_queen.png` | Oil painting landscapes (`coldmountain.png`) | JAP | https://opengameart.org/content/oil-painting-landscapes | CC0 | Cropped, resized, cold grade, vignette; room-03 mirrored; chamber darkened |
| `sprites/effects/effect_cast_earth.png` | Earth Impact - Magic Effect | Cethiel | https://opengameart.org/content/earth-impact-magic-effect | CC0 | Frames 11–20 only, brightened, brown grade, packed into a 96×96 strip |
| `sprites/effects/effect_cast_wind.png`, `sprites/effects/effect_cast_dark.png` | Lots of game effects (`Effect36.png`, `Effect51.png`) | Soluna Software | https://opengameart.org/content/lots-of-game-effects | CC0 | Re-tinted; wind given a grow-and-fade; packed into 96×96 strips |

Audio credits are in `docs/AUDIO-PIPELINE.md` and
`game/public/assets/audio/SOURCE.txt`.
