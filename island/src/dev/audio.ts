import type { MusicSet, MusicState, SfxName } from '../core/contracts.ts';
import { createAudio } from '../audio/index.ts';
import type { AudioSystemExt } from '../audio/index.ts';
import { SFX_VARIANTS, musicSliderDb, sfxSliderDb } from '../audio/config.ts';

const audio = createAudio() as AudioSystemExt;

const MUSIC_ITEMS: Array<{ state: MusicState; label: string; meta: string; badge?: string; badgeClass?: string }> = [
  { state: 'title', label: 'Title', meta: '72 bpm · 3/4 · 16 bars', badge: 'harp + celesta' },
  { state: 'explore', label: 'Explore', meta: '96 bpm · 3/4 · 32 bars', badge: 'flute + clarinet' },
  { state: 'battle', label: 'Battle', meta: '138 bpm · 4/4 · 32 bars', badge: '2 stems', badgeClass: 'gold' },
  { state: 'boss', label: 'Boss', meta: '150 bpm · 4/4 · 48 bars', badge: '2 stems', badgeClass: 'gold' },
  { state: 'victory', label: 'Victory', meta: '8 s fanfare → calm loop', badge: 'D major' },
  { state: 'defeat', label: 'Defeat', meta: '6 s solo oboe', badge: 'B minor' },
  { state: 'none', label: 'Silence', meta: 'crossfade out', badge: '' },
];

const SFX_GROUPS: Array<{ title: string; names: SfxName[] }> = [
  { title: 'UI & movement', names: ['uiHover', 'uiClick', 'uiPick', 'footstep', 'dodge', 'swap'] },
  {
    title: 'Combat',
    names: ['swing1', 'swing2', 'swing3', 'hit', 'critHit', 'hitHeavy', 'hurt', 'enemyFaint', 'heroFaint', 'warn'],
  },
  { title: 'Feedback', names: ['abilityReady', 'denied', 'tutorialStep'] },
  {
    title: 'Elements',
    names: ['fireCast', 'fireBurst', 'waterCast', 'waterBurst', 'lightCast', 'lightBurst', 'windCast', 'earthSlam'],
  },
  {
    title: 'Reactions & magic',
    names: [
      'steam',
      'prism',
      'solarFlare',
      'gale',
      'bloom',
      'heal',
      'tameLoop',
      'tameSuccess',
      'bridge',
      'barrier',
      'arenaClear',
    ],
  },
  { title: 'Crystal Caves', names: ['crystalChime', 'resonance', 'rockfall'] },
  { title: 'Boss & stings', names: ['bossRoar', 'bossCharge', 'bossPhase', 'victory', 'defeat'] },
];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

const app = document.getElementById('app');
if (!app) throw new Error('audio dev page: #app missing');

// ---- header ---------------------------------------------------------------
const header = el('header', 'top');
const brand = el('div', 'brand');
brand.append(el('div', 'mark', '♪'));
const titleWrap = el('div');
titleWrap.append(el('h1', '', 'Skybound Meadow · Audio Lab'));
titleWrap.append(
  el(
    'p',
    'subtitle',
    'Original score for two stages, two-stem battles, ambient beds and 46 synthesised SFX. Every control below is live.'
  )
);
brand.append(titleWrap);
const topRight = el('div', 'top-right');
const statusPill = el('div', 'pill');
const statusDot = el('span', 'dot');
const statusText = el('span', '', 'Audio locked');
statusPill.append(statusDot, statusText);
const enableBtn = el('button', 'enable-btn', 'Enable audio');
topRight.append(statusPill, enableBtn);
header.append(brand, topRight);
app.append(header);

// ---- main layout ----------------------------------------------------------
const layout = el('div', 'layout');
app.append(layout);

// Music card
const musicCard = el('section', 'card');
musicCard.append(el('h2', '', '♫ Music'));
musicCard.append(
  el(
    'p',
    'hint',
    'Crossfades are quantised to the outgoing track’s next bar line. Battle and Boss run two synchronised stems: base + intensity.'
  )
);
const musicGrid = el('div', 'music-grid');
const musicButtons = new Map<MusicState, HTMLButtonElement>();
for (const item of MUSIC_ITEMS) {
  const btn = el('button', 'music-btn');
  const name = el('span', 'name');
  name.append(el('span', '', item.label));
  if (item.badge) name.append(el('span', `badge ${item.badgeClass ?? ''}`, item.badge));
  btn.append(name, el('span', 'meta', item.meta));
  btn.dataset.state = item.state;
  btn.addEventListener('click', () => {
    void ensureUnlocked().then(() => {
      audio.setMusic(item.state);
      appendLog(`music → ${item.state}`, 'ok');
      refresh();
    });
  });
  musicButtons.set(item.state, btn);
  musicGrid.append(btn);
}
musicCard.append(musicGrid);
const setRow = el('div', 'inline-btns');
setRow.style.marginTop = '10px';
const setButtons = new Map<MusicSet, HTMLButtonElement>();
const SET_ITEMS: Array<{ id: MusicSet; label: string }> = [
  { id: 'meadow', label: 'Meadow set' },
  { id: 'caves', label: 'Caves set' },
];
for (const item of SET_ITEMS) {
  const btn = el('button', 'mini-btn', item.label);
  btn.dataset.set = item.id;
  btn.addEventListener('click', () => {
    void ensureUnlocked().then(() => {
      void audio.setMusicSet(item.id).then(() => {
        appendLog(`music set → ${item.id}`, 'ok');
        refresh();
      });
    });
  });
  setButtons.set(item.id, btn);
  setRow.append(btn);
}
musicCard.append(setRow);
const nowPanel = el('div', 'now-panel');
const nowTop = el('div', 'now-top');
const nowTitle = el('div', 'now-title', 'Now playing: —');
const nowMeta = el('div', 'now-meta', '—');
nowTop.append(nowTitle, nowMeta);
const barTrack = el('div', 'bar-track');
const barFill = el('div', 'bar-fill');
barTrack.append(barFill);
const nowFiles = el('div', 'now-files', 'No track loaded yet.');
nowPanel.append(nowTop, barTrack, nowFiles);
musicCard.append(nowPanel);
const featureRow = el('div', 'feature-row');
for (const text of [
  'gapless loops',
  'bar-line crossfades',
  'linked stem limiter',
  'title-first lazy decode',
  'perceptual volume curve',
  'meadow + caves sets',
  '−16 LUFS · OGG q5',
]) {
  featureRow.append(el('span', 'chip', text));
}
musicCard.append(featureRow);
layout.append(musicCard);

// Mixer / stems / ambience card
const mixerCard = el('section', 'card');
mixerCard.append(el('h2', '', '◈ Mixer, stems & listener'));
mixerCard.append(
  el(
    'p',
    'hint',
    'Intensity blends the second stem in battle and boss. Listener position drives distance attenuation and stereo pan. Ambience follows the music slider.'
  )
);
const controls = el('div', 'controls');

function sliderRow(
  label: string,
  min: number,
  max: number,
  value: number,
  format: (v: number) => string,
  onInput: (v: number) => void,
  onChange?: (v: number) => void
): { row: HTMLDivElement; input: HTMLInputElement; output: HTMLOutputElement } {
  const row = el('div', 'row');
  const head = el('div', 'row-head');
  const lab = el('label', '', label);
  const out = el('output', '', format(value));
  head.append(lab, out);
  const input = el('input');
  input.type = 'range';
  input.min = String(min);
  input.max = String(max);
  input.step = '1';
  input.value = String(value);
  input.setAttribute('aria-label', label);
  input.addEventListener('input', () => {
    const v = Number(input.value);
    out.textContent = format(v);
    onInput(v);
  });
  if (onChange) input.addEventListener('change', () => onChange(Number(input.value)));
  row.append(head, input);
  return { row, input, output: out };
}

// intensity
const intensityRow = sliderRow(
  'Intensity (battle / boss)',
  0,
  100,
  45,
  (v) => `${v}%`,
  (v) => {
    audio.setIntensity(v / 100);
  },
  (v) => appendLog(`intensity → ${v}%`)
);
const intensityBtns = el('div', 'inline-btns');
const autoIntensityBtn = el('button', 'mini-btn', 'Auto intensity');
autoIntensityBtn.addEventListener('click', () => {
  audio.setIntensity(null);
  appendLog('intensity → auto', 'ok');
});
const intensityFullBtn = el('button', 'mini-btn', 'Full intensity');
intensityFullBtn.addEventListener('click', () => {
  audio.setIntensity(1);
  intensityRow.input.value = '100';
  intensityRow.output.textContent = '100%';
  appendLog('intensity → 100%', 'ok');
});
intensityBtns.append(autoIntensityBtn, intensityFullBtn);
controls.append(intensityRow.row, intensityBtns);

// ambience
const ambienceRow = sliderRow(
  'Ambience bed (wind + birdsong)',
  0,
  100,
  100,
  (v) => `${v}%`,
  (v) => {
    audio.setAmbience(v / 100);
  }
);
controls.append(ambienceRow.row);

// volumes
let musicVol = 70;
let sfxVol = 85;
const formatMusicVol = (v: number): string => {
  const db = musicSliderDb(v / 100);
  return v <= 0 ? '0% · −∞ dB' : `${v}% · ${db.toFixed(1)} dB`;
};
const formatSfxVol = (v: number): string => {
  const db = sfxSliderDb(v / 100);
  return v <= 0 ? '0% · −∞ dB' : `${v}% · ${db.toFixed(1)} dB`;
};
const pushVolumes = (): void => {
  audio.setVolumes({ music: musicVol / 100, sfx: sfxVol / 100 });
};
const musicVolRow = sliderRow('Music volume (effective gain)', 0, 100, musicVol, formatMusicVol, (v) => {
  musicVol = v;
  pushVolumes();
});
const sfxVolRow = sliderRow('SFX volume (effective gain)', 0, 100, sfxVol, formatSfxVol, (v) => {
  sfxVol = v;
  pushVolumes();
});
controls.append(musicVolRow.row, sfxVolRow.row);

const muteBtn = el('button', 'mini-btn', 'Mute master');
let muted = false;
muteBtn.addEventListener('click', () => {
  muted = !muted;
  audio.setMuted(muted);
  muteBtn.classList.toggle('on', muted);
  muteBtn.textContent = muted ? 'Unmute master' : 'Mute master';
  appendLog(muted ? 'master muted' : 'master unmuted');
});
controls.append(muteBtn);

// listener
let listenerX = 0;
let listenerZ = 0;
const listenerXRow = sliderRow(
  'Listener X',
  -15,
  15,
  listenerX,
  (v) => `${v} m`,
  (v) => {
    listenerX = v;
    audio.setListener(listenerX, listenerZ);
  }
);
const listenerZRow = sliderRow(
  'Listener Z',
  -15,
  15,
  listenerZ,
  (v) => `${v} m`,
  (v) => {
    listenerZ = v;
    audio.setListener(listenerX, listenerZ);
  }
);
const listenerBtns = el('div', 'listener-btns');
const listenerPresets: Array<{ label: string; x: number; z: number }> = [
  { label: 'Hit at origin', x: 0, z: 0 },
  { label: 'Hit 8 m right', x: 8, z: 0 },
  { label: 'Hit 8 m left', x: -8, z: 0 },
  { label: 'Hit 28 m away', x: 28, z: 0 },
];
for (const preset of listenerPresets) {
  const btn = el('button', 'mini-btn', preset.label);
  btn.addEventListener('click', () => {
    void ensureUnlocked().then(() => {
      audio.setListener(listenerX, listenerZ);
      audio.play('hit', { x: preset.x, z: preset.z });
      appendLog(`hit at (${preset.x}, ${preset.z}) · listener (${listenerX}, ${listenerZ})`);
    });
  });
  listenerBtns.append(btn);
}
controls.append(listenerXRow.row, listenerZRow.row, listenerBtns);

// stop loops
const stopLoopsBtn = el('button', 'mini-btn danger', 'Stop looping SFX (tameLoop)');
stopLoopsBtn.addEventListener('click', () => {
  audio.stop('tameLoop');
  appendLog('stop tameLoop', 'ok');
});
controls.append(stopLoopsBtn);
mixerCard.append(controls);
layout.append(mixerCard);

// ---- status card ----------------------------------------------------------
const statusCard = el('section', 'card');
statusCard.append(el('h2', '', '◉ Runtime state'));
statusCard.append(
  el(
    'p',
    'hint',
    'Live Web Audio diagnostics. All playback is lazy-decoded; missing files are reported here and never throw.'
  )
);
const stats = el('div', 'stats');
const statValues: Record<string, HTMLSpanElement> = {};
const statKeys: Array<[string, string]> = [
  ['set', 'Music set'],
  ['state', 'Music state'],
  ['context', 'Context'],
  ['buffers', 'Buffers loaded'],
  ['voices', 'Voices active'],
  ['intensity', 'Intensity'],
  ['duck', 'Music duck'],
  ['ambience', 'Ambience'],
  ['bar', 'Bar length'],
  ['gain', 'Music gain'],
  ['files', 'Current files'],
  ['errors', 'Errors'],
];
for (const [key, label] of statKeys) {
  const cell = el('div', 'stat');
  const value = el('span', '', '—');
  cell.append(el('span', '', label), value);
  statValues[key] = value;
  stats.append(cell);
}
statusCard.append(stats);
const logPanel = el('div', 'log-panel');
statusCard.append(logPanel);
app.append(statusCard);

// ---- SFX card -------------------------------------------------------------
const sfxCard = el('section', 'card sfx-card');
sfxCard.append(el('h2', '', '♬ Sound effects'));
sfxCard.append(
  el(
    'p',
    'hint',
    'Every SfxName in the contract. Common sounds have 2–3 variants; playback adds ±4% pitch jitter, bounded voices per sound (crystals chime quietly together) and 28 total.'
  )
);
const sfxGroups = el('div', 'sfx-groups');
const sfxButtons = new Map<SfxName, HTMLButtonElement>();
for (const group of SFX_GROUPS) {
  const wrap = el('div');
  wrap.append(el('p', 'sfx-group-title', group.title));
  const grid = el('div', 'sfx-grid');
  for (const name of group.names) {
    const btn = el('button', 'sfx-btn');
    btn.append(el('span', '', name), el('span', 'v', `×${SFX_VARIANTS[name]}`));
    btn.title = `Play ${name}`;
    btn.addEventListener('click', () => {
      void ensureUnlocked().then(() => {
        audio.play(name);
        appendLog(`sfx → ${name}`, 'ok');
        btn.classList.add('firing');
        setTimeout(() => btn.classList.remove('firing'), 160);
        refresh();
      });
    });
    sfxButtons.set(name, btn);
    grid.append(btn);
  }
  wrap.append(grid);
  sfxGroups.append(wrap);
}
sfxCard.append(sfxGroups);
app.append(sfxCard);

const footer = el('p', 'foot', 'FluidR3_GM.sf2 (MIT) · score & SFX baked from scripts/bake-audio.py');
app.append(footer);

// ---- logging / state ------------------------------------------------------
interface LogEntry {
  text: string;
  tone: string;
  time: string;
}
const logs: LogEntry[] = [];

function appendLog(text: string, tone = ''): void {
  const now = new Date();
  const stamp = now.toTimeString().slice(0, 8);
  logs.unshift({ text, tone, time: stamp });
  if (logs.length > 9) logs.length = 9;
  renderLog();
}

function renderLog(): void {
  logPanel.textContent = '';
  if (logs.length === 0) {
    const line = el('div', '', 'Ready. Click “Enable audio”, then try a music state or any SFX.');
    logPanel.append(line);
    return;
  }
  for (const entry of logs) {
    const line = el('div', entry.tone, `${entry.time}  ${entry.text}`);
    logPanel.append(line);
  }
}

let unlockPromise: Promise<void> | null = null;
let unlockedOnce = false;

function ensureUnlocked(): Promise<void> {
  if (!unlockPromise) {
    unlockPromise = audio
      .unlock()
      .then(() => {
        unlockedOnce = true;
        enableBtn.classList.add('ready');
        enableBtn.textContent = 'Audio enabled';
        appendLog('audio context unlocked', 'ok');
        refresh();
      })
      .catch(() => {
        appendLog('unlock failed', 'err');
      });
  }
  return unlockPromise;
}

enableBtn.addEventListener('click', () => {
  void ensureUnlocked();
});

function refresh(): void {
  const d = audio.debugState();
  const on = d.unlocked && d.contextState === 'running';
  statusDot.classList.toggle('on', on);
  statusText.textContent = on
    ? `Audio running · ${d.currentState} · ${d.musicSet}`
    : d.unlocked
      ? 'Audio starting…'
      : 'Audio locked';
  statValues.set.textContent = d.musicSet;
  statValues.state.textContent = `${d.currentState} (want ${d.musicState})`;
  statValues.context.textContent = d.contextState;
  statValues.buffers.textContent = `${d.loadedBuffers} loaded${d.failedBuffers ? ` · ${d.failedBuffers} failed` : ''}${d.pendingLoads ? ` · ${d.pendingLoads}…` : ''}`;
  const voiceNames = Object.entries(d.voicesByName)
    .map(([k, v]) => `${k}:${v}`)
    .join(' ');
  statValues.voices.textContent = `${d.voices} / 28${voiceNames ? ` · ${voiceNames}` : ''}`;
  statValues.intensity.textContent = `${Math.round(d.intensity * 100)}%${d.manualIntensity === null ? ' auto' : ' manual'}`;
  statValues.duck.textContent = d.duck.toFixed(2);
  statValues.ambience.textContent = `${d.ambience.toFixed(2)}${d.ambienceStarted ? '' : ' (loading)'}`;
  statValues.bar.textContent = d.barDur > 0 ? `${d.barDur.toFixed(3)} s` : '—';
  statValues.gain.textContent =
    d.effectiveMusicGain > 0 ? `${(20 * Math.log10(d.effectiveMusicGain)).toFixed(1)} dB` : '−∞ dB';
  statValues.files.textContent = d.currentFiles.length
    ? d.currentFiles.map((f) => f.replace('music/', '')).join(', ')
    : '—';
  statValues.errors.textContent = d.errors.length ? `${d.errors.length} (see log)` : '0';
  for (const [state, btn] of musicButtons) {
    btn.classList.toggle('active', state === d.musicState || (state === d.currentState && d.currentState !== 'none'));
  }
  for (const [set, btn] of setButtons) btn.classList.toggle('on', set === d.musicSet);
  const meta = MUSIC_ITEMS.find((m) => m.state === d.currentState);
  nowTitle.textContent = `Now playing: ${meta ? meta.label : d.currentState} · ${d.musicSet}`;
  nowMeta.textContent = meta ? meta.meta : '—';
  let progress = 0;
  if (d.barDur > 0 && d.currentState !== 'none') {
    if (d.contextTime < d.musicStartTime) {
      progress = 0;
      if (d.currentState === 'victory') {
        nowMeta.textContent = `${meta ? meta.meta : ''} · fanfare`;
      } else {
        nowMeta.textContent = `${meta ? meta.meta : ''} · starts in ${(d.musicStartTime - d.contextTime).toFixed(2)} s`;
      }
    } else {
      progress = ((d.contextTime - d.musicStartTime) % d.barDur) / d.barDur;
    }
  }
  barFill.style.width = `${Math.max(0, Math.min(100, progress * 100)).toFixed(1)}%`;
  nowFiles.textContent = d.currentFiles.length ? d.currentFiles.join('  ·  ') : 'Silence — nothing playing.';
  if (d.manualIntensity === null && document.activeElement !== intensityRow.input) {
    const pct = Math.round(d.intensity * 100);
    intensityRow.input.value = String(pct);
    intensityRow.output.textContent = `${pct}%`;
  }
  if (
    d.errors.length > 0 &&
    logs.length > 0 &&
    !logs.some((l) => l.tone === 'err' && l.text.includes(d.errors[d.errors.length - 1]))
  ) {
    // Surface runtime errors without spamming the log every refresh.
    const lastErr = d.errors[d.errors.length - 1];
    if (!lastErr.startsWith('manifest: ')) appendLog(`error: ${lastErr}`, 'err');
  }
}

renderLog();
refresh();

let lastTime = performance.now();
let refreshAccum = 0;
function frame(now: number): void {
  const dt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;
  audio.update(dt);
  refreshAccum += dt;
  if (refreshAccum >= 0.15) {
    refreshAccum = 0;
    refresh();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Expose for automated checks and screenshots.
const win = window as unknown as Record<string, unknown>;
win.__audio = audio;
win.__createAudio = createAudio;
win.__audioLogs = logs;
win.__audioSfxNames = Object.keys(SFX_VARIANTS);
win.__audioUnlockedOnce = (): boolean => unlockedOnce;
