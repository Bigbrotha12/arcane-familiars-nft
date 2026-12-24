# Arcane Familiars: Skybound Meadow

A browser 3D action game: three familiars, elemental swap reactions, taming, and four stages that each end
by freeing a guardian: Skybound Meadow, Crystal Caves, Ember Hollow and Frostpeak Summit.

    npm install --no-workspaces
    npm run dev       # http://localhost:5180
    npm test
    npm run build     # static site in dist/, host it anywhere

Plays with keyboard, gamepad or touch. Keyboard: WASD move, J attack, K/L abilities, Space dodge, I or Tab swap,
hold F to tame, Esc pause. Aim is a pause-menu setting: Auto, Manual (attacks go where you face) or Mouse. All keys: `docs/KEYS.md`.

Tamed familiars fight for you: Fernhop pounces on your target, Zephyr Pip shoots from range,
and Honeyguard draws enemies onto its slam. The caves add Driftshell, Geodig and Pingwing,
Ember Hollow adds Foxfire, Basaltusk and Kettletoad, and Frostpeak Summit adds Glinthare, Hushowl and Mammoss. Taming a creature or clearing an islet brings
fallen familiars back. Crystals are collected by walking near them: heal crystals when a
standing familiar is hurt, and cooldown crystals when an ability is cooling down.

Taming a creature once also makes it playable: pick any three familiars before a run.

Design: `docs/SPEC.md`. Stages: `docs/STAGES.md`. Audio: `docs/AUDIO.md`. Credits: `public/CREDITS.txt`.

- `npm run bake:creatures` / `npm run bake:audio` regenerate `public/creatures` and `public/audio`.
- `index.html?autoplay=1&skip=0..4&seed=n&team=a,b,c&stage=meadow|caves|ember|frost` lets the bot play from a given islet.
- `scripts/playthrough.mjs` and `scripts/film.mjs` drive a real browser for checks
  (set `PLAYWRIGHT_DIR` to an installed Playwright).
