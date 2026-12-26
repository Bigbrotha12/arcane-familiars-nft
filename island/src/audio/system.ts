import type { AudioSystem, MusicSet, MusicState, SfxName } from '../core/contracts.ts';
import {
  BIG_HITS,
  CAVES_FOOTSTEP_ECHO,
  DEFAULT_LISTENER_REF,
  MAX_VOICES_PER_SOUND,
  MAX_VOICES_TOTAL,
  MUSIC_SET_CROSSFADE,
  PITCH_JITTER,
  SFX_GAIN,
  SFX_NAMES,
  SFX_VOICE_LIMITS,
  ambientEntryFor,
  mergeManifest,
  fallbackManifest,
  musicEntryFor,
  musicSliderGain,
  setFileList,
  sfxSliderGain,
  isMusicSet,
} from './config.ts';
import type { AudioManifest, MusicEntry, SfxEntry } from './config.ts';

export interface AudioDebugState {
  unlocked: boolean;
  contextState: string;
  manifestLoaded: boolean;
  musicState: MusicState;
  musicSet: MusicSet;
  currentState: MusicState;
  currentFiles: string[];
  loadedBuffers: number;
  failedBuffers: number;
  pendingLoads: number;
  voices: number;
  voicesByName: Record<string, number>;
  intensity: number;
  manualIntensity: number | null;
  duck: number;
  ambience: number;
  ambienceStarted: boolean;
  listener: { x: number; z: number };
  volumes: { music: number; sfx: number };
  effectiveMusicGain: number;
  effectiveSfxGain: number;
  musicBusValue: number;
  sfxBusValue: number;
  ambienceTarget: number;
  musicSourceCount: number;
  muted: boolean;
  barDur: number;
  musicStartTime: number;
  contextTime: number;
  crossfadeDelay: number;
  currentEnded: boolean;
  lastPlay: { name: string; gain: number; pan: number; rate: number; positioned: boolean } | null;
  buses: { music: boolean; sfx: boolean; ambience: boolean; compressor: boolean };
  errors: string[];
}

export interface AudioSystemExt extends AudioSystem {
  setIntensity(value: number | null): void;
  setAmbience(level: number): void;
  createDebugAnalyser(bus?: 'master' | 'music' | 'sfx' | 'ambience'): AnalyserNode | null;
  debugState(): AudioDebugState;
}

export interface AudioOptions {
  base?: string;
}

interface Voice {
  id: number;
  name: SfxName;
  source: AudioBufferSourceNode;
  gain: GainNode;
  baseGain: number;
  panner: StereoPannerNode | null;
  loop: boolean;
  startedAt: number;
  dead: boolean;
}

interface ActiveTrack {
  state: MusicState;
  set: MusicSet;
  entry: MusicEntry;
  trackGain: GainNode;
  intensityGain: GainNode | null;
  sources: AudioBufferSourceNode[];
  startTime: number;
  barDur: number;
  loop: boolean;
  fadeIn: number;
  intensity: number;
  appliedIntensity: number;
  ended: boolean;
}

interface DuckEnvelope {
  start: number;
  amount: number;
  hold: number;
  release: number;
}

interface AmbienceVoice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  set: MusicSet;
}

function isSetState(state: MusicState): boolean {
  return state === 'explore' || state === 'battle' || state === 'boss';
}

const AMBIENT_BASE: Record<MusicState, number> = {
  title: 0.7,
  explore: 0.75,
  battle: 0.28,
  boss: 0.25,
  victory: 0.55,
  defeat: 0.4,
  ending: 0.35,
  none: 0.55,
};

function clamp(value: number, lo: number, hi: number): number {
  if (!Number.isFinite(value)) return lo;
  return Math.max(lo, Math.min(hi, value));
}

/** The file asked for, or any that is there. */
function pickVariant<T extends { file: string }>(loaded: readonly T[], files: readonly string[], variant?: number): T {
  if (variant !== undefined) {
    const wanted = loaded.find((l) => l.file === files[variant]);
    if (wanted) return wanted;
  }
  return loaded[Math.floor(Math.random() * loaded.length)]!;
}

function defaultBase(): string {
  try {
    if (typeof document !== 'undefined' && document.baseURI) {
      return new URL('audio/', document.baseURI).href;
    }
  } catch {
    /* fall through */
  }
  return '/audio/';
}

export class AudioEngine implements AudioSystemExt {
  private base: string;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private musicGain: GainNode | null = null;
  private musicDuck: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambienceBus: GainNode | null = null;

  private unlocked = false;
  private unlockPromise: Promise<void> | null = null;
  private touchMode = false;
  private manifestLoaded = false;
  private ready = false;
  private pendingSetLoad: MusicSet | null = null;
  private manifest: AudioManifest = fallbackManifest();
  private desiredMusic: MusicState = 'title';
  private musicSet: MusicSet = 'meadow';
  private appliedSet: MusicSet = 'meadow';
  private currentState: MusicState = 'none';
  private current: ActiveTrack | null = null;
  private switchToken = 0;
  private setToken = 0;
  private lastCrossfadeDelay = 0;

  private buffers = new Map<string, AudioBuffer>();
  private failed = new Set<string>();
  private loading = new Map<string, Promise<AudioBuffer | null>>();
  private releaseTimers = new Map<MusicSet, ReturnType<typeof setTimeout>>();
  private voices: Voice[] = [];
  private nextVoiceId = 1;

  private listener = { x: 0, z: 0 };
  private volumes = { music: 0.7, sfx: 0.85 };
  private muted = false;

  private intensity = 0.45;
  private manualIntensity: number | null = null;
  private combatHeat = 0.35;
  private duckState: DuckEnvelope = { start: -10, amount: 0, hold: 0, release: 0.1 };

  private ambienceLevel = 1;
  private ambienceStarted = false;
  private ambienceSource: AudioBufferSourceNode | null = null;
  private ambienceSet: MusicSet | null = null;
  private ambienceVoices: AmbienceVoice[] = [];
  private ambienceToken = 0;

  private prefetchStarted = false;
  private errors: string[] = [];
  private lastPlay: { name: string; gain: number; pan: number; rate: number; positioned: boolean } | null = null;

  constructor(options: AudioOptions = {}) {
    this.base = options.base ?? defaultBase();
    if (!this.base.endsWith('/')) this.base += '/';
  }

  isRunning(): boolean {
    return !!this.ctx && (this.ctx.state as string) === 'running';
  }

  setTouchMode(on: boolean): void {
    this.touchMode = on;
  }

  // -------------------------------------------------------------------------
  // Unlock / graph
  // -------------------------------------------------------------------------
  unlock(): Promise<void> {
    if (!this.unlockPromise) {
      this.unlockPromise = this.doUnlock();
      return this.unlockPromise;
    }
    return this.unlockPromise.then(async () => {
      try {
        if (this.ctx && (this.ctx.state as string) !== 'running') await this.ctx.resume();
      } catch {
        /* ignore */
      }
    });
  }

  private async doUnlock(): Promise<void> {
    try {
      const w =
        typeof window !== 'undefined'
          ? (window as unknown as {
              AudioContext?: typeof AudioContext;
              webkitAudioContext?: typeof AudioContext;
            })
          : null;
      const Ctor = w?.AudioContext ?? w?.webkitAudioContext;
      if (!Ctor) {
        this.unlocked = true;
        this.ready = true;
        return;
      }
      let ctx: AudioContext;
      if (this.touchMode) {
        try {
          ctx = new Ctor({ latencyHint: 'interactive', sampleRate: 32000 });
        } catch {
          ctx = new Ctor({ latencyHint: 'interactive' });
        }
      } else {
        ctx = new Ctor({ latencyHint: 'interactive' });
      }
      this.ctx = ctx;
      this.setupGraph(ctx);
      this.unlocked = true;
      try {
        if ((ctx.state as string) !== 'running') await ctx.resume();
      } catch {
        /* ignore */
      }
      await this.loadManifest();
      this.manifestLoaded = true;
      // Title music is decoded before anything else is fetched.
      const state = this.desiredMusic;
      if (state !== 'none') {
        const titleEntry = this.manifest.music.title;
        if (titleEntry) await this.preloadMusicEntry(titleEntry);
      }
      const pendingSet = this.pendingSetLoad;
      this.pendingSetLoad = null;
      if (pendingSet && pendingSet === this.musicSet) await this.loadSet(pendingSet);
      if (state !== 'none') await this.performSwitch(state);
      this.appliedSet = this.musicSet;
      this.ready = true;
      this.updateAmbienceTarget();
      void this.ensureAmbience();
      this.schedulePrefetch();
    } catch (err) {
      this.ready = true;
      this.unlocked = true;
      this.recordError('unlock', err);
    }
  }

  private setupGraph(ctx: AudioContext): void {
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 1;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 18;
    compressor.ratio.value = 3.5;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.25;
    master.connect(compressor);
    compressor.connect(ctx.destination);

    const musicGain = ctx.createGain();
    musicGain.gain.value = musicSliderGain(this.volumes.music);
    const musicDuck = ctx.createGain();
    musicDuck.gain.value = 1;
    musicGain.connect(musicDuck);
    musicDuck.connect(master);

    const sfxGain = ctx.createGain();
    sfxGain.gain.value = sfxSliderGain(this.volumes.sfx);
    sfxGain.connect(master);

    const ambienceBus = ctx.createGain();
    ambienceBus.gain.value = 0;
    ambienceBus.connect(master);

    this.master = master;
    this.compressor = compressor;
    this.musicGain = musicGain;
    this.musicDuck = musicDuck;
    this.sfxGain = sfxGain;
    this.ambienceBus = ambienceBus;
  }

  private recordError(where: string, err: unknown): void {
    const text = err instanceof Error ? err.message : String(err);
    if (this.errors.length < 24) this.errors.push(`${where}: ${text.slice(0, 160)}`);
  }

  // -------------------------------------------------------------------------
  // Loading
  // -------------------------------------------------------------------------
  private async loadManifest(): Promise<void> {
    try {
      const res = await fetch(`${this.base}manifest.json`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const raw: unknown = await res.json();
      this.manifest = mergeManifest(raw);
    } catch (err) {
      this.manifest = fallbackManifest();
      this.recordError('manifest', err);
    }
  }

  private loadBuffer(relPath: string): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(relPath);
    if (cached) return Promise.resolve(cached);
    const pending = this.loading.get(relPath);
    if (pending) return pending;
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve(null);
    const promise = (async (): Promise<AudioBuffer | null> => {
      try {
        const res = await fetch(this.base + relPath);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.arrayBuffer();
        const buffer = await ctx.decodeAudioData(data);
        this.buffers.set(relPath, buffer);
        this.failed.delete(relPath);
        return buffer;
      } catch (err) {
        if (!this.failed.has(relPath)) {
          this.failed.add(relPath);
          this.recordError(`load ${relPath}`, err);
        }
        return null;
      } finally {
        this.loading.delete(relPath);
      }
    })();
    this.loading.set(relPath, promise);
    return promise;
  }

  private async preloadMusicEntry(entry: MusicEntry): Promise<boolean> {
    const paths = [...entry.files];
    if (entry.fanfare) paths.push(entry.fanfare);
    await Promise.all(paths.map((p) => this.loadBuffer(p)));
    return entry.files.every((f) => this.buffers.has(f));
  }

  private async loadSet(set: MusicSet): Promise<void> {
    const paths = setFileList(this.manifest, set);
    await Promise.all(paths.map((path) => this.loadBuffer(path)));
  }

  private schedulePrefetch(): void {
    if (this.prefetchStarted) return;
    this.prefetchStarted = true;
    const queue: string[] = [];
    for (const name of SFX_NAMES) {
      for (const file of this.manifest.sfx[name].files) queue.push(file);
    }
    for (const state of ['title', 'explore', 'battle', 'boss', 'victory', 'defeat', 'ending'] as const) {
      const entry = this.manifest.music[state];
      if (!entry) continue;
      if (entry.fanfare) queue.push(entry.fanfare);
      for (const file of entry.files) queue.push(file);
    }
    for (const ambient of Object.values(this.manifest.ambient)) {
      for (const file of ambient.files) queue.push(file);
    }
    const meadowFiles = new Set(setFileList(this.manifest, 'meadow'));
    const step = (index: number): void => {
      if (index >= queue.length || !this.ctx) return;
      const path = queue[index];
      if (meadowFiles.has(path) && this.musicSet !== 'meadow') {
        step(index + 1);
        return;
      }
      if (this.buffers.has(path)) {
        step(index + 1);
        return;
      }
      void this.loadBuffer(path).then(() => {
        if (!this.ctx) return;
        if (meadowFiles.has(path) && this.musicSet !== 'meadow') this.buffers.delete(path);
        const wait = path.startsWith('sfx/') ? 12 : 35;
        setTimeout(() => step(index + 1), wait);
      });
    };
    setTimeout(() => step(0), 50);
  }

  // -------------------------------------------------------------------------
  // Music
  // -------------------------------------------------------------------------
  setMusic(state: MusicState): void {
    try {
      if (!state || !['title', 'explore', 'battle', 'boss', 'victory', 'defeat', 'ending', 'none'].includes(state))
        return;
      if (this.desiredMusic === state && this.currentState === state) {
        const cur = this.current;
        if (cur && !cur.ended && (!isSetState(state) || cur.set === this.musicSet)) return;
        if (state === 'none') return;
      }
      this.desiredMusic = state;
      if (!this.ready || !this.ctx || !this.manifestLoaded) return;
      void this.performSwitch(state);
    } catch (err) {
      this.recordError('setMusic', err);
    }
  }

  setMusicSet(set: MusicSet): Promise<void> {
    try {
      if (!isMusicSet(set)) return Promise.resolve();
      this.musicSet = set;
      this.cancelRelease(set);
      if (!this.ready || !this.ctx || !this.manifestLoaded) {
        this.pendingSetLoad = set;
        return Promise.resolve();
      }
      const token = ++this.setToken;
      return this.applyMusicSet(set, token);
    } catch (err) {
      this.recordError('setMusicSet', err);
      return Promise.resolve();
    }
  }

  private async applyMusicSet(set: MusicSet, token: number): Promise<void> {
    try {
      await this.loadSet(set);
      if (token !== this.setToken || this.musicSet !== set) {
        if (this.musicSet !== set && this.appliedSet !== set && !this.releaseTimers.has(set)) {
          this.releaseSetBuffers(set, true);
        }
        return;
      }
      const state = this.desiredMusic;
      const setSpecific = isSetState(state);
      const previousSet = this.appliedSet;
      const changed = previousSet !== set;
      if (changed) {
        const cur = this.current;
        const inSync =
          state === 'none' || (!!cur && !cur.ended && this.currentState === state && (!setSpecific || cur.set === set));
        if (!inSync) {
          await this.performSwitch(state, { crossfade: MUSIC_SET_CROSSFADE, fromSetLoad: true });
          if (token !== this.setToken || this.musicSet !== set) return;
        }
        void this.startAmbienceForSet(set, MUSIC_SET_CROSSFADE);
        this.scheduleRelease(previousSet, MUSIC_SET_CROSSFADE + 0.05);
        this.appliedSet = set;
      } else {
        if (state !== 'none') {
          const cur = this.current;
          const needsSwitch = !cur || cur.ended || this.currentState !== state || (setSpecific && cur.set !== set);
          if (needsSwitch) {
            await this.performSwitch(state, {
              crossfade: cur ? MUSIC_SET_CROSSFADE : undefined,
              fromSetLoad: true,
            });
            if (token !== this.setToken || this.musicSet !== set) return;
          }
        }
        void this.ensureAmbience();
      }
    } catch (err) {
      this.recordError('setMusicSet', err);
    }
  }

  private cancelRelease(set: MusicSet): void {
    const timer = this.releaseTimers.get(set);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.releaseTimers.delete(set);
    }
  }

  private scheduleRelease(set: MusicSet, delaySeconds: number): void {
    if (set === this.musicSet && set === this.appliedSet) return;
    this.cancelRelease(set);
    const timer = setTimeout(
      () => {
        this.releaseTimers.delete(set);
        if (this.musicSet === set || this.appliedSet === set) return;
        if (this.current && !this.current.ended && isSetState(this.current.state) && this.current.set === set) return;
        this.releaseSetBuffers(set, false);
      },
      Math.max(0, delaySeconds * 1000)
    );
    this.releaseTimers.set(set, timer);
  }

  private releaseSetBuffers(set: MusicSet, force: boolean): void {
    if (!force && (this.musicSet === set || this.appliedSet === set)) return;
    const active = new Set([
      ...setFileList(this.manifest, this.musicSet),
      ...setFileList(this.manifest, this.appliedSet),
    ]);
    for (const file of setFileList(this.manifest, set)) {
      if (active.has(file)) continue;
      this.buffers.delete(file);
    }
  }

  private async performSwitch(
    state: MusicState,
    options: { crossfade?: number; fromSetLoad?: boolean } = {}
  ): Promise<void> {
    const token = ++this.switchToken;
    if (state === 'none') {
      const cur = this.current;
      this.current = null;
      this.currentState = 'none';
      if (cur && this.ctx) this.fadeOutTrack(cur, this.ctx.currentTime, 0.35);
      this.updateAmbienceTarget();
      return;
    }
    const entry = musicEntryFor(this.manifest, this.musicSet, state);
    if (!entry) {
      const cur = this.current;
      this.current = null;
      this.currentState = state;
      if (cur && this.ctx) this.fadeOutTrack(cur, this.ctx.currentTime, options.crossfade ?? 0.35);
      this.updateAmbienceTarget();
      return;
    }
    let available: boolean;
    if (options.fromSetLoad && isSetState(state)) {
      available = entry.files.every((file) => this.buffers.has(file));
    } else {
      available = await this.preloadMusicEntry(entry);
      if (token !== this.switchToken || this.desiredMusic !== state || !this.ctx) return;
    }
    if (token !== this.switchToken || this.desiredMusic !== state || !this.ctx) return;
    if (!available) {
      const cur = this.current;
      this.current = null;
      this.currentState = state;
      if (cur) this.fadeOutTrack(cur, this.ctx.currentTime, options.crossfade ?? 0.35);
      this.updateAmbienceTarget();
      return;
    }
    this.startTrack(state, entry, token, options.crossfade);
    this.updateAmbienceTarget();
  }

  private barDuration(entry: MusicEntry): number {
    if (!entry.bars || !entry.bpm) return 0;
    const total = entry.duration ?? (entry.bars * entry.beatsPerBar * 60) / entry.bpm;
    return total / entry.bars;
  }

  private startTrack(state: MusicState, entry: MusicEntry, token: number, crossfade?: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain) return;
    const now = ctx.currentTime;
    const old = this.current;

    // Crossfade lands on the old track's next bar line unless a set switch overrides it.
    let delay = 0;
    if (crossfade === undefined && old && old.loop && old.barDur > 0 && now >= old.startTime) {
      const phase = (now - old.startTime) % old.barDur;
      delay = phase < old.barDur * 0.1 ? 0 : old.barDur - phase;
    }
    const startAt = now + delay + 0.03;
    const barDur = this.barDuration(entry);
    const fade =
      crossfade !== undefined && old
        ? crossfade
        : old
          ? Math.min(1.0, Math.max(0.3, barDur > 0 ? barDur * 0.35 : 0.5))
          : 0.2;
    this.lastCrossfadeDelay = delay;

    const trackGain = ctx.createGain();
    trackGain.gain.value = 0;
    trackGain.connect(this.musicGain);

    const track: ActiveTrack = {
      state,
      set: this.musicSet,
      entry,
      trackGain,
      intensityGain: null,
      sources: [],
      startTime: startAt,
      barDur: 0,
      loop: false,
      fadeIn: fade,
      intensity: 0,
      appliedIntensity: 0,
      ended: false,
    };

    if (state === 'victory' && entry.fanfare) {
      const fanfareBuf = this.buffers.get(entry.fanfare);
      const loopBuf = this.buffers.get(entry.files[0]);
      if (!loopBuf) {
        try {
          trackGain.disconnect();
        } catch {
          /* ignore */
        }
        return;
      }
      trackGain.gain.setValueAtTime(0, startAt);
      trackGain.gain.linearRampToValueAtTime(1, startAt + Math.min(0.2, fade));
      let loopStart = startAt;
      if (fanfareBuf) {
        const fanfareSrc = ctx.createBufferSource();
        fanfareSrc.buffer = fanfareBuf;
        const fanfareGain = ctx.createGain();
        fanfareGain.gain.value = 0;
        fanfareSrc.connect(fanfareGain);
        fanfareGain.connect(trackGain);
        const fanfareDur = fanfareBuf.duration || entry.fanfareDuration || 8;
        loopStart = startAt + Math.max(0.5, fanfareDur - 0.8);
        fanfareSrc.start(startAt);
        fanfareGain.gain.setValueAtTime(0, startAt);
        fanfareGain.gain.linearRampToValueAtTime(1, startAt + 0.15);
        fanfareGain.gain.setValueAtTime(1, loopStart);
        fanfareGain.gain.linearRampToValueAtTime(0, loopStart + 0.8);
        track.sources.push(fanfareSrc);
        this.safeStop(fanfareSrc, loopStart + 0.9);
      }
      const loopSrc = ctx.createBufferSource();
      loopSrc.buffer = loopBuf;
      loopSrc.loop = true;
      const loopGain = ctx.createGain();
      loopGain.gain.value = 0;
      loopSrc.connect(loopGain);
      loopGain.connect(trackGain);
      if (fanfareBuf) {
        loopGain.gain.setValueAtTime(0, startAt);
        loopGain.gain.setValueAtTime(0, loopStart);
        loopGain.gain.linearRampToValueAtTime(1, loopStart + 0.8);
        loopSrc.start(loopStart);
      } else {
        loopGain.gain.setValueAtTime(0, startAt);
        loopGain.gain.linearRampToValueAtTime(1, startAt + fade);
        loopSrc.start(startAt);
      }
      track.sources.push(loopSrc);
      track.startTime = loopStart;
      track.barDur = barDur;
      track.loop = true;
    } else if (entry.loop) {
      const loaded: AudioBuffer[] = [];
      for (const file of entry.files) {
        const buf = this.buffers.get(file);
        if (buf) loaded.push(buf);
      }
      if (loaded.length === 0) {
        try {
          trackGain.disconnect();
        } catch {
          /* ignore */
        }
        return;
      }
      trackGain.gain.setValueAtTime(0, startAt);
      trackGain.gain.linearRampToValueAtTime(1, startAt + fade);
      if (entry.stems && loaded.length >= 2) {
        const baseSrc = ctx.createBufferSource();
        baseSrc.buffer = loaded[0];
        baseSrc.loop = true;
        baseSrc.connect(trackGain);
        const intensityGain = ctx.createGain();
        const initial = state === 'boss' ? 0.55 : 0.45;
        intensityGain.gain.value = initial;
        const intSrc = ctx.createBufferSource();
        intSrc.buffer = loaded[1];
        intSrc.loop = true;
        intSrc.connect(intensityGain);
        intensityGain.connect(trackGain);
        baseSrc.start(startAt);
        intSrc.start(startAt);
        track.sources.push(baseSrc, intSrc);
        track.intensityGain = intensityGain;
        track.intensity = initial;
        track.appliedIntensity = initial;
        this.intensity = initial;
        this.manualIntensity = null;
        this.combatHeat = 0;
      } else {
        const src = ctx.createBufferSource();
        src.buffer = loaded[0];
        src.loop = true;
        src.connect(trackGain);
        src.start(startAt);
        track.sources.push(src);
      }
      track.startTime = startAt;
      track.barDur = barDur;
      track.loop = true;
    } else {
      const buf = this.buffers.get(entry.files[0]);
      if (!buf) {
        try {
          trackGain.disconnect();
        } catch {
          /* ignore */
        }
        return;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(trackGain);
      trackGain.gain.setValueAtTime(0, startAt);
      trackGain.gain.linearRampToValueAtTime(1, startAt + 0.15);
      src.onended = () => {
        track.ended = true;
      };
      src.start(startAt);
      track.sources.push(src);
      track.startTime = 0;
      track.barDur = 0;
      track.loop = false;
    }

    if (old) this.fadeOutTrack(old, startAt, fade);
    this.current = track;
    this.currentState = state;
    void token;
  }

  private fadeOutTrack(track: ActiveTrack, startAt: number, fade: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const param = track.trackGain.gain;
    try {
      if (now < track.startTime - 0.02) {
        param.cancelScheduledValues(now);
        param.setValueAtTime(0, now);
        for (const src of track.sources) this.safeStop(src, now + 0.03);
        track.ended = true;
        return;
      }
      const start = Math.max(now, startAt);
      let level = 1;
      if (track.fadeIn > 0 && start < track.startTime + track.fadeIn) {
        level = clamp((start - track.startTime) / track.fadeIn, 0, 1);
      }
      this.holdParam(param, now);
      if (start > now + 0.02) {
        param.setValueAtTime(level, start);
        param.linearRampToValueAtTime(0, start + fade);
      } else {
        param.linearRampToValueAtTime(0, now + fade);
      }
      const stopAt = start + fade + 0.08;
      for (const src of track.sources) this.safeStop(src, stopAt);
      track.ended = true;
    } catch (err) {
      this.recordError('fadeOut', err);
    }
  }

  private holdParam(param: AudioParam, now: number): void {
    const extended = param as AudioParam & { cancelAndHoldAtTime?: (time: number) => AudioParam };
    if (typeof extended.cancelAndHoldAtTime === 'function') {
      extended.cancelAndHoldAtTime(now);
    } else {
      const value = param.value;
      param.cancelScheduledValues(now);
      param.setValueAtTime(value, now);
    }
  }

  private safeStop(source: AudioBufferSourceNode, when: number): void {
    try {
      source.stop(when);
    } catch {
      try {
        source.disconnect();
      } catch {
        /* ignore */
      }
    }
  }

  // -------------------------------------------------------------------------
  // SFX
  // -------------------------------------------------------------------------
  play(name: SfxName, options: { x?: number; z?: number; gain?: number; pitch?: number; variant?: number } = {}): void {
    try {
      const ctx = this.ctx;
      if (!this.unlocked || !ctx || !this.sfxGain) return;
      const entry: SfxEntry | undefined = this.manifest.sfx[name];
      if (!entry) return;

      this.duckFor(name);

      const active = this.voices.filter((v) => !v.dead);
      const same = active.filter((v) => v.name === name);
      const perSound = SFX_VOICE_LIMITS[name] ?? MAX_VOICES_PER_SOUND;
      if (same.length >= perSound) {
        this.stopVoice(same[0], 0.025);
      }
      if (active.length >= MAX_VOICES_TOTAL) {
        const pool = this.voices.filter((v) => !v.dead);
        const victim = pool.find((v) => !v.loop) ?? pool[0];
        if (victim) this.stopVoice(victim, 0.025);
      }

      const loaded: Array<{ file: string; buffer: AudioBuffer }> = [];
      for (const file of entry.files) {
        if (!this.buffers.has(file)) void this.loadBuffer(file);
        const buffer = this.buffers.get(file);
        if (buffer) loaded.push({ file, buffer });
      }
      if (loaded.length === 0) return;
      const pick = pickVariant(loaded, entry.files, options.variant);

      let gain = (entry.gain || SFX_GAIN[name] || 0.7) * (options.gain ?? 1);
      let pan = 0;
      const hasPos = options.x !== undefined || options.z !== undefined;
      if (hasPos) {
        const dx = (options.x ?? 0) - this.listener.x;
        const dz = (options.z ?? 0) - this.listener.z;
        const dist = Math.hypot(dx, dz);
        const ref = DEFAULT_LISTENER_REF;
        gain *= 1 / (1 + Math.pow(dist / ref, 1.6));
        if (dist > 55) gain *= Math.max(0, 1 - (dist - 55) / 20);
        pan = clamp(dx / 14, -1, 1);
      }
      gain = clamp(gain, 0, 4);
      if (gain <= 0.001) return;
      const baseGain = gain;

      const now = ctx.currentTime;
      if (name === 'crystalChime') {
        const alive = this.voices.filter((v) => !v.dead && v.name === name);
        const total = alive.length + 1;
        const scale = 1 / total;
        for (const v of alive) {
          try {
            v.gain.gain.setTargetAtTime(v.baseGain * scale, now, 0.015);
          } catch {
            /* ignore */
          }
        }
        gain = clamp(baseGain * scale, 0, 4);
      }

      const basePitch = options.pitch !== undefined && Number.isFinite(options.pitch) ? options.pitch : 1;
      const jitter = 1 + (Math.random() * 2 - 1) * PITCH_JITTER;
      const rate = clamp(basePitch * jitter, 0.5, 2.5);
      this.lastPlay = {
        name,
        gain: Math.round(gain * 1000) / 1000,
        pan: Math.round(pan * 1000) / 1000,
        rate: Math.round(rate * 1000) / 1000,
        positioned: hasPos,
      };

      const spawn = (startAt: number, playRate: number, voiceGain: number, base: number): void => {
        const source = ctx.createBufferSource();
        source.buffer = pick.buffer;
        source.playbackRate.value = playRate;
        source.loop = entry.loop;

        const gainNode = ctx.createGain();
        let panner: StereoPannerNode | null = null;
        if (typeof ctx.createStereoPanner === 'function') {
          panner = ctx.createStereoPanner();
          panner.pan.value = pan;
        }
        source.connect(gainNode);
        if (panner) {
          gainNode.connect(panner);
          panner.connect(this.sfxGain!);
        } else {
          gainNode.connect(this.sfxGain!);
        }

        if (entry.loop) {
          gainNode.gain.setValueAtTime(0, startAt);
          gainNode.gain.linearRampToValueAtTime(voiceGain, startAt + 0.05);
        } else {
          gainNode.gain.value = voiceGain;
        }

        const voice: Voice = {
          id: this.nextVoiceId++,
          name,
          source,
          gain: gainNode,
          baseGain: base,
          panner,
          loop: entry.loop,
          startedAt: startAt,
          dead: false,
        };
        this.voices.push(voice);
        source.onended = () => {
          voice.dead = true;
          try {
            source.disconnect();
          } catch {
            /* ignore */
          }
          try {
            gainNode.disconnect();
          } catch {
            /* ignore */
          }
          if (panner) {
            try {
              panner.disconnect();
            } catch {
              /* ignore */
            }
          }
          const idx = this.voices.indexOf(voice);
          if (idx >= 0) this.voices.splice(idx, 1);
        };
        source.start(startAt);
      };

      spawn(now, rate, gain, baseGain);
      if (name === 'footstep' && this.musicSet === 'caves' && !entry.loop) {
        const echoGain = clamp(baseGain * CAVES_FOOTSTEP_ECHO.gain, 0, 4);
        const echoRate = clamp(rate * CAVES_FOOTSTEP_ECHO.pitch, 0.5, 2.5);
        spawn(now + CAVES_FOOTSTEP_ECHO.delay, echoRate, echoGain, echoGain);
      }
    } catch (err) {
      this.recordError(`play ${name}`, err);
    }
  }

  stop(name: SfxName): void {
    try {
      if (!this.ctx) return;
      for (const voice of [...this.voices]) {
        if (voice.name === name && voice.loop && !voice.dead) {
          this.stopVoice(voice, 0.06);
        }
      }
    } catch (err) {
      this.recordError(`stop ${name}`, err);
    }
  }

  private stopVoice(voice: Voice, fade: number): void {
    if (voice.dead || !this.ctx) return;
    voice.dead = true;
    const now = this.ctx.currentTime;
    try {
      const g = voice.gain.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(Math.max(0, g.value), now);
      g.linearRampToValueAtTime(0, now + fade);
      voice.source.stop(now + fade + 0.01);
    } catch {
      try {
        voice.source.stop();
      } catch {
        /* ignore */
      }
    }
  }

  private duckFor(name: SfxName): void {
    const spec = BIG_HITS[name];
    if (!spec) return;
    this.duck(spec.amount, spec.hold, spec.release);
    if (this.current && this.current.intensityGain) {
      this.combatHeat = Math.min(1, this.combatHeat + spec.intensity * 2.2);
      this.intensity = clamp(this.intensity + spec.intensity, 0, 1);
    } else {
      this.combatHeat = Math.min(1, this.combatHeat + spec.intensity);
    }
  }

  private duck(amount: number, hold: number, release: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicDuck) return;
    const now = ctx.currentTime;
    const param = this.musicDuck.gain;
    try {
      const current = this.duckFactorAt(now);
      this.holdParam(param, now);
      param.setValueAtTime(current, now);
      param.linearRampToValueAtTime(1 - amount, now + 0.015);
      param.setValueAtTime(1 - amount, now + 0.015 + hold);
      param.linearRampToValueAtTime(1, now + 0.015 + hold + release);
      this.duckState = { start: now + 0.015, amount, hold, release };
    } catch (err) {
      this.recordError('duck', err);
    }
  }

  private duckFactorAt(now: number): number {
    const d = this.duckState;
    const down = 0.015;
    if (now >= d.start + d.hold + d.release) return 1;
    if (now < d.start) {
      const t = 1 - (d.start - now) / down;
      return 1 - d.amount * clamp(t, 0, 1);
    }
    if (now < d.start + d.hold) return 1 - d.amount;
    const t = (now - (d.start + d.hold)) / d.release;
    return 1 - d.amount * (1 - clamp(t, 0, 1));
  }

  // -------------------------------------------------------------------------
  // Ambience
  // -------------------------------------------------------------------------
  private ensureAmbience(): Promise<void> {
    if (this.ambienceSet === this.musicSet && this.ambienceSource) return Promise.resolve();
    return this.startAmbienceForSet(this.musicSet, 0);
  }

  private async startAmbienceForSet(set: MusicSet, crossfade: number): Promise<void> {
    const token = ++this.ambienceToken;
    try {
      const ctx = this.ctx;
      if (!ctx || !this.ambienceBus) return;
      const ambient = ambientEntryFor(this.manifest, set);
      if (!ambient || ambient.files.length === 0) {
        if (this.ambienceSet !== set) this.silenceAmbience(crossfade);
        return;
      }
      const buffer = await this.loadBuffer(ambient.files[0]);
      if (token !== this.ambienceToken || this.musicSet !== set || !this.ctx || !this.ambienceBus) return;
      if (this.ambienceSet === set && this.ambienceSource) return;
      if (!buffer) {
        this.silenceAmbience(crossfade);
        return;
      }
      const now = ctx.currentTime;
      const fade = crossfade > 0 ? crossfade : 0;
      const gain = ctx.createGain();
      gain.gain.value = fade > 0 ? 0 : 1;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = ambient.loop;
      src.connect(gain);
      gain.connect(this.ambienceBus);
      if (fade > 0) {
        gain.gain.setValueAtTime(0, now);
        gain.gain.linearRampToValueAtTime(1, now + fade);
      }
      const oldVoices = this.ambienceVoices;
      this.ambienceVoices = [];
      this.fadeOutAmbienceVoices(oldVoices, now, crossfade > 0 ? crossfade : 0.05);
      const voice: AmbienceVoice = { source: src, gain, set };
      src.onended = () => {
        try {
          gain.disconnect();
        } catch {
          /* ignore */
        }
        const idx = this.ambienceVoices.indexOf(voice);
        if (idx >= 0) this.ambienceVoices.splice(idx, 1);
      };
      src.start(now);
      this.ambienceVoices.push(voice);
      this.ambienceSource = src;
      this.ambienceSet = set;
      this.ambienceStarted = true;
      this.updateAmbienceTarget();
    } catch (err) {
      this.recordError('ambience', err);
    }
  }

  private fadeOutAmbienceVoices(voices: AmbienceVoice[], now: number, fade: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    for (const voice of voices) {
      try {
        this.holdParam(voice.gain.gain, now);
        voice.gain.gain.linearRampToValueAtTime(0, now + fade);
        this.safeStop(voice.source, now + fade + 0.05);
        voice.source.onended = () => {
          try {
            voice.gain.disconnect();
          } catch {
            /* ignore */
          }
        };
      } catch {
        /* ignore */
      }
    }
  }

  private silenceAmbience(fade: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    this.fadeOutAmbienceVoices(this.ambienceVoices, ctx.currentTime, fade > 0 ? fade : 0.05);
    this.ambienceVoices = [];
    this.ambienceSource = null;
    this.ambienceSet = null;
    this.ambienceStarted = false;
  }

  private ambienceGainTarget(): number {
    const base = AMBIENT_BASE[this.currentState] ?? 0.3;
    return base * this.ambienceLevel * musicSliderGain(this.volumes.music);
  }

  private updateAmbienceTarget(): void {
    const ctx = this.ctx;
    if (!ctx || !this.ambienceBus) return;
    this.applyGainLive(this.ambienceBus.gain, this.ambienceGainTarget(), ctx.currentTime, 0.5);
  }

  private applyGainLive(param: AudioParam, value: number, now: number, tau: number): void {
    try {
      this.holdParam(param, now);
      if (value <= 0.00001) {
        param.linearRampToValueAtTime(0, now + 0.025);
        param.setValueAtTime(0, now + 0.03);
      } else {
        param.setTargetAtTime(value, now, tau);
      }
    } catch {
      /* ignore */
    }
  }

  setAmbience(level: number): void {
    this.ambienceLevel = clamp(level, 0, 1);
    this.updateAmbienceTarget();
  }

  // -------------------------------------------------------------------------
  // Mixer / listener / update
  // -------------------------------------------------------------------------
  setListener(x: number, z: number): void {
    if (Number.isFinite(x)) this.listener.x = x;
    if (Number.isFinite(z)) this.listener.z = z;
  }

  setVolumes(volumes: { music: number; sfx: number }): void {
    try {
      if (volumes && Number.isFinite(volumes.music)) this.volumes.music = clamp(volumes.music, 0, 1);
      if (volumes && Number.isFinite(volumes.sfx)) this.volumes.sfx = clamp(volumes.sfx, 0, 1);
      const ctx = this.ctx;
      if (!ctx) return;
      const now = ctx.currentTime;
      if (this.musicGain) this.applyGainLive(this.musicGain.gain, musicSliderGain(this.volumes.music), now, 0.03);
      if (this.sfxGain) this.applyGainLive(this.sfxGain.gain, sfxSliderGain(this.volumes.sfx), now, 0.03);
      this.updateAmbienceTarget();
    } catch (err) {
      this.recordError('setVolumes', err);
    }
  }

  setMuted(muted: boolean): void {
    try {
      this.muted = Boolean(muted);
      const ctx = this.ctx;
      if (!ctx || !this.master) return;
      this.applyGainLive(this.master.gain, this.muted ? 0 : 1, ctx.currentTime, 0.02);
    } catch (err) {
      this.recordError('setMuted', err);
    }
  }

  setIntensity(value: number | null): void {
    if (value === null || value === undefined || !Number.isFinite(value)) {
      this.manualIntensity = null;
      return;
    }
    this.manualIntensity = clamp(value, 0, 1);
  }

  update(dt: number): void {
    try {
      const ctx = this.ctx;
      if (!ctx) return;
      const step = clamp(dt, 0, 0.25);
      const cur = this.current;
      if (cur && cur.intensityGain && !cur.ended) {
        if (this.manualIntensity !== null) {
          this.intensity += (this.manualIntensity - this.intensity) * Math.min(1, step * 6);
        } else {
          this.combatHeat = Math.max(0, this.combatHeat - step * 0.04);
          const elapsed = Math.max(0, ctx.currentTime - cur.startTime);
          const rise = Math.min(1, elapsed / 18);
          const target = 0.45 + 0.55 * Math.min(1, Math.max(this.combatHeat, rise));
          this.intensity += (target - this.intensity) * Math.min(1, step * 1.2);
        }
        this.intensity = clamp(this.intensity, 0, 1);
        if (Math.abs(this.intensity - cur.appliedIntensity) > 0.004) {
          cur.intensityGain.gain.setTargetAtTime(this.intensity, ctx.currentTime, 0.12);
          cur.appliedIntensity = this.intensity;
          cur.intensity = this.intensity;
        }
      }
      if (this.voices.length > MAX_VOICES_TOTAL * 2) {
        this.voices = this.voices.filter((v) => !v.dead);
      }
    } catch (err) {
      this.recordError('update', err);
    }
  }

  debugState(): AudioDebugState {
    const voicesByName: Record<string, number> = {};
    let active = 0;
    for (const v of this.voices) {
      if (v.dead) continue;
      active++;
      voicesByName[v.name] = (voicesByName[v.name] ?? 0) + 1;
    }
    const loaded = this.buffers.size;
    const failed = this.failed.size;
    const ctx = this.ctx;
    const now = ctx ? ctx.currentTime : 0;
    return {
      unlocked: this.unlocked,
      contextState: ctx ? ctx.state : 'none',
      manifestLoaded: this.manifestLoaded,
      musicState: this.desiredMusic,
      musicSet: this.musicSet,
      currentState: this.currentState,
      currentFiles: this.current ? [...this.current.entry.files] : [],
      loadedBuffers: loaded,
      failedBuffers: failed,
      pendingLoads: this.loading.size,
      voices: active,
      voicesByName,
      intensity: this.intensity,
      manualIntensity: this.manualIntensity,
      duck: this.duckFactorAt(now),
      ambience: this.ambienceBus ? this.ambienceBus.gain.value : 0,
      ambienceStarted: this.ambienceStarted,
      listener: { ...this.listener },
      volumes: { ...this.volumes },
      effectiveMusicGain: musicSliderGain(this.volumes.music),
      effectiveSfxGain: sfxSliderGain(this.volumes.sfx),
      musicBusValue: this.musicGain ? this.musicGain.gain.value : 0,
      sfxBusValue: this.sfxGain ? this.sfxGain.gain.value : 0,
      ambienceTarget: this.ambienceGainTarget(),
      musicSourceCount: this.current ? this.current.sources.length : 0,
      muted: this.muted,
      barDur: this.current ? this.current.barDur : 0,
      musicStartTime: this.current ? this.current.startTime : 0,
      contextTime: now,
      crossfadeDelay: this.lastCrossfadeDelay,
      currentEnded: this.current ? this.current.ended : false,
      lastPlay: this.lastPlay ? { ...this.lastPlay } : null,
      buses: {
        music: this.musicGain !== null && this.musicDuck !== null,
        sfx: this.sfxGain !== null,
        ambience: this.ambienceBus !== null,
        compressor: this.compressor !== null,
      },
      errors: [...this.errors],
    };
  }

  createDebugAnalyser(bus: 'master' | 'music' | 'sfx' | 'ambience' = 'master'): AnalyserNode | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    const source =
      bus === 'master'
        ? this.compressor
        : bus === 'music'
          ? this.musicGain
          : bus === 'sfx'
            ? this.sfxGain
            : this.ambienceBus;
    if (!source) return null;
    try {
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0;
      const sink = ctx.createGain();
      sink.gain.value = 0;
      source.connect(analyser);
      analyser.connect(sink);
      sink.connect(ctx.destination);
      return analyser;
    } catch (err) {
      this.recordError('analyser', err);
      return null;
    }
  }
}
