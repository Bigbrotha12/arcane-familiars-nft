# Skybound Meadow — Audio

Everything under `public/audio/` is baked from source in this repository by
`scripts/bake-audio.py`. The score is original note data composed in Python;
the soundfont is **FluidR3_GM.sf2** (MIT licence, by Frank Wen / the FluidSynth
project, from `fluid-soundfont-gm`), rendered with `fluidsynth` and mastered
with `ffmpeg`. All SFX and the ambient bed are synthesised with NumPy — no
samples or third-party sound packs are used.

## One-command bake

```sh
python3 scripts/bake-audio.py          # or: npm run bake:audio
```

Requirements on the build machine: Python 3 with NumPy, `fluidsynth`,
`ffmpeg` with `libvorbis` + `afir`, and
`/usr/share/soundfonts/FluidR3_GM.sf2`.

The command:

1. composes every cue and writes MIDI with a small type-1 writer in the script
   (480 PPQ, no external MIDI library);
2. renders the dry stems with FluidSynth (float WAV, reverb/chorus off);
3. runs ffmpeg for stereo convolution reverb (`afir`), light EQ, loudness
   normalisation, and OGG Vorbis q5 encoding at 44.1 kHz;
4. synthesises all SFX and the ambient bed with NumPy;
5. writes `public/audio/manifest.json` and verification data to
   `.cache/audio/verify.json`, plus spectrograms in
   `.cache/audio/spectrograms/`.

`--only music`, `--only sfx` or `--only ambient` re-bakes one group while
keeping the rest of the manifest and verification report; `--only
sfx:name1,name2` bakes only the named SFX (used for v4's `--only
sfx:gale,bloom`). `--only caves` re-bakes all Crystal Caves assets (five music
files, `ambient/caves.ogg`, and `crystalChime` / `resonance` / `rockfall`) and
leaves every meadow audio file untouched; `--only caves:music`,
`--only caves:ambient` and `--only caves:sfx` narrow that to one group.
`--only ember` re-bakes all Ember Hollow assets (five music files,
`ambient/ember.ogg`, and `lavaHarden` / `glassShatter` / `lavaSurge` /
`kettleWhistle`) and leaves every other audio file untouched;
`--only ember:music`, `--only ember:ambient` and `--only ember:sfx` narrow
that to one group. The v2 sound updates were baked with `--only sfx`; v4
added `gale` and `bloom` with `--only sfx:gale,bloom` and left every other
audio file byte-identical (SHA-256 checked); Crystal Caves was baked with
`--only caves` and left all 85 previously existing audio files
byte-identical; Ember Hollow was baked with `--only ember` and left all 96
previously existing audio files and all existing manifest entries
byte-identical (SHA-256 checked). A full bake now writes 110 audio files
plus `manifest.json` (14 new Ember Hollow files added 6.30 MB across the
pre-existing 15.43 MB).

## The theme and the score

One 8-bar theme in D major with lydian colour (G♯) and a 3/4 lilt is used in
every cue:

| Bar | Melody | Chord |
| --- | --- | --- |
| 1 | D5 half, F♯5 quarter | D |
| 2 | A5 dotted half | D |
| 3 | G♯5, A5, B5 quarters | E/D |
| 4 | F♯5 dotted half | Bm |
| 5 | E5 half, G5 quarter | G |
| 6 | F♯5, E5, D5 quarters | D/F♯ |
| 7 | B4 half, E5 quarter | Em7 |
| 8 | A4 dotted half | Asus4 → A |

For battle and boss the theme is recast in B minor (natural minor with the
same raised-fourth colour, E♯/F) and compressed into an 8-bar 4/4 rhythmic
variation; boss returns to the original D major theme for its final third.

The Crystal Caves score keeps the same eight-bar melody shape in its B minor
form (`THEME_BM`, with its lowered fifth F natural) and the battle
variations `FAST_BM` and `BATTLE_B_MELODY`. The caves set uses a longer,
darker convolution reverb (2.8 s synthetic IR, decay 0.72 s, wet 0.50 for
explore, 0.34 for battle, 0.36 for boss, against the meadow's 1.5 s IR and
0.20–0.30 wet) and a palette of celesta, glass (vibraphone), harp, low
strings, cello, soft voice-oohs choir, low brass, tubular bells, wooden
woodblocks/harps and stone-like taiko, tom and timpani percussion.

Ember Hollow dresses the same eight-bar melody in **D mixolydian**: the G♯
of the original becomes G (bar 3 `G5 A5 B5`), the chords become
`D D C Bm G D/F# Em7 Am` (a ♭VII chord and a v→I modal cadence), and the
fast 4/4 battle and boss variations use the same lowered seventh and `Am`
ending. Its palette is dulcimer/santur-like plucks, warm horn/brass/
trombone, cello and contrabass, low hand drums (congas, bongos, floor toms),
off-beat anvil (ride bell, cowbell) and metal-bowl (open triangle) hits,
with a short meadow-length 1.5 s reverb instead of the caves' long dark hall.

### Music files

| Cue | File(s) | Tempo / meter | Length | Arrangement |
| --- | --- | --- | --- | --- |
| Title | `music/title.ogg` | 72 bpm, 3/4, 16 bars | 40.0 s loop | harp arpeggios, celesta theme with ornaments, voice-led warm strings, cello roots, a breath of choir oohs on bars 5–8 and 13–16 |
| Explore | `music/explore.ogg` | 96 bpm, 3/4, 32 bars | 60.0 s loop | pizzicato strings + marimba groove, acoustic bass, light shaker, flute and clarinet trade the theme; bars 17–24 are a contrasting B section in B minor |
| Battle | `music/battle_base.ogg`, `music/battle_intensity.ogg` | 138 bpm, 4/4, 32 bars | 55.65 s loop | A (theme, fast 4/4), B (D major, 8 bars), breakdown (half-time B minor pedal, rising scale), A″; base stem: contrabass/cello ostinato, timpani, low brass stabs, horns, taiko/toms; intensity stem: fast violins, brass/trumpet stabs, choir, cymbals/toms |
| Boss | `music/boss_base.ogg`, `music/boss_intensity.ogg` | 150 bpm, 4/4, 48 bars | 76.8 s loop | 48 bars in six 8-bar sections: B minor theme (choir, then full brass), B minor B section, transition/modulation, D major theme, D major climax; base stem: low strings ostinato, timpani, trombone/tuba, horns, taiko/toms; intensity stem: choir, full brass/trumpet, tubular bells, violins/viola, cymbals/toms |
| Victory | `music/victory_fanfare.ogg` (8.0 s) → `music/victory_loop.ogg` (20.0 s loop) | 120 bpm fanfare; 72 bpm, 3/4 loop | 8.0 s + 20.0 s | bright D major brass fanfare resolving onto the theme, then a calm harp/celesta/strings/choir loop |
| Defeat | `music/defeat.ogg` | 60 bpm, 3/4, 2 bars | 6.0 s one-shot | solo oboe descending phrase in B minor |

Humanisation is deterministic per track: note-on/off timing is jittered
(roughly ±3.5–14 ms depending on the instrument), velocity is jittered, and
drum/pluck parts sit tighter than sustained strings/choir. Chords are voiced
with voice-leading (`_smooth_voicing` and hand-written voicings), harp and
marimba parts are arpeggiated rather than blocked, and sustained parts use
CC11 expression swells plus CC1 vibrato. Channels are panned across the stereo
field (harp/strings left, celesta/flute centre-left, clarinet/marimba right,
etc.). FluidSynth's own reverb/chorus are disabled; the script adds a light
stereo convolution reverb (synthetic decaying-noise impulse response with
early reflections, `afir` dry+wet mix) and cue-specific EQ.

### Gapless loops and stem mastering

Loops are rendered as **one** MIDI pass with a release tail. The script wraps
that tail onto the start of the buffer (sample-exact) to form a periodic dry
loop, loops the buffer three times through ffmpeg's convolution reverb + EQ,
and cuts the middle period with `atrim=start_sample=…`. Because convolution is
causal and the IR is much shorter than the loop, the middle period is an exact
periodic steady state: note tails, release and reverb tails wrap seamlessly.
No fades are applied to loop files.

Single music files are gain-normalised linearly to −16 LUFS integrated with a
true-peak ceiling of −1 dBFS (measured with ffmpeg `loudnorm`). Battle and Boss
are mastered as a **stem pair**: both stems go through identical reverb/EQ,
then the pair is summed for loudness measurement and a linked look-ahead
limiter (same gain curve applied to both stems) so that **base + intensity
together** sit at −16 LUFS and below −1 dBFS true peak. Individual stems
therefore measure around −18 to −20 LUFS; the runtime plays both in sync and
fades the intensity stem in. Caves explore uses a circular look-ahead
limiter for its sparse high-crest mix (applied to the periodic middle
period so the seam stays exact) before linear normalisation to −16 LUFS;
caves battle and boss use the same linked-limiter stem-pair master.

### Crystal Caves music and ambience

`manifest.json` keeps the existing `music`, `sfx`, `ambient` and `version`
keys as they are and adds a top-level `sets` object holding `sets.caves`
and `sets.ember`, each with `explore`, `battle`, `boss` entries shaped like
the meadow music entries plus an `ambient` bed. The Ember bake left every
existing entry in `music`, `sfx`, `ambient` and `sets.caves` unchanged: it
only appended the four new Ember SFX names to `sfx` and added `sets.ember`.

| Cue | File(s) | Tempo / meter | Length | Arrangement |
| --- | --- | --- | --- | --- |
| Caves explore | `music/caves_explore.ogg` | 60 bpm, 3/4, 20 bars | 60.0 s loop | two-bar glass/harp/stone intro, celesta plays the B minor theme on bars 3–10 with glass shimmer on sustained notes, two-bar G→A bridge with glass/celesta, reprise bars 12–19 with celesta plus glass an octave above and soft choir on bars 7–10 and 17–20; broken harp arpeggios, low-string pad, cello roots, sparse woodblock and soft low-tom percussion |
| Caves battle | `music/caves_battle_base.ogg`, `music/caves_battle_intensity.ogg` | 126 bpm, 4/4, 32 bars | 60.9523 s loop | A (B minor `FAST_BM`), B (D major `BATTLE_B_MELODY`), sparse heavy breakdown in B minor, A″; base: contrabass/cello ostinato, timpani, low brass, horns, low harp, taiko/toms/woodblocks; intensity: cello lead an octave below the melody, celesta doubling B and A″, glass arpeggios, soft choir pads, low strings, brass stabs, harp, stone/metal toms and cymbal fills |
| Caves boss | `music/caves_boss_base.ogg`, `music/caves_boss_intensity.ogg` | 132 bpm, 4/4, 40 bars | 72.7272 s loop | five 8-bar sections: B minor theme, heavier B minor theme, D major lift, B minor stone-ritual breakdown, B minor climax; base: contrabass, cello, timpani, trombone, tuba, horns, taiko, stone toms, woodblocks; intensity: cello lead, celesta and choir doubling the themes, choir pad, glass/harp shimmer, low strings, brass, tubular bells, toms/cymbals |

All caves tracks use a longer, darker convolution reverb (2.8 s synthetic
IR, decay 0.72 s, wet 0.50 explore / 0.34 battle / 0.36 boss) than the
meadow's 1.5 s IR and 0.20–0.30 wet. The palette is celesta, glass
(vibraphone), harp, low strings, cello, soft voice-oohs choir, low brass,
tubular bells, wooden woodblocks/harp plucks and stone-like taiko, tom and
timpani percussion.

`ambient/caves.ogg` is a 24.0 s seamless stereo loop at −21 LUFS (same
background-bed target as `ambient/meadow.ogg`): ten slow water drips with
wrapped multi-tap echoes, a faint periodic low hum (55, 82.5, 110 and
164.75 Hz tones with slow breathing), far water as slowly swelling
band-passed noise, and circular cave reverb. Every component is written
circularly so the wrap is continuous.

## Sound effects and ambience

SFX are mono 44.1 kHz OGG Vorbis q5, peak-normalised (roughly −1 to −4 dBFS;
the runtime applies per-sound gains), DC-removed, with short fades at the
edges. Common sounds have 2–3 variants (`*_1.ogg`, `*_2.ogg`, `*_3.ogg`).
Synthesis uses layered white/pink noise with FFT filters, state-variable
swept bandpasses, FM tones, inharmonic bell partials, sine pitch envelopes,
resonators, short synthetic convolution reverb, and soft saturation.

| Group | Names | Notes |
| --- | --- | --- |
| UI & movement | `uiHover` ×2, `uiClick` ×2, `uiPick` ×2, `footstep` ×3, `dodge` ×2, `swap` ×2 | soft blips, clicks, D-pentatonic bell pick, low thud footsteps |
| Combat | `swing1` ×2, `swing2` ×2, `swing3` ×2, `hit` ×3, `critHit` ×2, `hitHeavy` ×2, `hurt` ×2, `enemyFaint` ×2, `heroFaint` ×1, `warn` ×1 | swings are swept noise; `hit`/`critHit` layer a deep pitch-dropping thump, boosted low-mid body (140–560 Hz and 240–900 Hz), mid crack, sharp 1.5–4.2 kHz snap and a gentle D-pentatonic sparkle tail, low-passed around 5.2 kHz to keep highs smooth; `critHit` adds a softer FM ring and chime; `hitHeavy` is a deeper, longer chest thump (thump 118→38 Hz, extra 110–420 Hz body and 52 Hz chest layer) with body and snap |
| Feedback | `abilityReady` ×2, `denied` ×2, `tutorialStep` ×2 | `abilityReady` is a soft two-note D-pentatonic chime (A5→D6 or F♯5→A5, gentle 6 ms attack, low-passed, 0.76 s); `denied` is a muted low-passed double tick (two ~45 ms wooden knocks, 0.17 s); `tutorialStep` is a bright little D-pentatonic arpeggio (D5–F♯5–A5–D6 or E5–F♯5–A5–D6) |
| Elements | `fireCast` ×2, `fireBurst` ×2, `waterCast` ×2, `waterBurst` ×2, `lightCast` ×2, `lightBurst` ×2, `windCast` ×2, `earthSlam` ×2 | fire whooshes + crackle impulses; water splash + rising-pitch bubble resonances; light is bell-like shimmer strictly in D major pentatonic (D E F♯ A B); wind is resonant swept noise; earth is sub thump + crunch + rubble |
| Reactions & magic | `steam` ×2, `prism` ×2, `solarFlare` ×1, `gale` ×2, `bloom` ×2, `heal` ×2, `tameLoop` ×1, `tameSuccess` ×1, `bridge` ×1, `barrier` ×1, `arenaClear` ×1 | steam hiss/whistle, prism bell cascade, solar flare rising roar + boom + bright chord, `gale` is an airy rising band-pass suction into a soft low/mid burst with a gentle D-pentatonic shimmer and airy tail, `bloom` layers a warm low D note, a woody stick-slip creak, a leafy pop with rustle crackles; warm heal bells, `tameLoop` is a seamless 1.8 s circular rising purr (60→80 Hz) with D-pentatonic bells, `bridge`/`arenaClear` use D major chimes |
| Boss & stings | `bossRoar` ×1, `bossCharge` ×1, `bossPhase` ×1, `victory` ×1, `defeat` ×1 | `bossRoar` is a layered saw/noise source through three swept formants with growl AM and sub; bossPhase adds boom, crash, dark choir cluster and bells; victory is a synthesised brass fanfare |
| Crystal Caves | `crystalChime` ×2, `resonance` ×1, `rockfall` ×2 | `crystalChime` is a warm bell in D major / B minor pentatonic (B4–F♯5–B5 or D5–A5–D6, soft sine warmth and glass octave, 0.78 s); `resonance` answers with four staggered B-minor-7 bells (B4, D5, F♯5, A5) over octave shimmer and a deep B1/B2/D3/F♯3 body with sub thump, 1.42 s; `rockfall` layers a sharp crack, a falling band-passed whoosh, a stone crash with low thump and rubble crackles, 0.92–0.94 s |
| Ember Hollow | `lavaHarden` ×2, `glassShatter` ×2, `lavaSurge` ×2, `kettleWhistle` ×2 | `lavaHarden` is a stuttering band-swept sizzle decaying into a clear glassy bell ring, 0.70 s; `glassShatter` is a low thump plus a smoothed bright burst and scattered glass-shard partials, 0.80 s; `lavaSurge` is a rising band-swept rush with sub rumble and rising bubbles, 1.40 s; `kettleWhistle` is a cute rising gliding whistle with soft second harmonic, vibrato and breath, strictly below 3 kHz, 1.20 s |

Ambient bed: `ambient/meadow.ogg` — 24.0 s seamless stereo loop of rolling
filtered-noise wind with gust LFOs and 14 panned multi-note birdsong chirps
(2.3–3.6 kHz sine sweeps with vibrato), circular convolution reverb and
circular buffer placement so the loop seam is continuous. It sits around
−21 LUFS as a background bed rather than at the music's −16 LUFS.
`ambient/caves.ogg` is the caves counterpart (drips with echoes, faint hum,
far water, circular reverb), also 24.0 s and −21 LUFS. `ambient/ember.ogg`
is the Ember Hollow counterpart (deep slow lava rumble, sparse soft pops
and crackles, far crater wind, circular warm reverb), also 24.0 s and
−21 LUFS.

## Runtime (`src/audio/`)

`src/audio/index.ts` exports `createAudio(): AudioSystem` (plus optional dev
helpers `setIntensity`, `setAmbience`, `debugState`; `createAudio(options)`
accepts an optional `base` URL for tests).

- **Graph:** each music track's `trackGain` (and victory fanfare/loop and
  stem sub-gains) connects to `musicGain` → `musicDuck` → master; SFX and
  stinger SFX (`victory`, `defeat`) → `sfxGain` → master; ambience →
  `ambienceBus` → master; master → `DynamicsCompressorNode` (threshold −14 dB,
  knee 18, ratio 3.5, 4 ms attack, 250 ms release) → destination. Separate
  music, SFX and ambience buses. (v2 fixed the original bug where tracks
  connected to `musicDuck`, bypassing `musicGain` so the music slider did
  nothing.)
- **Volume curve and trim:** `musicGain` is driven by
  `musicSliderGain(s) = 10^(−3.3/20) · s^1.2` (`s` = slider 0..1, clamp 0..1);
  `sfxGain` uses `sfxSliderGain(s) = s^1.2` (unity at 100%). The −3.3 dB
  constant trim means 100% is 3.3 dB below the old effective gain 1.0 and 70%
  is 7.0 dB below it (0.35 is −14.2 dB, 0 is exact silence). Slider changes
  are applied live (even while the game is paused / context suspended) with a
  25–30 ms ramp for non-zero values, and a linear ramp to 0 followed by
  `setValueAtTime(0)` when the slider reaches 0 so it is truly silent.
- **Ambience decision:** the ambience bed follows the **music** slider curve
  and trim (not the SFX slider), multiplied by a per-state base and
  `setAmbience` level: `ambienceBus = AMBIENT_BASE[state] · ambienceLevel ·
  musicSliderGain(music)`. Base values: title 0.7, explore 0.75, battle 0.28,
  boss 0.25, victory 0.55, defeat 0.4, none 0.55. At the default 70% music
  slider the title ambience sits about 8 dB below title music (measured
  −34.99 dBFS vs −27.27 dBFS on the buses), so it is audible but under the
  score; setting music to 0 also silences ambience. Stinger SFX (`victory` /
  `defeat` sounds) follow the SFX slider; the `victory` / `defeat` music cues
  follow the music slider.
- **Loading / unlock:** `unlock()` creates/resumes the AudioContext on a user
  gesture, loads `manifest.json` (falling back to built-in metadata if
  missing), decodes **title music first** and starts it with a short 0.2 s
  fade-in; it returns a shared promise so calling `unlock()` twice (including
  concurrently) creates one context and one title source. `setMusic` before
  unlock is stored and applied after unlock; `setMusic` after unlock switches
  immediately. Title ambience starts as soon as title is started, then the
  remaining SFX/music/ambience are prefetched gradually in the background.
  On-demand `play()`/`setMusic()` also trigger loads. Every fetch/decode is
  wrapped; missing files are recorded in `debugState().errors` and never
  throw.
- **Music switching:** `setMusic(state)` fades over on the outgoing loop's
  next bar line (bar lengths: title 2.5 s, explore 1.875 s, battle ≈1.739 s,
  boss 1.6 s, victory loop 2.5 s). If the outgoing track is already in the
  first 10% of a bar the switch starts immediately; otherwise the new source
  is scheduled at the next bar boundary and the old one fades out over
  ~35% of a bar. `victory` plays the 8 s fanfare and crossfades into the calm
  loop just before it ends. `defeat` plays once. `none` fades out.
- **Stems/intensity:** battle and boss start base + intensity buffers together
  sample-aligned. `setIntensity(0..1)` overrides; otherwise intensity rises
  automatically over the first ~18 s and is pushed up by combat SFX, then
  eased smoothly. `setIntensity(null)` returns to auto.
- **Ducking:** big hits apply a short sidechain-like dip to `musicDuck`
  (e.g. `critHit` 0.28, `prism` 0.28, `solarFlare` 0.4, `bossRoar` 0.42,
  `bossPhase` 0.5) with 15 ms attack and ~0.2–0.6 s release, and nudge combat
  intensity.
- **Voices and pitch:** at most 6 active voices per sound and 28 total; the
  oldest voice is stolen when a limit is reached. Every play gets ±4% random
  pitch jitter (multiplied by the optional `pitch` playback-rate option),
  randomised variant selection, and up to 6 simultaneous instances per sound.
- **Positioning:** `setListener(x, z)` updates distance attenuation
  `gain = base / (1 + (d / 7.5)^1.6)` (extra fade beyond 55 m) and stereo pan
  `clamp(dx / 14, -1, 1)` using a `StereoPannerNode`. Sounds played without
  coordinates are centred and unattenuated.
- **Ambience:** the meadow bed loops automatically after title starts, with
  level following the music state (quieter in battle/boss) and `setAmbience`
  (0..1) plus the music volume.
- **Mixer:** `setVolumes({music, sfx})` and `setMuted(bool)` ramp smoothly;
  `update(dt)` advances intensity, voice cleanup and ambience; `stop(name)`
  fades out looping SFX such as `tameLoop`.

## `audio.html` dev page

Open `/audio.html` on the dev server. It has:

- a button for every music state (`title`, `explore`, `battle`, `boss`,
  `victory`, `defeat`, `none`) with live "now playing" bar progress;
- intensity slider/auto/full, ambience slider, music/SFX volume sliders,
  master mute, listener X/Z sliders and positioned-hit presets;
- a button for every one of the 43 `SfxName`s with variant counts (including
  the Feedback group and `gale`/`bloom` under Reactions & magic), plus a
  stop-loop control;
- sliders showing effective gain in dB for music/SFX (defaults 70% / 85%,
  matching the game's saved defaults);
- a live runtime diagnostics panel (context state, buffers loaded/failed,
  active voices, intensity, duck factor, ambience gain, music gain, bar
  length, current files, errors) and an event log.

`src/dev/audio.ts` builds the page and drives `audio.update(dt)` from
`requestAnimationFrame`. It exposes `window.__audio` (and `__createAudio`)
for automated checks.

## Verification (measured, not listened to)

`scripts/bake-audio.py` measures every output with ffmpeg/NumPy and fails the
summary if clipping, DC offset, duration, loop-seam, stem loudness or melody
checks fail. Results from the last full bake (`.cache/audio/verify.json`):

| File | Duration (s) | Peak dBFS | True peak dBTP | LUFS | Loop seam (jump / p99.9) | DC offset |
| --- | --- | --- | --- | --- | --- | --- |
| `music/title.ogg` | 40.000 | −1.78 | −1.76 | −15.98 | 0.007 | 0.000006 |
| `music/explore.ogg` | 60.000 | −5.44 | −5.44 | −15.98 | 0.114 | 0.000016 |
| `music/battle_base.ogg` | 55.652 | −2.53 | −2.46 | −19.14 | 0.011 | 0.000052 |
| `music/battle_intensity.ogg` | 55.652 | −2.74 | −2.73 | −18.63 | 0.015 | 0.000002 |
| `music/boss_base.ogg` | 76.800 | −2.76 | −2.75 | −19.75 | 0.046 | 0.000009 |
| `music/boss_intensity.ogg` | 76.800 | −4.36 | −4.35 | −18.41 | 0.096 | 0.000002 |
| `music/victory_fanfare.ogg` | 8.000 | −3.17 | −3.10 | −16.01 | — | 0.000002 |
| `music/victory_loop.ogg` | 20.000 | −2.05 | −2.04 | −15.98 | 0.026 | 0.000006 |
| `music/defeat.ogg` | 6.000 | −10.57 | −10.56 | −15.96 | — | 0.000000 |
| `ambient/meadow.ogg` | 24.000 | −6.28 | −6.26 | −21.05 | 0.353 | 0.000014 |
| `sfx/tameLoop_1.ogg` | 1.800 | −3.10 | −3.10 | −16.76 | 0.008 | 0.000650 |

- **Stem pairs (sum of base + intensity):** battle −16.06 LUFS / −1.40 dBTP;
  boss −16.05 LUFS / −1.56 dBTP. No clipping (all peaks below 0 dBFS and all
  true peaks below −0.9 dBTP), DC offsets < 0.0007 across all 43 SFX, 75 SFX
  files total.
- **Loop seams:** ratio of the sample jump across the wrap to the 99.9th
  percentile adjacent-sample delta. All loops are ≤ 0.36 (title 0.007,
  battle 0.011–0.015, boss 0.046–0.096, victory 0.026, tameLoop 0.008,
  ambient 0.353), i.e. the seam is indistinguishable from normal waveform
  motion. Head and tail RMS around the seam are within a few dB for every loop.
- **Melody presence (FFT):** windows centred on each theme note are checked for
  a peak at the expected fundamental versus neighbouring semitone bands and
  the strongest peak in the 150–1500 Hz register. Title 15/15, Explore 15/15,
  Battle 41/41 (fast B minor variation), Boss minor 41/41, Boss major 41/41,
  Victory loop 15/15. The check accepts a note when its fundamental is clearly
  dominant over its semitone neighbours or is a strong local peak (≥15% of the
  strongest peak in the 150–1500 Hz register).
- **Spectrograms:** rendered with `ffmpeg showspectrumpic` to
  `.cache/audio/spectrograms/` (all music, ambient and representative SFX).
  Inspected: clear harmonic melody lines, visible section changes in explore
  and battle, shaker/arpeggio rhythm in explore, dense growl formant banding in
  `bossRoar`, splash + bubble specks in `waterBurst`, bell partials in
  `lightBurst`/`tameLoop`, birdsong chirp arcs over broadband wind in
  `meadow`.
- **Size:** `public/audio/` totals **8.85 MB** including `manifest.json`
  (75 SFX files + 9 music files + 1 ambience file), under the 9 MB budget.

### Version 2 measurements

Measured in a real Chromium page (`.cache/measure-audio-v2.mjs`) against the
local preview on port 5193 using `AnalyserNode` taps (`createDebugAnalyser`)
on the master, music and ambience buses. Results are saved in
`.cache/audio-v2-measure.json`.

**Title start and unlock**

| Check | Result |
| --- | --- |
| `unlock()` promise resolved | 169 ms |
| title state active | 169 ms |
| first audible title sample (> −50 dBFS) | 230 ms (first sampled level −40.8 dBFS) |
| decoded/started first | `music/title.ogg` first, before background prefetch |
| double `unlock()` (including concurrent) | one AudioContext, one title source, no errors |
| background prefetch | 81 buffers, 0 failed, 2.73 s |
| `setMusic('explore')` before `unlock()` | after unlock state `explore`, files `music/explore.ogg`, no errors |
| title ambience | started; ambience bus −34.99 dBFS vs music bus −27.27 dBFS (7.72 dB below music; bus target 0.312 at music 0.7) |

**Music RMS at slider values** (title loop, same 2.5 s bar segment after the
fade-in, ambience off, master post-compressor):

| Music slider | Measured RMS | RMS dBFS | vs 100% | vs old effective gain 1.0 | Expected vs old |
| --- | --- | --- | --- | --- | --- |
| 0 | 0 | silent | — | — | −∞ dB |
| 0.35 | 0.02577 | −31.78 dBFS | −10.81 dB | −14.11 dB | −14.24 dB |
| 0.70 | 0.05879 | −24.61 dBFS | −3.64 dB | −6.94 dB | −7.02 dB |
| 1.00 | 0.08945 | −20.97 dBFS | 0 dB | −3.30 dB | −3.30 dB |

The small deviations from the theoretical curve are musical dynamics between
the measurement windows (≤ 0.3 dB); slider 0 measured exactly zero. The
`0.7` setting is ~7 dB below the old unity-gain level and `1.0` is 3.3 dB
below it.

**New / improved sounds playing in the browser** (SFX slider 0.85, music
silent; 700 ms analyser window, 50 ms max RMS window):

| Sound | Voices | RMS dBFS | Max 50 ms RMS dBFS | Peak dBFS |
| --- | --- | --- | --- | --- |
| `hitHeavy` | 1 | −18.70 | −10.72 | −4.83 |
| `abilityReady` | 1 | −27.48 | −20.15 | −13.71 |
| `denied` | 1 | −32.76 | −22.68 | −12.05 |
| `tutorialStep` | 1 | −23.61 | −18.38 | −10.91 |
| `hit` | 1 | −22.06 | −12.23 | −6.68 |
| `critHit` | 1 | −19.62 | −11.02 | −5.61 |

All six played with `voiceCount = 1`, the expected `lastPlay` record and no
runtime errors. At the default 70% music slider (title RMS −24.61 dBFS),
`hitHeavy`'s max-window RMS is 13.89 dB above the music; `abilityReady`,
`tutorialStep` and `denied` max windows are 4.5, 6.2 and 1.9 dB above the
music RMS respectively (peaks −13.7 to −12.1 dBFS), keeping the quiet feedback
sounds above the score without competing with combat hits. No console or page
errors occurred in the measurement run.

**Unit tests** (`node_modules/.bin/vitest run src/audio/system.test.ts`, 6
passing): a small fake `AudioContext` verifies the routing graph
(`trackGain → musicGain → musicDuck → master → compressor → destination`,
SFX and stinger SFX → `sfxGain`), live volume updates while the context is
suspended, exact-zero silence at slider 0, the curve values, ambience
following the music curve, title-first decode, idempotent double unlock,
`setMusic` before/after unlock, volumes set before unlock, and the debug
analyser tap.

**Updated SFX files** (baked with `--only sfx`; music hashes unchanged):

| File | Duration (s) | Peak dBFS | True peak dBTP | LUFS | DC offset |
| --- | --- | --- | --- | --- | --- |
| `sfx/hit_1.ogg` | 0.717 | −1.41 | −1.41 | −19.04 | 0.000268 |
| `sfx/critHit_1.ogg` | 0.948 | −1.79 | −1.78 | −18.24 | 0.000288 |
| `sfx/hitHeavy_1.ogg` | 0.867 | −1.44 | −1.44 | −17.25 | 0.000055 |
| `sfx/abilityReady_1.ogg` | 0.764 | −3.46 | −3.46 | −17.37 | 0.000007 |
| `sfx/denied_1.ogg` | 0.167 | −3.55 | −3.55 | −inf | 0.000148 |
| `sfx/tutorialStep_1.ogg` | 1.038 | −3.02 | −3.02 | −16.33 | 0.000005 |

Band energy (dBFS, 20–120 / 120–500 / 500–2000 / 2000–5000 / 5000–12000 Hz):
`hit` −18.2 / −23.8 / −30.3 / −38.3 / −49.8; `critHit` −19.7 / −24.9 / −23.6 /
−32.1 / −45.8; `hitHeavy` −18.5 / −22.4 / −23.1 / −36.5 / −55.1. All new and
reworked SFX pass the bake verification (no clipping, DC offset < 0.0003,
peaks ≤ −1.4 dBFS); `public/audio/` is 8.85 MB with 43 SFX names / 75 SFX
files. The full music and ambient verification numbers above are unchanged
because those files were not regenerated.

### Version 4: gale and bloom

`gale` and `bloom` were baked with
`python3 scripts/bake-audio.py --only sfx:gale,bloom` (two variations each,
`public/audio/sfx/gale_1.ogg` … `bloom_2.ogg`). A SHA-256 check over all 81
previously existing audio files (9 music, 1 ambience, 71 SFX) reported every
file unchanged; `manifest.json` and `.cache/audio/verify.json` were updated
with the four new entries and the rest preserved. Both sounds were matched to
the existing reaction sounds (`prism`, `steam`, `solarFlare`), which sit
around −16 to −19 LUFS (with the big one-shot `solarFlare` at −12 LUFS):

| File | Duration (s) | Peak dBFS | True peak dBTP | RMS dBFS | LUFS | DC offset | Size |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `sfx/gale_1.ogg` | 1.710 | −1.89 | −1.89 | −20.40 | −15.73 | 0.000071 | 19.0 KB |
| `sfx/gale_2.ogg` | 1.703 | −3.31 | −3.28 | −20.69 | −16.40 | 0.000120 | 19.2 KB |
| `sfx/bloom_1.ogg` | 1.784 | −2.58 | −2.49 | −17.07 | −16.29 | 0.000011 | 19.2 KB |
| `sfx/bloom_2.ogg` | 1.840 | −2.02 | −2.01 | −17.79 | −17.36 | 0.000002 | 19.3 KB |
| `sfx/prism_1.ogg` (reference) | 1.973 | −1.70 | −1.66 | −19.29 | −15.76 | 0.000001 | 23.4 KB |
| `sfx/steam_1.ogg` (reference) | 1.248 | −3.83 | −3.13 | −22.75 | −19.17 | 0.000000 | 16.6 KB |
| `sfx/solarFlare_1.ogg` (reference) | 2.350 | −0.95 | −0.92 | −17.03 | −12.26 | 0.000002 | 27.4 KB |

(`.cache/audio/verify.json` stores variant 1 as the representative entry;
variant 2 values above were measured directly with the same tools.) Both pass
the bake checks (no clipping, DC < 0.0002, true peak ≤ −1.9 dBTP), and their spectra
were inspected as `.cache/audio/spectrograms/gale_1.png` / `bloom_1.png`:
`gale` shows the rising suction band peaking at ~0.46 s followed by a soft
burst and decaying airy tail; `bloom` shows the continuous low D note, the
stick-slip creak pulses before ~0.35 s, the bright leafy pop onset and leaf
rustle tail. Runtime gains are `SFX_GAIN.gale = 0.78` and
`SFX_GAIN.bloom = 0.78` (same as `prism`), with modest music ducking
(`gale` 0.24, `bloom` 0.22) like the other reactions. The audio unit tests
(`vitest run src/audio/system.test.ts`) pass 7/7, including a check that both
new names and their two variants are present in the fallback manifest.

### Version 8a: Crystal Caves

Baked with `python3 scripts/bake-audio.py --only caves` (music, ambient and
the three new SFX); every one of the 85 pre-existing audio files matched its
SHA-256 before/after (`.cache/audio/c8a-pre-checksums.txt`) and the existing
manifest `music`, `ambient`, `sfx` and `version` entries are unchanged. The
new top-level `sets.caves` holds `explore`, `battle`, `boss` and `ambient`.

Music and ambience (`.cache/audio/verify.json`):

| File | Duration (s) | Peak dBFS | True peak dBTP | LUFS | Meadow counterpart LUFS | Δ LU | Seam jump | Seam / p99.9 | Head / tail RMS dBFS | DC offset |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `music/caves_explore.ogg` | 60.000 | −1.12 | −1.12 | −16.00 | −15.98 | −0.02 | 0.00633 | 0.063 | −19.46 / −24.78 | 0.000011 |
| `music/caves_battle_base.ogg` | 60.952 | −3.54 | −3.54 | −18.64 | −19.14 | +0.50 | 0.00241 | 0.054 | −16.99 / −24.22 | 0.000022 |
| `music/caves_battle_intensity.ogg` | 60.952 | −6.63 | −6.60 | −19.05 | −18.63 | −0.42 | 0.01941 | 0.367 | −19.46 / −19.34 | 0.000002 |
| `music/caves_boss_base.ogg` | 72.727 | −4.03 | −4.02 | −19.07 | −19.75 | +0.68 | 0.00513 | 0.129 | −16.52 / −21.22 | 0.000035 |
| `music/caves_boss_intensity.ogg` | 72.727 | −5.99 | −5.99 | −18.12 | −18.41 | +0.29 | 0.01137 | 0.190 | −20.51 / −18.69 | 0.000001 |
| `ambient/caves.ogg` | 24.000 | −6.35 | −6.35 | −21.14 | −21.05 | −0.09 | 0.01055 | 0.396 | −21.48 / −23.24 | 0.000007 |

- **Stem pairs (base + intensity sum):** `caves_battle` −16.02 LUFS /
  −2.10 dBTP (meadow battle −16.06 / −1.40, Δ +0.04 LU); `caves_boss` −16.03
  LUFS / −2.33 dBTP (meadow boss −16.05 / −1.56, Δ +0.02 LU). Every new
  track is within 0.7 LU of its meadow counterpart (target ≤ 1 LU); true
  peaks stay below −1.1 dBTP and no file clips.
- **Loop seams:** sample jumps across the wrap are 0.002–0.019 versus 99.9th
  percentile adjacent-sample deltas of 0.02–0.04, ratios 0.054–0.396 (all
  `loop_ok = true`). Around the join the last/first mean samples continue
  smoothly (e.g. `caves_explore`: last 3 −0.0324, −0.0305, −0.0295 → first 3
  −0.0338, −0.0353, −0.0381; join jump 0.00633 against local mean sample
  delta 0.00296). Head/tail RMS differences are just section dynamics
  (reprise ending into sparse intro), not seam steps.
- **Melody presence:** `caves_explore` 30/30 notes (theme passes at bars 3–10
  and 12–19), `caves_battle` 111/113 (98%), `caves_boss` 147/154 (96%); all
  above the script's 80% summary gate and the melody check passes.
- **Spectrograms** were rendered to `.cache/audio/spectrograms/`
  (`caves_explore.png`, `caves_battle_base.png`, `caves_battle_intensity.png`,
  `caves_boss_base.png`, `caves_boss_intensity.png`, `caves.png`,
  `crystalChime_1.png`, `resonance_1.png`, `rockfall_1.png`): cave explore
  shows sparse harp/celesta harmonics in long reverberant tails, battle/boss
  stems show section changes and dense low percussion, `caves.png` shows low
  hum, water wash and sparse wrapped drip transients, `crystalChime_1.png`
  warm bell partials, `resonance_1.png` four staggered bells over sustained
  low chord energy, `rockfall_1.png` initial crack, descending whoosh, crash
  and rubble crackles.

New SFX (variant 1 stored in `verify.json`; variant 2 measured with the same
tool):

| File | Duration (s) | Peak dBFS | True peak dBTP | LUFS | DC offset | Size |
| --- | --- | --- | --- | --- | --- | --- |
| `sfx/crystalChime_1.ogg` | 0.7771 | −2.37 | −2.37 | −13.82 | 0.000020 | 9.7 KB |
| `sfx/crystalChime_2.ogg` | 0.7771 | −2.52 | −2.51 | −17.32 | 0.000005 | 10.2 KB |
| `sfx/resonance_1.ogg` | 1.4200 | −1.67 | −1.67 | −14.79 | 0.000097 | 17.0 KB |
| `sfx/rockfall_1.ogg` | 0.9171 | −1.81 | −1.81 | −15.21 | 0.000108 | 13.7 KB |
| `sfx/rockfall_2.ogg` | 0.9419 | −1.59 | −1.56 | −15.23 | 0.000173 | 13.5 KB |

- **Size:** added 11 audio files (6,573,216 bytes) plus 1,310 manifest bytes =
  **6,574,526 bytes (6.57 MB)**, under the 7 MB budget. `public/audio/` now
  totals 15,426,253 bytes (15.43 MB) in 97 files: 14 music, 80 SFX files
  across 46 names, 2 ambience, `manifest.json`.
- **Bake verification:** `python3 scripts/bake-audio.py --only caves` exits
  with `Verification: all checks passed.`

### Ember Hollow (e8a)

Baked with `python3 scripts/bake-audio.py --only ember` (music, ambient and
four new SFX). Every one of the 96 pre-existing audio files matched its
SHA-256 before/after (`.cache/audio/e8a-pre-checksums.txt`; pre-bake manifest
copy `.cache/audio/manifest-pre-e8a.json`). Existing entries in `music`,
`sfx`, `ambient`, `sets.caves` and `version` are unchanged; the bake only
appended the four Ember SFX names to `sfx` and added `sets.ember` with
`explore`, `battle`, `boss` and `ambient`.

#### Music cue plan

| Cue | File(s) | Tempo / meter | Length | Arrangement |
| --- | --- | --- | --- | --- |
| Ember explore | `music/ember_explore.ogg` | 60 bpm, 3/4, 20 bars | 60.0 s loop | bars 0–1 dulcimer motif over soft horn/brass/cello pad and one hand drum; bars 2–9 dulcimer + santur plucks play `EMBER_THEME` over arpeggios, horn/brass pads, cello roots, sparse low congas/floor tom and off-beat anvil/metal bowl; bars 10–11 `C → Am` bridge; bars 12–19 reprise with cello lead an octave below the plucks and fuller off-beat metal/hand drums |
| Ember battle | `music/ember_battle_base.ogg`, `music/ember_battle_intensity.ogg` | 128 bpm, 4/4, 32 bars | 60.0 s loop | A (`EMBER_FAST`), B (`EMBER_B_MELODY` over `G D/F# Em C G D C Am`), half-time hammer breakdown (`D D C D D C G Am`), A″. Base: contrabass 8th ostinato, cello ostinato (sustained in B), trombone/tuba/horn/warm-brass swells and stabs, dulcimer 8th arpeggios, low hand-drum groove, off-beat ride-bell/triangle/cowbell; intensity: cello lead + horn lead on the theme, dulcimer doubling B/A″, warm brass chords/stabs, warm strings, horn pad, extra hand drums and metal accents |
| Ember boss | `music/ember_boss_base.ogg`, `music/ember_boss_intensity.ogg` | 132 bpm, 4/4, 40 bars | 72.7272 s loop | five 8-bar sections: A theme, heavier A theme, B lift, hammer-ritual breakdown (sparse giant timpani/floor-tom/anvil hits, low brass, dulcimer motif), A climax. Base: contrabass, cello, timpani, trombone, tuba, horns, hammered dulcimer plucks, low hand drums and off-beat anvil/metal bowl; intensity: cello lead + horn lead melodies, dulcimer doubling/arpeggios, warm brass, warm strings, horn pad, extra hand drums and metal accents |

All tracks use the meadow 1.5 s short reverb (`EMBER_WET` explore 0.34,
battle 0.24, boss 0.26) and warmth-tilted EQ (`EMBER_EQ`, treble shelves
−10.5 dB at 4.2 kHz for explore and −4.5 dB at 5 kHz for battle/boss plus
low-mids). Explore uses the circular limiter master; battle and boss use
the linked-limiter stem-pair master so base + intensity sit at −16 LUFS.

| File | Duration (s) | Peak dBFS | True peak dBTP | LUFS | Caves counterpart LUFS | Δ LU | Seam jump | Seam / p99.9 | Head / tail RMS dBFS | DC offset |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `music/ember_explore.ogg` | 60.000 | −0.99 | −0.98 | −16.00 | −16.00 | 0.00 | 0.00389 | 0.041 | −13.07 / −30.23 | 0.000011 |
| `music/ember_battle_base.ogg` | 60.000 | −0.95 | −0.84 | −18.29 | −18.64 | +0.35 | 0.00099 | 0.019 | −17.87 / −28.83 | 0.000063 |
| `music/ember_battle_intensity.ogg` | 60.000 | −6.50 | −6.49 | −19.84 | −19.05 | −0.79 | 0.00499 | 0.097 | −28.71 / −25.13 | 0.000002 |
| `music/ember_boss_base.ogg` | 72.727 | −2.09 | −2.09 | −19.50 | −19.07 | −0.43 | 0.00191 | 0.040 | −14.21 / −25.16 | 0.000068 |
| `music/ember_boss_intensity.ogg` | 72.727 | −5.51 | −5.51 | −18.68 | −18.12 | −0.56 | 0.00338 | 0.056 | −29.42 / −24.68 | 0.000002 |
| `ambient/ember.ogg` | 24.000 | −4.58 | −4.58 | −21.00 | caves ambient −21.14 (meadow −21.05) | +0.14 (+0.05) | 0.00453 | 0.641 | −19.41 / −20.91 | 0.000027 |

- **Loudness within 1 LU of every caves counterpart:** every music track is
  within 0.79 LU (explore 0.00, battle base +0.35, battle intensity −0.79,
  boss base −0.43, boss intensity −0.56); stem pairs **base + intensity**
  measure `ember_battle` −16.06 LUFS / −1.29 dBTP (caves_battle −16.02,
  Δ −0.04 LU) and `ember_boss` −16.05 LUFS / −1.59 dBTP (caves_boss −16.03,
  Δ −0.02 LU). `ambient/ember.ogg` is −21.00 LUFS, within 0.14 LU of
  `ambient/caves.ogg` (−21.14) and 0.05 LU of `ambient/meadow.ogg`
  (−21.05). These limits are enforced by the bake summary.
- **No clipping, clean DC:** every file peaks below −0.94 dBFS with true peak
  at or below −0.84 dBTP; DC offsets ≤ 0.00007 across Ember music/ambient.
- **Loop seams:** jump/p99.9 ratios 0.019–0.097 for music and 0.641 for the
  ambient (all `loop_ok = true`; the ambient's last/first samples continue
  smoothly: 0.03442, 0.03490, 0.03522, 0.03548 → 0.03495, 0.03498,
  0.03490, 0.03471 in the left channel). Ember explore's large head/tail RMS span is the
  loop's transient-framed intro downbeat versus the decaying reprise tail,
  not a seam step; the seam jump is 0.00389 against normal sample deltas.
- **Melody presence:** `ember_explore` 30/30 theme notes, `ember_battle`
  112/112 (A, B, A″), `ember_boss` 153/153 (A, A, B, A).
- **Spectrograms** (`.cache/audio/spectrograms/ember_explore.png`,
  `ember_battle_base.png`, `ember_battle_intensity.png`,
  `ember_boss_base.png`, `ember_boss_intensity.png`, `ember.png`): visible
  pluck/horn/cello harmonic lines and vertical dulcimer plucks in explore,
  section changes at 15/30/45 s in battle/boss, the darker sparse breakdown
  in both intensity stems, and the ambient's steady low rumble band
  (<150 Hz), slow swell bands, sparse vertical pop/crackle transients and
  dark high frequencies. Octave-band balance is close to the caves tracks
  after the warmth EQ (e.g. ember_battle_base vs caves_battle_base in
  20–120/120–500/500–2k/2–5k/5–12k/12–22k Hz: −2.8/−4.5/−9.5/−18.6/−29.2/
  −44.9 vs −3.3/−4.1/−8.8/−20.6/−30.6/−45.1 dB rel).

#### `ambient/ember.ogg`

24.0 s seamless stereo loop at −21.00 LUFS. Components are all written
circularly: deep slow lava rumble (low-band noise around 42 Hz plus
breathing 36/48/54/72 Hz sub tones with integer-cycle 1–3 cycles/loop
swells), sparse wrapped lava pops with soft low-mid crackles (16 pops +
34 ticks/24 s), far crater wind (band-passed noise around 260 Hz with slow
2/5/9 cycles/loop gusts plus a faint 900 Hz air column) and a circular
1.7 s warm reverb, each channel with small L/R offsets. There is no
constant hiss: energy is predominantly low (octave bands 0–60/60–150/
150–400/400–1000/1000–2500/2500–5000/5000–12000/>12k Hz:
−1.3/−7.2/−12.8/−17.0/−32.8/−55.7/−63.0/−74.1 dB rel) and 0.4 s windows
above 4 kHz measure median −91.1 dBFS (p10 −106.5, p90 −76.1, min −109.8,
max −72.7 dBFS), with the high-band energy appearing only in sparse
crackles/pops (large window-to-window spread), not a steady noise floor.

#### New SFX (both variants measured)

| File | Duration (s) | Peak dBFS | True peak dBTP | LUFS | RMS dBFS | DC offset | Size |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `sfx/lavaHarden_1.ogg` | 0.6971 | −2.13 | −1.75 | −14.10 | −16.06 | 0.000026 | 10.9 KB |
| `sfx/lavaHarden_2.ogg` | 0.6971 | −2.53 | −2.43 | −12.61 | −15.04 | 0.000023 | 10.9 KB |
| `sfx/glassShatter_1.ogg` | 0.7971 | −2.13 | −2.14 | −18.20 | −16.42 | 0.000062 | 11.2 KB |
| `sfx/glassShatter_2.ogg` | 0.7971 | −1.71 | −1.66 | −18.37 | −16.17 | 0.000342 | 11.5 KB |
| `sfx/lavaSurge_1.ogg` | 1.4000 | −1.49 | −1.46 | −15.57 | −14.80 | 0.000119 | 16.9 KB |
| `sfx/lavaSurge_2.ogg` | 1.4000 | −2.05 | −2.04 | −15.72 | −15.04 | 0.000033 | 16.7 KB |
| `sfx/kettleWhistle_1.ogg` | 1.2000 | −2.50 | −2.50 | −10.67 | −10.90 | 0.000105 | 8.1 KB |
| `sfx/kettleWhistle_2.ogg` | 1.2000 | −2.47 | −2.47 | −10.56 | −10.81 | 0.000147 | 8.2 KB |

- `lavaHarden` (0.70 s): band-swept stuttering sizzle noise with granular
  crackles for the first ~0.25 s, handing over to a clear glassy bell ring
  of D6/A6/D7 (variant 2: E6/B6/E7) partials with 2× and 2.76× glass
  partials. 50 ms spectral centroid moves from ~4.3 kHz sizzle to a steady
  ~1.6 kHz ring; dominant band 500–2000 Hz; decays cleanly by 0.70 s.
- `glassShatter` (0.80 s): 44→124 Hz low thump with a soft second harmonic,
  shaped 1.2–4.8 kHz burst and 600–2800 Hz body, 20–24 short glass-shard
  partials (D-major pentatonic highs with a 2.37× inharmonic partial) and
  two soft tinkle bursts, low-passed at 5.4 kHz. Energy by band is
  0–120 Hz −2.4 dB rel, 500–2000 −5.2, 2–4k −10.0, 4–8k −21.8, >8k −39.8
  (bright but smooth, not harsh).
- `lavaSurge` (1.40 s): rising SVF band-pass rush sweeping ~130→1050 Hz
  under a swelling envelope, 50→90 Hz rising sub rumble, 36–42 rising
  bubbles and 26–30 crackles; 50 ms RMS climbs from about −30 dBFS in the
  first 0.1 s to −15 dBFS around 0.8–1.15 s and ends near −14 dBFS, and the
  sweep visibly rises in the spectrogram.
- `kettleWhistle` (1.20 s): gliding sine with soft second harmonic,
  5.8–6.2 Hz vibrato, small end lift, soft breath/chuff noise and damped
  short reverb, low-passed steeply at 1.75 kHz. Pitch rises 590→890 Hz
  (variant 2: 630→940 Hz), the 50 ms spectral centroid rises from ~611 Hz
  to ~890 Hz (2: ~657→949 Hz) over the track (~865 Hz at 0.8 s in variant 1),
  and it is genuinely below 3 kHz: measured maximum
  frequency above −80 dB of peak is 2713 Hz (variant 2: 2855 Hz), energy
  above 3 kHz is −119.7 dB relative (variant 2: −118.0 dB), peak −2.5 dBFS.

#### Size and verification

- **Size:** added 14 audio files (6,295,332 bytes) plus 1,473 manifest bytes =
  **6,296,805 bytes (6.30 MB)**, under the 7 MB budget. `public/audio/` now
  totals 21,723,058 bytes (21.72 MB) in 111 files: 19 music, 88 SFX files
  across 50 names, 3 ambience, `manifest.json`.
- **Bake verification:** `python3 scripts/bake-audio.py --only ember` exits
  with `Verification: all checks passed.`

### Known limits

- Everything was verified by measurement and spectrogram inspection, not by
  listening; subjective balance between instruments and SFX is tuned by
  level measurements and the runtime gain map.
- Individual battle/boss stems are intentionally quieter than −16 LUFS because
  the pair is mastered so the **sum** hits −16 LUFS.
- The ambient bed is intentionally below music loudness (−21 LUFS file) and
  follows the music slider curve; SFX are peak-normalised rather than
  LUFS-normalised because many are shorter than an EBU loudness integration
  window, and their relative mix is set by `SFX_GAIN` in `src/audio/config.ts`.
- `denied` is deliberately quiet and short (0.17 s); its max 50 ms RMS is only
  ~1.9 dB above title music at the default slider, though its peak is ~12 dB
  above the music RMS.
- `hit`/`critHit`/`hitHeavy` are tonal-noise composites verified by spectrum
  and levels rather than by ear; the subjective "punch" remains a judgement
  call.
- `gale` and `bloom` were likewise tuned by measured level/spectrum, not by
  ear; `bloom` has more low-frequency RMS than `prism` at a similar LUFS
  because of its sustained warm low note.
- Ember Hollow music, ambience and SFX were also verified by measurement
  and spectrogram inspection, not by listening. `ember_battle_intensity` is
  at the wide end of the ±1 LU window (−0.79 LU vs caves intensity) because
  the melodies live on cello/horn while the base carries the low end.
- `ambient/ember.ogg`'s seam jump/p99.9 ratio (0.641) is higher than the
  caves (0.396) and meadow (0.353) beds though still below its own p99.9
  adjacent-sample delta (loop_ok true); it comes from low-frequency rumble
  slope at the wrap, not a step.
- `kettleWhistle` is a sustained tone (unlike the decaying chimes), so with
  the shared peak-normalisation convention it measures −10.7 LUFS; its
  runtime gain in `SFX_GAIN` should keep it sweet rather than dominant.
- Ember explore keeps more 2–12 kHz energy than caves explore even after
  the warmth EQ (relative octave bands 2–5 kHz −12.1 vs −16.5 dB, 5–12 kHz
  −28.0 vs −32.9 dB), coming from dulcimer/santur pluck attack; its 12–22
  kHz air band matches the caves' (−56.5 dB rel) and it has no harsh
  narrow resonance.
