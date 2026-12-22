# Skybound Meadow: spec

A 10 minute, browser-played, real-time 3D action game. Three cute elemental familiars fight across floating
islets, tame blighted wild creatures and free the Meadow Guardian. Three.js, TypeScript, no other runtime
dependency. `src/core/contracts.ts` holds the interfaces between modules and is frozen: do not edit it.

## Quality bar
It must look like a polished indie game, not a tech demo: saturated painterly toon shading, thick clean
dark-indigo outlines on creatures, chunky rounded shapes, warm key light with cool violet shadows, everything gently
moving. Never ship bare primitives, default grey materials, flat untextured ground or square particles.
Always look at your own screenshots and iterate until they hold up.

## Palette
Ink #1E1B4B, violet #7C5CFC, cream #FFF8F0, teal #2DD4BF, pink #F472B6, gold #FBBF24.
Grass #7BC950 lit, #2F8F6B shade, tips #D7F06B. Dirt #C98B5A. Rock #8E86B5 top, #5A4E8C under. Water #3BC9DB.
Sky top #4F7BE8, horizon #FFD9B8, clouds #FFF3EA lit and #C9B6F2 shade. Blight #7A4FB0.
Lights: sun #FFE2B0 from upper left, sky fill #A9B8FF, ground bounce #FFC9A0.
Fonts: Fredoka for headings, DM Sans for text, JetBrains Mono for numbers. Bundle woff2 files under public/fonts (OFL).

## Rules for all workers
- Own only the files your brief lists. Other workers edit neighbouring folders at the same time. Never run git
  commands that change state, never touch files outside `island/`, never add dependencies.
- A shared dev server already runs at http://localhost:5180 from this folder. Do not start another or stop it.
- Look at your work: `node scripts/shot.mjs <page>.html .cache/<name>.png --wait 2500 --eval "..."` renders on the
  real GPU, then open the PNG with your image viewing tool. Screenshots go in `.cache/`.
- `node_modules/.bin/tsc --noEmit` must have no errors in your files. TypeScript runs under node type stripping too:
  use `import type`, `.ts` extensions in relative imports, no enums, no constructor parameter properties.
- Allocation-free per-frame code: reuse vectors, use InstancedMesh or merged buffers. Budget for the whole game: 60 fps
  at 1080p on an integrated laptop GPU, under 250 draw calls, under 600k triangles.
- Comments only for non-obvious intent. No history, no TODOs.
- three r188: ColorManagement is on, renderer outputs sRGB. Use onBeforeCompile or ShaderMaterial (GLSL), not TSL.

## Game
Controls: WASD move, mouse aim, left click attack (hold to chain), Space dodge, Q and E abilities, 1/2/3 pick
familiar, Tab next, hold F tame, Esc pause. Gamepad: sticks, X attack, A dodge, LB/RB abilities, Y next, B tame.

Heroes (HP, move speed): 
- Cinder Kit, fire, 110, 7.6. Melee, three-hit claw combo, third hit lunges. Q Cinder Dash: flaming dash that ignites grass on its
  path and damages on contact. E Blaze Ring: windup 0.35 s then a ring of fire radius 5.
- Comet Pup, light, 130, 7.0. Melee bites that throw a short star shard 5 m. Q Comet Dive: leap up to 9 m to the cursor and slam, radius 3.5,
  electrifies puddles. E Star Guard: 2.5 s shield on the whole team that reflects projectiles.
- Ripple Drake, water, 95, 6.8. Ranged water bolts with light homing. Q Tide Rush: 10 m wave that pushes enemies and leaves puddles.
  E Healing Spring: 5 s pool radius 3.5 healing 7 HP per second to the hero inside and leaving water behind.
Swapping is instant, 4 s cooldown per familiar, gives 0.4 s invulnerability and an entry strike of its element (radius 3).
Benched familiars regenerate 1.5 HP per second. If one falls the next jumps in; the run is lost when all three are down.

Element marks: every hero hit marks the enemy with its element for 5 s. Hitting a marked enemy with a different element
consumes it: fire+water Steam Burst (area damage radius 4, enemies inside miss more and are slowed), water+light Prism Arc (chains to 4 enemies),
fire+light Solar Flare (heavy damage and stagger). Reactions are the main damage source, so swapping mid-combo is the skill.
Surfaces: fire spreads over grass and hurts enemies (heroes take a third), water leaves puddles, light on puddles
electrifies them, fire on puddles makes steam.

Enemies are blighted wild familiars (violet tint, glowing eyes). All attacks are telegraphed for at least 0.45 s.
- Fernhop: 55 HP, hops around, telegraphed pounce, circle radius 1.6.
- Zephyr Pip: 40 HP, keeps 8 m away, fires three wind darts; gusts fan flames. Blinks away when cornered.
- Honeyguard: 170 HP, slow, frontal armour halves damage, 110 degree slam cone and a charge that stuns it 2 s if it hits an edge or barrier.
At most two enemies commit to an attack at the same time; the others circle.
Taming: below 30% HP a wild familiar wavers (stunned 5 s once, then fights on). Hold F within 3 m for 1.1 s to purify it: the blight fades, it hops
happily, the team heals 12, and it becomes the assist (one slot, newest wins). Assists follow and act on their own:
Fernhop headbutts, Zephyr Pip shoots, Honeyguard taunts and slams. Beating instead of taming gives nothing extra.

Run: islet 0 start and tutorial hints, bridge, arena 1 (Fernhops, then a Zephyr Pip wave), boon, arena 2 (mix of all three, puddle in the middle),
boon, arena 3 (three waves with two Honeyguards), boon, boss. Clearing an arena blooms its islet from grey violet to lush and grows a bridge of light.
Between arenas the team heals 25%.

Boss, Meadow Guardian, a huge stag, 1500 HP. Phase 1: antler charge (line), hoof stomp (ring wave), root spikes (three circles chasing the player).
Phase 2 at 62%: vine ring that shrinks the arena, summons two Fernhops, double charge. Phase 3 at 28%: spiralling petal storm plus faster everything.
Each phase change: roar, shockwave, brief invulnerability. A charge into the barrier stuns it 3 s. At 0 it is purified, not killed: huge bloom, happy ending.

Balance goal: a new player wins the arenas and reaches the boss in the first or second run; a run takes 8 to 12 minutes.
