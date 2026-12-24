# Stages: design

The game becomes a journey through five stages. Each stage is its own run of 8 to 12 minutes on five islets
(start, three arenas, boss), ends by freeing a guardian, and unlocks the next one. Power-ups last one run; tamed
familiars, found combos, unlocked stages and best times are kept.

Every stage adds one rule that changes how you fight, taught by its first arena without text.

## Story

Five guardians hold the sky islands up. The Blight rises from below and puts them to sleep one after another.
Nobody knows where it starts. Each freed guardian remembers one piece and points further down.

| Stage                         | What the guardian reveals when freed                                                                    |
| ----------------------------- | ------------------------------------------------------------------------------------------------------- |
| Skybound Meadow               | The blight climbed up from the caves. The Warden's lights went out, one by one.                         |
| Crystal Caves                 | The Warden put the lights out himself, to hide from something that hunts by light. It went to the fire. |
| Ember Hollow                  | The Titan burned the blight and only fed it.                                                            |
| Frostpeak Summit              | The Queen froze her peak to slow it. It speaks in words from old books.                                 |
| Shadow Forest, Sunken Archive | The Keeper read a sleeping spell aloud to end the storms, and could not stop it.                        |

How it is told, always short and never in the way:

- **Opening:** the first time a stage is entered, two or three lines over a slow camera drift. Any key skips.
- **Freed guardian:** it turns, calms, and speaks two or three lines in a speech card with its portrait. The way to
  the next stage opens in the world: the meadow's ground parts and a crystal stair glows below.
- **Journey on:** the victory screen's main button continues to the next stage with the same team.
- **Echoes:** one glowing carving per stage. Standing near it shows one line. Never required.

## Crystal Caves

Vast dark cavern. Rock terraces hang over a glowing underground lake; stalactites and crystal clusters all around.
Clearing an arena relights its crystals: dim slate becomes teal, violet and pink glow. This replaces grass bloom.

### The rule: lit crystals echo your combos

- **Darkness is atmosphere.** Ground and props dim to about 45% outside lit areas (22% in the Unlit Hall). Creatures stay
  fully lit with a cool rim, and attack warnings, marks and outlines keep full brightness. No fullscreen darkening pass.
- **Four resonance crystals per arena** at fixed compass points, 0.55 x arena radius, and one on the start islet. They
  replace the heal and cooldown crystals in the caves; the first lighting of each drops what that crystal would have.
- **Lighting:** walk within 2 m or land any hit. Lit for 16 s, shown by a shrinking ground ring; any touch refreshes it.
  A lit crystal brightens 9 m around it, the hero 7 m.
- **Echo:** a combo within 6 m of a lit crystal is answered 0.35 s later by beams at the 2 nearest enemies within 7 m of
  the crystal: 20 damage and the combo's element mark. 1.5 s cooldown per crystal. An echo never counts as a combo and
  triggers no power-up.
- **Resonance:** all four lit at once: 26 damage and 1 s stagger to every enemy on the islet. 20 s lockout.
- Cave enemies have 10% more health to compensate.

### Hazard: stalactites

Radius 2.2, 1.1 s warning, 14 damage to heroes, 60 to enemies with a 1 s stagger. Never kills: it stops at the taming
threshold. Every 7 s in arena 2 and 5 s in arena 3, aimed at enemies near the hero. Heavy ground slams (Comet Dive,
Honeyguard's slam, the boss's tail) also drop one, at most every 4 s.
Glow-moss covers about half of each arena and burns like grass, so fire abilities keep their value.

### Familiars

No armour mechanic on any of them; the boss has that. They use existing animations.

|            | Element | Wild behaviour                                                                | As an ally                              | Playable kit                                                                                           |
| ---------- | ------- | ----------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Driftshell | water   | Telegraphed spin line, two bounces, then dizzy 2.5 s. Teaches the boss's roll | Spins through your target               | Slow swing combo. Shell Spin: ricocheting dash. Tidal Shell: team bubble that bursts into puddles      |
| Geodig     | light   | Burrows for at most 1.6 s as a visible mound, erupts, throws shards           | Erupts under your target                | Claw combo. Burrow: 0.9 s untouchable, then erupt, 9 s cooldown. Geode: plants a crystal that shatters |
| Pingwing   | wind    | Expanding sound ring to dodge through, swoops in a line                       | Sound ring that marks enemies with wind | Ranged sound pulses. Swoop: line dash. Sonar: ring that slows and marks everything it touches          |

### Arenas

1. **Glimmer Landing:** Geodigs, some Fernhops. Learn crystals.
2. **Echo Terrace:** Pingwings and Geodigs; stalactites begin.
3. **The Unlit Hall:** all three; starts almost black; elites last.
4. **The Warden's Seat:** boss.

### Boss: the Cave Warden

A colossal armadillo-like guardian with ice-blue crystal plates and a horned crest. 6800 HP, tuned for a 60 to 130 s fight.

- **Plates:** three pips on his health bar, 35% less damage while any remain. A combo removes one; rolling into a lit
  crystal, or a Resonance, removes all. Then he is stunned 3 s and unarmoured for 7 s.
- Phase 1: roll that ricochets off the barrier, tail slam (ring wave), crystal spikes in a fan. A lit crystal stops the
  roll.
- Phase 2 at 60%: puts every crystal out, eight stalactites over 6 s, two Pingwings (the rain does not hurt them).
- Phase 3 at 28%: rolls bounce three times, everything is faster.
- Freed: every crystal in the cavern lights up at once.

### Power-ups found only here

- **Long Echo** (common): crystals stay lit twice as long.
- **Echo Chamber** (rare): echoes hit four enemies instead of two.
- **Cave-In** (rare): a perfect dodge drops a stalactite on the attacker.
- **Lantern Heart** (epic): you count as a lit crystal: combos near you echo.

## Ember Hollow

A caldera at the bottom of the caves. Black basalt terraces with glowing seams, slow lava rivers far below, ash drifting
upward, a red-gold sky seen through the crater mouth. Bright and warm where the caves were dark and cool. Clearing an arena
does not add more fire: the lava calms to amber, hot springs steam and small green shoots and fire-lilies open in the ash.

### The rule: lava, glass, burst

One reaction turns lava to glass, the next one shatters it.

- **Lava pools:** two in arena 1, three in arenas 2, 3 and the boss arena, one on the start islet. Fixed places, radius 2.4,
  always walkable. A hero inside takes 5 damage every 0.5 s (dodging passes over it unhurt). Allies ignore lava.
- **To glass:** a reaction within 3.5 m of the edge or any water ability touching it hardens it at once. Any other ability
  touching it cools it by a third, shown as a crust growing in from the rim, so every team can do it.
- **Glass** lasts 10 s, is safe floor, and enemies on it are knocked back 2.5 times as far.
- **Burst:** a reaction within 3.5 m of the edge, or an ability or heavy slam on the glass, shatters it once it is 0.6 s old: 34 damage and 1 s stagger to
  enemies within 5 m, never to heroes, never below the taming threshold. Basic attacks never shatter. When glass runs out
  with an enemy on it, it bursts by itself; otherwise it sinks back. Lava returns 4 s after a burst.
- **Enemies and lava:** they steer around pools. Knocked in, they take 20 damage and a 0.6 s stagger once, then hop out.
  Foxfire and Basaltusk are immune but never stop inside a pool.
- **Readability:** lava has a dark basalt rim and slow bright flow; glass is pale cyan-white with a shrinking ring; no other
  large orange areas on the ground: hero fire here is charred ground with thin embers and flames.
- Bursts are never reactions: they count for no combo, no power-up and no other pool.

### Hazard: surges

Arena 2 every 13 s, arena 3 every 9 s: a fixed channel between two pools glows for 1.4 s, then lava runs along it for 2.5 s,
width 2, same damage as a pool. If an end is glass, the surge bursts that glass.

### Familiars

|            | Element | Wild behaviour                                                                                                    | As an ally                                                 | Playable kit                                                                                                         |
| ---------- | ------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Foxfire    | fire    | Keeps its distance, lobs a fireball at a marked spot, blinks away when cornered (4 s cooldown)                    | Lobs fireballs at your target                              | Ranged fire bolts. Foxfire Trio: three seeking wisps. Cinder Cloak: vanish 1.2 s, the next hit burns and hits double |
| Basaltusk  | earth   | Armoured charge in a line. Charging onto glass shatters it under him: stunned 2.5 s. Teaches the Titan's weakness | Charges your target                                        | Slow heavy bites. Tusk Rush: charge that carries small foes. Basalt Hide: 50% less damage for 3 s, then a shockwave  |
| Kettletoad | water   | Hops, swells and whistles for 1.2 s, then a steam ring to dodge through                                           | Steam puff that slows; hardens the nearest pool every 12 s | Tongue lash that pulls. Boil Over: a steam cloud that follows you. Big Hop: leap and slam that leaves a puddle       |

### Arenas

0. **The Warm Stair:** start. The pool lies across the path; any one ability near it hardens it (this pool only) and
   the bridge grows. Walking past it is possible: the bridge also opens after 12 s.
1. **Cinder Steps:** Foxfires and some Fernhops. Learn glass.
2. **Kettle Springs:** Kettletoads and Foxfires; surges begin.
3. **The Slag Run:** all three; Basaltusks; elites last.
4. **The Titan's Hearth:** boss.

### Boss: the Ember Titan

A hulking furnace golem on its knuckles, basalt armour with glowing seams, a crown of flame, a barred furnace door in his
belly. No armour, no pips, and combos never stagger him: only a denied drink does. 7600 HP, about 105 s.

- **He drinks.** Every 18 s he turns to a lava pool, walks there with a clear line on the ground, and drinks for 2.5 s.
  - **Denied:** if the pool is glass when he bites, or was shattered while he walked to it, his furnace door springs open: stunned 4 s, 30% more damage for 6 s.
    Shattering glass under or beside him at any time deals 150 and never happens twice within 5 s.
  - **Not denied:** his next three attacks are half again as large and leave him glowing white-hot. No healing.
- Phase 1: double fist slam in front of him with a ring wave (5 to 9 m), bellows cone, three lobbed coals.
- Phase 2 at 60%: surges cross the arena; two Foxfires join.
- Phase 3 at 28%: he drinks every 12 s and attacks faster. A phase change waits until a denied stun has ended.
- Freed: the fire in his belly turns from red to soft gold and hot springs rise.

### Power-ups found only here

- **Slow Glass** (common): glass lasts twice as long.
- **Big Bang** (rare): bursts reach 7 m.
- **Fire Walker** (rare): dodging through lava turns it to glass.
- **Glassblower** (epic): perfect dodges harden the nearest pool within 8 m and mark enemies near it with water.

### Curios

- **Old Brazier,** after arena 1: the active familiar gives 25 HP (never below 1), the team deals 15% more damage in the next
  arena.
- **Hot Spring,** after arena 2: everyone heals 40%.

### Story lines

**Opening:** "It is warm down here. Too warm." / "The forge used to sing. Now it only roars." / "Fire feeds what you followed
here. Cool the ground, and be quick."

**Ember Titan, freed:** "...The roaring stopped. Was that me?" / "It came looking for light, so I gave it fire. I burned it, and
burned it, and it only grew. It was eating." / "When my hearth had nothing left it climbed on, up to the snow. The Queen of
Frostpeak is patient, but the cold is not a wall. It is only slow. Take my warmth with you."

**Echo,** scratched into cooled slag: "Day 40. More fire. Day 41. More fire. Day 42. It likes the fire."

## Frostpeak Summit

A mountain top above the clouds where time has stopped. Terraces of blue ice and packed snow, frozen waterfalls, wind-bent
pines, rope bridges' old posts with stiff prayer flags, a palace of ice at the peak, an aurora over a pale dawn. Blighted, everything
is **still**: snowflakes hang motionless in the air, flags are frozen mid-flap, the light is a grey-violet dusk. Clearing an
arena starts time again: the snow falls, flags flutter, dawn turns the peaks peach, meltwater runs and crocuses open.

### The rule: freeze, then send it sliding

A reaction freezes its target into a block of ice. The next heavy hit sends it sliding into the others.

- **Freeze:** a reaction freezes the enemy it hit for 4 s (elites 2.5 s); the freeze replaces the reaction's own stagger or root on
  that enemy. Three frost marks freeze too, so every team can do it: a combo's last hit adds one, an ability two, once per
  cast and enemy. After thawing, an enemy cannot be frozen again for 2.5 s. Wavering enemies are never frozen.
  Allies, burning, thorns and other repeated damage never freeze or launch.
- **Ice protects.** Damage from any source counts on a frozen enemy, but never takes it below one point above the taming
  threshold and never starts wavering; the first hit after the ice does. One already below that keeps its health.
- **Light hits crack, heavy hits launch.** Light hits do their normal damage and show cracks. A heavy hit (the last hit of a
  combo, every third shot of familiars without a combo, any ability) launches a block that is 0.2 s old: 13 m/s, up to 11 m. An
  ability launches every block it touches. Swapping in never launches.
- **Direction:** where the attack points, or from the shooter to the block. It bends up to 25 degrees towards an enemy (12 with
  Manual aim).
- **On the way** a block bowls over every enemy it touches: 22 damage, 0.8 s stagger, pushed aside; it does not stop. Wavering
  enemies are passed through. Touching another block shatters the first and launches the second onwards.
- **Shatter:** at the barrier, a rock, or the end of its way the block breaks: 24 damage to the enemy inside, 16 to enemies
  within 2.5 m, 0.8 s stagger. Three or more enemies hit by one launch: "Sweep!" and 10 more damage to each.
- Slides and shatters are never reactions, count for no combo and never freeze. They leave every enemy just above the taming
  threshold, so they never use up its one chance to be tamed.
- A block nobody launches simply thaws; the thaw stands still while it slides. Resting blocks do not act and nothing pushes them.

### Hazard: the Queen's sigh

Arena 2 every 14 s, arena 3 every 12 s: snow streaks and ground arrows show a direction for 1.5 s, then the wind blows across the
whole islet for 2 s. It pushes the active hero and free enemies 1.8 m/s and slides resting blocks 3 m without launching them.
Enemies that are warning of an attack stand firm, so their warnings stay true. No damage.

### Familiars

|           | Element | Wild behaviour                                                                                                                                                                                                                                                                                                        | As an ally                          | Playable kit                                                                                                                                                                                                  |
| --------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Glinthare | light   | Marks three landing spots in a zigzag towards you, bounds them one after another, then rests 1.4 s                                                                                                                                                                                                                    | Bounds onto your target, light mark | Very fast three-kick combo. Snow Double: dash that leaves a snow hare which draws enemies for 2.5 s, then bursts. Glitter Run: 4 s faster, the trail hurts and marks enemies that cross it                    |
| Hushowl   | wind    | Rises silently; its shadow follows you 1.2 s, stops, and 0.5 s later it dives there. Then it sits dazed 1.6 s                                                                                                                                                                                                         | Dives at your target                | Ranged fan of three feathers. Silent Dive: untouchable for 0.7 s, then strike the aimed spot. Blizzard Wings: a cone of wind that pushes enemies and, like any ability, launches blocks                       |
| Mammoss   | earth   | Rolls up a snowball for 1.2 s and shoves it along a marked line. Any hit sends the ball at the nearest enemy, or with none in reach back at the Mammoss, once per cast; it freezes the first enemy it meets, and a ball you have turned never hurts you. It melts when the Mammoss stops rolling. Hits you: 17 damage | Snowballs at your target, slows     | Slow heavy trunk swings. Snowball: rolls ahead and grows, more damage the further it goes. Woolly Huddle: 3 s warm: a 20 HP shield for the active familiar, no pushing, no slowing, then a small heal for all |

### Arenas

0. **The Still Gate:** a wall of ice closes the bridge. A frozen snowman stands on the path before it; any hit sends him sliding,
   and he bends all the way to the wall and breaks it. Also opens after 12 s.
1. **Quiet Slope:** Glinthares and some Fernhops. Learn freeze and strike.
2. **Bellwind Pass:** Hushowls and Glinthares; gusts begin.
3. **The Mirror Shelf:** all three; Mammosses; elites last. Long and open, for long slides.
4. **The Winter Court:** boss.

### Boss: the Queen of Frostpeak

A tall floating spirit of ice and snow: a gown of layered ice petals, no feet, a calm pale face with closed eyes and frost on
the lashes, a crown of icicles, white hair drifting like cloud, a staff with a six-pointed star. About 4.6 high. 7000 HP, about
115 s. Combos never freeze or stagger her.

- **Her court.** Every 14 s she raises ice sentinels 5 to 8 m from her: two in phase 1, three later. They are blocks: a heavy hit sends
  one sliding, bending at most 10 degrees, so you have to stand on the right side of it. A sentinel that hits her deals 120 and
  cracks her crown; cracks stay. **Three cracks** and the crown breaks: stunned 3.5 s, 30% more damage for 6 s, then it is whole.
  A frozen enemy sliding into her cracks it too. Either block shatters where it touches her.
- **Chipping:** five light hits, one per swing, volley or cast, make a sentinel crumble harmlessly.
- **Auto-aim** picks a sentinel only when hitting it from here would send it at her. Abilities always launch, so they prefer
  frozen enemies and such sentinels just as a heavy hit does.
- **Or theirs.** Sentinels still standing after 7 s wake: each fires lances of ice in four directions, shown for 1.2 s, and
  crumbles. Use them or dodge them.
- Phase 1: a fan of three ice lances (lines), a snowflake of six arms around her, a spin of the gown when you are close.
- Phase 2 at 60%: her sigh crosses the court every 16 s, two Hushowls join.
- Phase 3 at 28%: **Long Winter**, every 18 s: the whole court frosts over in 3 s except three warm circles, the Titan's gift, one of
  them within 8 m of you. Outside them: two bites of 15 damage, 0.6 s apart. No sigh and no sentinels meanwhile:
  standing ones crumble without lances when it begins.
- Freed: the frost falls from her lashes and she opens her eyes, her gown turns from ice to blossom white, and the sun comes up.

### Power-ups found only here

- **Curling Stone** (common): blocks slide 50% farther and hit 40% harder.
- **Avalanche** (rare): shattering blocks reach 4.5 m.
- **Deep Freeze** (rare): enemies stay frozen 6 s, and freezing one adds two frost marks to its neighbours within 3 m.
- **Cold Snap** (epic): a perfect dodge freezes the attacker.

### Curios

- **Fishing Hole,** after arena 1: take a free power-up; the next arena has two more enemies.
- **Wool Tent,** after arena 2, glowing with the Titan's ember: everyone heals 40%.

### Story lines

**Opening:** "The Titan's warmth goes with you. You will need it." / "Nothing moves up here. Only her breath." /
"She froze the whole mountain to hold it still. Listen. It whispers even now."

**Queen, freed:** "...Who let the morning in? I had stopped it so carefully." / "Fire fed it, so I gave it winter. My snow, my birds, myself.
And in all that quiet I could hear it. Page after page, like an old book." / "It is no beast, little ones. It is a voice, reading. Follow
it down, below the tree line. And knock softly."

**Echo,** frozen inside clear ice: "If you can read this, it is spring. If it is not spring, please hold still."

## For all stages

### Combos

Gale (wind with anything) and Bloom (earth with fire, water or light) keep their current effects. Five pairs get their
own name and an extra on top:

| Pair          | Combo         | Extra                                                            |
| ------------- | ------------- | ---------------------------------------------------------------- |
| fire + wind   | Firestorm     | Gale, and burns every enemy it catches                           |
| water + wind  | Maelstrom     | Gale, and leaves water, radius 3                                 |
| light + wind  | Aurora        | Gale, and abilities recharge 30% faster for 3 s                  |
| fire + earth  | Magma Burst   | Bloom, and the rooted enemies burn                               |
| light + earth | Crystal Bloom | Bloom, and five shards that hit other enemies and light crystals |

**Combo book** in the pause menu: ten slots, name and effect hidden until found, saved. A first discovery shows a banner.

### Curios

Caves only at first. Used by holding the tame button, one plain sentence, never a gamble that can end a run.

- **Glowing Pool,** after arena 2: every familiar gives 20 HP (never below 1), choose one of two power-ups.
- **Familiar Nest,** after arena 1, only when the player has no ally: a small familiar joins for this run. Does not
  unlock it.

### Stage map

After Play, once the caves are unlocked: the five stages on a path going down through the clouds, with best time and
found familiars; later ones are silhouettes. Players who already beat the meadow start with the caves unlocked.

## Story lines

**Caves opening:** "The stair ends. The daylight stays behind." / "These caves used to glow like a night sky. Someone
turned the stars off." / "Wake a crystal, and see who is hiding."

**Meadow Guardian, freed:** "Oh. The grass is green again. Was I asleep long?" / "It climbed up from below, little ones.
From the caves under my roots." / "The Warden kept lights down there. I watched them go out, one by one. Will you go and
see if he is all right?"

**Cave Warden, freed:** "Who turned my lights on? ...Oh. I had forgotten how pretty they are." / "I put them out myself.
Something down here hunts by light. I thought, if it was dark enough, it would walk past us." / "It did walk past. It
went looking for something brighter: the fire in Ember Hollow. Go quickly. And take a little light with you."

**Echo,** on the start islet's path: a carving, low on the wall, in small careful letters: "Lights out. Stay close. Hum,
so the small ones can find you."

Freed lines run during the victory pause, advance by themselves and never block the summary. The crystal stair is an
extra prop on the meadow's boss islet, shown on victory.

## Technical shape

- Every stage has exactly five islets and four bridges: 0 start, 1 to 3 arenas, 4 boss.
- `src/game/stages/` holds one definition per stage (arenas, boss, rule, story, texts, moods, music, world factory). The
  flow reads the active definition, never a constant. Stage systems use their own random stream, never `game.rng`.
- The caves are a sibling world in `src/world/caves/` implementing `WorldView`; the meadow's world modules stay as they are.
- `src/world/host.ts` keeps one stable `WorldView` for everyone else and swaps the world behind it. The old world is
  disposed. The title screen always uses the meadow.
- Enemies, allies and bosses are looked up in registries; an unknown id is an error, never a fallback.
- Progress on stages goes in a second save key; the first key keeps its exact shape.
- The meadow's behaviour, balance and look must not change except for the five combo extras.
