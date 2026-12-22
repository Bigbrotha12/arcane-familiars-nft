# Agent Conventions for Arcane Familiars

## Branching & Merge Workflow

Single-integration-branch flow. All work merges into **`staging`** first, and
`staging` ships to `master`. Both branches are pushed to the remote.

1. **No direct commits to `master`.** `master` advances only by merging
   `staging`. Feature branches never touch `master`.

2. **Branch naming (local feature branches):**
   - `feature/<short-description>` — new features (e.g., `feature/phaser-battle-system`)
   - `fix/<short-description>` — bug fixes
   - `refactor/<short-description>` — refactoring
   - `step-<N>-<M>` — phased implementation steps (e.g., `step-2-1`)

3. **Feature → staging → master flow:**
   - Refresh local `staging` from the remote first:
     `git checkout staging && git pull origin staging`.
   - Create a local feature branch from the latest `staging`
     (`git checkout -b <branch> staging`).
   - Make changes with clear, atomic commits on the feature branch.
   - Verify before merging (tests / type-check / lint green).
   - Merge the feature branch into local `staging`
     (`git checkout staging && git merge <branch>`).
   - **Feature branches are local-only — never pushed upstream.**
   - **Only `staging` and `master` are pushed to the remote**
     (`git push origin staging`, `git push origin master`).
   - To ship, merge `staging` into `master` locally and push `master`. A PR is
     optional. A push to `master` deploys staging, then production
     (`.github/workflows/deploy.yml`).

4. **The agent runs `git push` and `gh` itself.** SSH access to GitHub and the
   `gh` login both work on this machine. Commands that need any other login,
   such as `wrangler deploy`, are the user's to run.

## Project Structure

```
/
├── backend/         # Cloudflare Worker
├── docs/            # Plans, decisions, reference
├── frontend/        # React SPA
├── game/            # web-based 2d game (classic 2D game)
├── island/          # Three.js 3D game (Skybound Meadow), own lockfile, built by scripts/build-island.sh into the site at /skybound/
├── packages/        # game-logic, shared by backend and game
├── scripts/         # Sprite and audio asset helpers
└── AGENTS.md        # This file — agent conventions
```

Accounts use email/password auth; the game is a standalone web game.

## Design System

Always read DESIGN.md before making any visual or UI decisions.
All font choices, colors, spacing, and aesthetic direction are defined there.
Do not deviate without explicit user approval.
In QA mode, flag any code that doesn't match DESIGN.md.

## Game Assets

Game art (backgrounds, portraits, sprites, effects, icons) may be either
generated or **sourced from the internet under a permissive licence**.

- **Allowed licences: CC0 1.0 and CC-BY (3.0 or 4.0) only.** No CC-BY-SA, no
  CC-NC, no "free for personal use", no unclear or missing licence, and no
  packs that forbid redistribution (images are committed to this repo).
- **Record every sourced file** in `docs/assets/CREDITS.md`: path in the repo,
  title, author, source page URL, licence, and any changes made (crop, resize,
  recolour). Keep a copy of the licence text under
  `game/public/assets/licenses/`.
- **CC-BY needs visible credit.** CC-BY items must also appear on the in-app
  `/credits` page (linked from the footer).
- **Keep styles consistent.** Familiar portraits should come from one source
  or a small set of visually matching sources; never mix pixel art with
  painted art in the same asset family. Match the existing size specs
  (portrait 256×256 transparent PNG, room 768×576, battle chamber 800×600,
  effect sheets 96×96 frames in one row).
- Audio is fetched by a script rather than committed, and has its own source
  list; see `docs/AUDIO-PIPELINE.md`.
