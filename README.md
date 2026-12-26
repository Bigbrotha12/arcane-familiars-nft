# Arcane Familiars: Skybound Meadow

A free 3D action game for the browser. Lead three little familiars across floating islands, down into the
Crystal Caves and the lava of Ember Hollow, up to the frozen Frostpeak Summit, into the dark of the Shadow
Forest and down to the Sunken Archive, where the story ends. Mix their elements in quick fights and befriend the
wild ones. Plays with keyboard, gamepad or touch, no download or sign-up.

**Play:** https://arcane-familiars.pages.dev

## Project structure

```
├── frontend/   # Website: landing page, credits, legal pages (React, Vite, Tailwind)
├── island/     # The game (Three.js, TypeScript, Vite), own lockfile, served at /skybound/
├── docs/       # Asset credits
└── scripts/    # Site build, deploy check, sprite helpers
```

The codex at `/codex` takes its numbers from the game's source at build time (`island/src/codex/`), so building the site also installs the game's packages.

The site is static. Progress is saved in the player's browser, so there is no backend.

## Development

Requires Node.js 22+ (see `.nvmrc`).

```bash
npm install                                    # website
(cd island && npm install --no-workspaces)     # game

npm run game:dev         # game on http://localhost:5180
npm run dev              # website on http://localhost:8080
npm run game:test        # all game tests, including the balance simulations (over a minute)
npm run lint
npm run frontend:build   # website and game into frontend/dist
```

## Release

A push to `master` runs CI and publishes to Cloudflare Pages: staging first, then production
(`.github/workflows/deploy.yml`). See [AGENTS.md](./AGENTS.md) for the branch workflow and asset rules, and
[DESIGN.md](./DESIGN.md) for the design system.

## Credits and license

Third-party work is listed in [docs/assets/CREDITS.md](./docs/assets/CREDITS.md) and on the site's `/credits` page.
All other rights reserved.
