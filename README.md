# Arcane Familiars

A browser-based creature-collector game. Summon familiars, battle with turn-based combat, explore six regions, and grow your team — all from your browser.

> **Status:** Playable content-complete slice — 6 regions, 25 familiars, 26 abilities, 20 items, server-authoritative combat, party swapping, KO relay, shops, and familiar leveling. Email/password accounts keep saves across devices; guests can play without signing in.

## Project Structure

```
├── backend/           # Cloudflare Worker (Hono + D1) — game state, battles, dungeons
├── docs/              # Plans, architecture decisions
├── frontend/          # React SPA (Vite + SWC + Tailwind) — HUD + landing
├── game/              # Phaser 4 scenes (world map, exploration, battle) for the classic 2D game
├── island/            # Three.js 3D game (Skybound Meadow), own lockfile, built by scripts/build-island.sh into the site at /skybound/
└── packages/
    └── game-logic/    # Shared pure-TS engine: combat math, items, types (vitest)
```

## Tech Stack

### Frontend
- **React 18** with TypeScript
- **Vite** + SWC for fast builds
- **Tailwind CSS** with custom design tokens (see [DESIGN.md](./DESIGN.md))
- **React Router v6** for client-side routing
- Fonts: Fredoka (display), DM Sans (body), JetBrains Mono (data)

### Backend
- **Hono** on Cloudflare Workers (edge runtime)
- **Cloudflare D1** (SQLite) for persistent storage
- **TypeScript** with type-safe env bindings

### Game
- **Phaser 4** scenes embedded in the React app (`game/`), bridged via an event bus
- **`packages/game-logic`** — shared, dependency-free combat engine (damage math, status effects, items, turn resolution, progression) consumed by both backend and client; 150 vitest specs
- Server-authoritative battles: the client sends actions, the Worker resolves the full turn and returns a replayable result (ordered steps, canceled actions, forced swaps)
- HUD is React (Tailwind, DESIGN.md tokens) rendered in an 800×600 design-space stage scaled to the canvas

### Accounts & saves
Players can create an email/password account to keep progress across sessions and devices.
Guest play remains available, keyed by a browser-local anonymous ID. Passwords are stored as
salted PBKDF2 hashes; sessions are opaque HttpOnly cookies with a 30-day TTL, CSRF protection, and credential-scoped CORS.

## Getting Started

### Prerequisites
- Node.js 22+ (see `.nvmrc`)

### Install
```bash
npm install
```

### Audio assets
Audio files are intentionally not committed. After installing, fetch them once:

```bash
npm run audio:fetch   # requires curl, unzip, python3, and ffmpeg
npm run audio:check
```

See [docs/AUDIO-PIPELINE.md](./docs/AUDIO-PIPELINE.md) for sources, licenses, manual
fallback, and the deploy note.

### Run backend + frontend together (development)
```bash
npm run dev        # backend http://localhost:8787, frontend http://localhost:8080
```

The backend runs `wrangler dev` against a **local** D1 database — it never
touches production. To (re)create the local database with schema + seed data:

```bash
npm run db:setup  # applies migrations + seed to the local D1 (idempotent)
```

### Run individually
```bash
npm run backend:dev    # wrangler dev
npm run frontend:dev   # http://localhost:8080
```

### Run the 3D game (Skybound Meadow)
```bash
cd island && npm run dev    # http://localhost:5180
cd island && npm test
```
The site build runs `scripts/build-island.sh`, which builds `island/` into `frontend/dist/skybound/`.

## Game Mechanics

Players summon **familiars** — creatures with unique stats and abilities:

| Stat | Description |
|------|-------------|
| HP | Hit points |
| MP | Magic points |
| ATK | Attack power |
| DEF | Defense |
| ARC | Arcane power |
| SPD | Speed (decides turn order) |

Each familiar has an **affinity** (Light, Dark, Fire, Water, Earth, Wind), a **rarity** tier (common through legendary), and up to 4 **abilities** that affect combat.

### Implemented gameplay
- **Dungeon runs**: pick a party of 2, explore room graphs (minimap), treasure rooms, boss rooms
- **Turn-based combat**: speed-ordered sequential turns (faster familiar acts first; a KO'd-before-acting familiar loses its action), abilities with cooldowns and MP costs, status effects (buffs, debuffs, DoT/HoT), defend, flee
- **Party management**: swap the active familiar between rooms or mid-battle (once per turn, free); if the active familiar falls, the backup relays in automatically — defeat only when both are down
- **Items**: inventory drops and a world-map shop (potions, ethers, bombs, cures, buffs, revives, currency); consumption respects KO cancellation
- **Progression**: familiars earn XP and level up to 20, scaling their stats; non-boss victories can recruit the defeated species; regions unlock through boss clears
- **Shop**: spend gold on consumables from the world map
- **Push-your-luck loot**: items and gold found in a run are run loot, usable immediately but lost if the party is KO'd; exit or clear the boss to bank them

## Development Phases

| Phase | Scope | Status |
|-------|-------|--------|
| 1 — Foundation | Cleanup, backend scaffolding, Vite migration, CI | Done |
| 2 — Game Prototype | Phaser 4 engine, core game loop, dungeons, battles, items, party | Done |
| 3 — Accounts | Email/password registration, login, sessions, guest adoption | Implemented |
| 4 — MVP Polish | Landing, codex, onboarding, content art/audio | In progress |
| 5 — Launch | Production deploy, monitoring, final QA | Planned |

## CI

GitHub Actions runs lint, type-check, tests, and builds for the frontend, backend, and
`game-logic` on every push/PR to `master`. Merges to `master` additionally run the
staging-then-production deploy (`.github/workflows/deploy.yml`).

## Design

The design system prioritizes a warm, playful aesthetic — "cozy indie game meets Pokemon Center, not crypto exchange." See [DESIGN.md](./DESIGN.md) for tokens, typography, colors, and layout rules.

## License

Private — all rights reserved.
