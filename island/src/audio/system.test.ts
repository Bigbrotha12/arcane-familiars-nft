import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AudioSystem, MusicState, SfxName } from '../core/contracts.ts';
import { createAudio } from './index.ts';
import type { AudioSystemExt } from './system.ts';
import {
  fallbackManifest,
  musicSliderGain,
  sfxSliderGain,
  MUSIC_TRIM_DB,
  SFX_NAMES,
  VOLUME_CURVE_EXP,
} from './config.ts';

class FakeParam {
  value: number;
  events: Array<{ type: string; value?: number; time?: number; tau?: number }> = [];
  constructor(value = 1) {
    this.value = value;
  }
  private rec(type: string, value?: number, time?: number, tau?: number): FakeParam {
    this.events.push({ type, value, time, tau });
    return this;
  }
  setValueAtTime(value: number, time: number): FakeParam {
    this.value = value;
    return this.rec('setValueAtTime', value, time);
  }
  linearRampToValueAtTime(value: number, time: number): FakeParam {
    this.value = value;
    return this.rec('linearRampToValueAtTime', value, time);
  }
  setTargetAtTime(value: number, time: number, tau: number): FakeParam {
    this.value = value;
    return this.rec('setTargetAtTime', value, time, tau);
  }
  cancelScheduledValues(time: number): FakeParam {
    return this.rec('cancelScheduledValues', undefined, time);
  }
  cancelAndHoldAtTime(time: number): FakeParam {
    return this.rec('cancelAndHoldAtTime', undefined, time);
  }
}

class FakeNode {
  connections: FakeNode[] = [];
  connect(dest: FakeNode): FakeNode {
    this.connections.push(dest);
    return dest;
  }
  disconnect(): void {
    this.connections = [];
  }
}

class FakeGainNode extends FakeNode {
  gain = new FakeParam(1);
}

class FakeCompressorNode extends FakeNode {
  threshold = new FakeParam(-24);
  knee = new FakeParam(30);
  ratio = new FakeParam(12);
  attack = new FakeParam(0.003);
  release = new FakeParam(0.25);
}

class FakePannerNode extends FakeNode {
  pan = new FakeParam(0);
}

class FakeAnalyserNode extends FakeNode {
  fftSize = 2048;
  smoothingTimeConstant = 0.8;
}

interface FakeAudioBuffer {
  name: string;
  duration: number;
  length: number;
  sampleRate: number;
  numberOfChannels: number;
}

class FakeBufferSource extends FakeNode {
  buffer: FakeAudioBuffer | null = null;
  loop = false;
  playbackRate = new FakeParam(1);
  onended: (() => void) | null = null;
  startedAt: number | null = null;
  stoppedAt: number[] = [];
  start(when = 0): void {
    this.startedAt = when;
  }
  stop(when = 0): void {
    this.stoppedAt.push(when);
  }
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  currentTime = 0;
  state = 'running';
  destination = new FakeNode();
  gains: FakeGainNode[] = [];
  compressors: FakeCompressorNode[] = [];
  panners: FakePannerNode[] = [];
  analysers: FakeAnalyserNode[] = [];
  sources: FakeBufferSource[] = [];
  decoded: string[] = [];

  constructor(_options?: unknown) {
    FakeAudioContext.instances.push(this);
  }
  createGain(): FakeGainNode {
    const node = new FakeGainNode();
    this.gains.push(node);
    return node;
  }
  createDynamicsCompressor(): FakeCompressorNode {
    const node = new FakeCompressorNode();
    this.compressors.push(node);
    return node;
  }
  createStereoPanner(): FakePannerNode {
    const node = new FakePannerNode();
    this.panners.push(node);
    return node;
  }
  createAnalyser(): FakeAnalyserNode {
    const node = new FakeAnalyserNode();
    this.analysers.push(node);
    return node;
  }
  createBufferSource(): FakeBufferSource {
    const node = new FakeBufferSource();
    this.sources.push(node);
    return node;
  }
  decodeAudioData(data: ArrayBuffer): Promise<FakeAudioBuffer> {
    const name = new TextDecoder().decode(new Uint8Array(data));
    this.decoded.push(name);
    return Promise.resolve({
      name,
      duration: name.includes('victory_fanfare') ? 8 : 40,
      length: 44100,
      sampleRate: 44100,
      numberOfChannels: 2,
    });
  }
  resume(): Promise<void> {
    this.state = 'running';
    return Promise.resolve();
  }
}

const MANIFEST = {
  music: {
    title: { files: ['music/title.ogg'], bpm: 72, beatsPerBar: 3, bars: 16, loop: true, duration: 40 },
    explore: { files: ['music/explore.ogg'], bpm: 96, beatsPerBar: 3, bars: 32, loop: true, duration: 60 },
    battle: {
      files: ['music/battle_base.ogg', 'music/battle_intensity.ogg'],
      bpm: 138,
      beatsPerBar: 4,
      bars: 32,
      loop: true,
      stems: true,
      duration: 55.652224,
    },
    victory: {
      files: ['music/victory_loop.ogg'],
      fanfare: 'music/victory_fanfare.ogg',
      bpm: 72,
      beatsPerBar: 3,
      bars: 8,
      loop: true,
      fanfareDuration: 8,
      duration: 20,
    },
    defeat: { files: ['music/defeat.ogg'], bpm: 60, beatsPerBar: 3, bars: 2, loop: false, duration: 6 },
  },
  sfx: {},
  ambient: {},
  sets: {
    caves: {
      explore: { files: ['music/caves_explore.ogg'], bpm: 60, beatsPerBar: 3, bars: 20, loop: true, duration: 60 },
      battle: {
        files: ['music/caves_battle_base.ogg', 'music/caves_battle_intensity.ogg'],
        bpm: 126,
        beatsPerBar: 4,
        bars: 32,
        loop: true,
        stems: true,
        duration: 60.9523,
      },
      boss: {
        files: ['music/caves_boss_base.ogg', 'music/caves_boss_intensity.ogg'],
        bpm: 132,
        beatsPerBar: 4,
        bars: 40,
        loop: true,
        stems: true,
        duration: 72.7272,
      },
      ambient: { files: ['ambient/caves.ogg'], loop: true },
    },
  },
};

const originalFetch = globalThis.fetch;
const originalWindow = (globalThis as unknown as { window?: unknown }).window;

let fetched: string[] = [];
let fetchDelay: ((rel: string) => Promise<void> | null) | null = null;
let fetchFail: ((rel: string) => boolean) | null = null;

function installFakes(): void {
  FakeAudioContext.instances = [];
  fetched = [];
  fetchDelay = null;
  fetchFail = null;
  (globalThis as unknown as { window?: unknown }).window = { AudioContext: FakeAudioContext };
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith('manifest.json')) {
      return {
        ok: true,
        status: 200,
        json: async () => JSON.parse(JSON.stringify(MANIFEST)),
        arrayBuffer: async () => new ArrayBuffer(0),
      } as unknown as Response;
    }
    const rel = url.replace(/^\/audio\//, '');
    fetched.push(rel);
    const gate = fetchDelay ? fetchDelay(rel) : null;
    if (gate) await gate;
    if (fetchFail && fetchFail(rel)) {
      return {
        ok: false,
        status: 404,
        json: async () => ({}),
        arrayBuffer: async () => new ArrayBuffer(0),
      } as unknown as Response;
    }
    const bytes = new TextEncoder().encode(rel);
    return {
      ok: true,
      status: 200,
      json: async () => ({}),
      arrayBuffer: async () => bytes.buffer,
    } as unknown as Response;
  }) as typeof fetch;
}

function restoreFakes(): void {
  globalThis.fetch = originalFetch;
  const g = globalThis as unknown as { window?: unknown };
  if (originalWindow === undefined) delete g.window;
  else g.window = originalWindow;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(predicate: () => boolean, timeoutMs = 1500): Promise<void> {
  const start = Date.now();
  while (!predicate() && Date.now() - start < timeoutMs) await sleep(5);
}

function latestCtx(): FakeAudioContext {
  const ctx = FakeAudioContext.instances.at(-1);
  if (!ctx) throw new Error('no fake AudioContext created');
  return ctx;
}

function findSource(ctx: FakeAudioContext, bufferName: string): FakeBufferSource | undefined {
  return ctx.sources.find((s) => s.buffer?.name === bufferName && s.startedAt !== null);
}

describe('audio routing and volume curve', () => {
  beforeEach(() => installFakes());
  afterEach(() => restoreFakes());

  it('routes title track through musicGain -> musicDuck -> master -> compressor', async () => {
    const audio = createAudio({ base: '/audio/' }) as AudioSystemExt;
    await audio.unlock();
    const ctx = latestCtx();
    const titleSrc = findSource(ctx, 'music/title.ogg');
    expect(titleSrc).toBeTruthy();
    expect(titleSrc!.startedAt).toBeLessThan(1);

    const trackGain = titleSrc!.connections[0] as FakeGainNode;
    expect(trackGain).toBeTruthy();
    const musicGain = trackGain.connections[0] as FakeGainNode;
    const musicDuck = musicGain.connections[0] as FakeGainNode;
    const master = musicDuck.connections[0] as FakeGainNode;
    const compressor = master.connections[0] as FakeCompressorNode;

    expect(trackGain.connections).toContain(musicGain);
    expect(trackGain.connections).not.toContain(musicDuck);
    expect(musicGain.connections).toContain(musicDuck);
    expect(musicDuck.connections).toContain(master);
    expect(master.connections).toContain(compressor);
    expect(compressor.connections).toContain(ctx.destination);
    expect(musicGain.gain.value).toBeCloseTo(musicSliderGain(0.7), 5);
    expect(audio.debugState().errors).toEqual([]);
  });

  it('applies the music/SFX curve live, including during pause, with exact silence at 0', async () => {
    const audio = createAudio({ base: '/audio/' }) as AudioSystemExt;
    await audio.unlock();
    const ctx = latestCtx();
    const titleSrc = findSource(ctx, 'music/title.ogg')!;
    const trackGain = titleSrc.connections[0] as FakeGainNode;
    const musicGain = trackGain.connections[0] as FakeGainNode;
    const musicDuck = musicGain.connections[0] as FakeGainNode;
    const master = musicDuck.connections[0] as FakeGainNode;
    const sfxGain = ctx.gains.find(
      (g) =>
        g.connections.includes(master) &&
        g !== musicDuck &&
        g !== master &&
        g !== musicGain &&
        g !== trackGain &&
        ctx.gains.indexOf(g) === 3
    )!;
    expect(sfxGain).toBeTruthy();

    ctx.state = 'suspended';
    audio.setVolumes({ music: 0.7, sfx: 0.85 });
    expect(musicGain.gain.value).toBeCloseTo(musicSliderGain(0.7), 5);
    expect(sfxGain.gain.value).toBeCloseTo(sfxSliderGain(0.85), 5);

    audio.setVolumes({ music: 0, sfx: 0.85 });
    expect(musicGain.gain.value).toBe(0);
    expect(musicGain.gain.events.some((e) => e.type === 'linearRampToValueAtTime' && e.value === 0)).toBe(true);
    expect(musicGain.gain.events.some((e) => e.type === 'setValueAtTime' && e.value === 0)).toBe(true);
    expect(audio.debugState().effectiveMusicGain).toBe(0);
    expect(audio.debugState().ambienceTarget).toBe(0);

    audio.setVolumes({ music: 1, sfx: 0.85 });
    expect(musicGain.gain.value).toBeCloseTo(musicSliderGain(1), 5);
    expect(20 * Math.log10(musicSliderGain(1))).toBeCloseTo(MUSIC_TRIM_DB, 1);
    expect(20 * Math.log10(musicSliderGain(0.7))).toBeCloseTo(-7.0, 1);
    expect(musicSliderGain(0.35)).toBeLessThan(musicSliderGain(0.7));
    expect(musicSliderGain(0.7)).toBeLessThan(musicSliderGain(1));
    expect(VOLUME_CURVE_EXP).toBeGreaterThan(1);

    // Ambience follows the music curve and starts for the title screen.
    await waitFor(() => audio.debugState().ambienceStarted);
    const ambienceSrc = findSource(ctx, 'ambient/meadow.ogg');
    expect(ambienceSrc).toBeTruthy();
    audio.setVolumes({ music: 0.7, sfx: 0.85 });
    expect(audio.debugState().ambienceTarget).toBeGreaterThan(0.15);
    audio.setVolumes({ music: 0, sfx: 0.85 });
    expect(audio.debugState().ambienceTarget).toBe(0);
    expect(audio.debugState().errors).toEqual([]);
  });

  it('routes SFX and stinger SFX through sfxGain, not the music bus', async () => {
    const audio = createAudio({ base: '/audio/' }) as AudioSystemExt;
    await audio.unlock();
    const ctx = latestCtx();
    const titleSrc = findSource(ctx, 'music/title.ogg')!;
    const trackGain = titleSrc.connections[0] as FakeGainNode;
    const musicGain = trackGain.connections[0] as FakeGainNode;
    const musicDuck = musicGain.connections[0] as FakeGainNode;
    const master = musicDuck.connections[0] as FakeGainNode;
    const sfxGain = ctx.gains[3];
    expect(sfxGain.connections).toContain(master);

    await waitFor(() => audio.debugState().loadedBuffers >= 20);
    audio.play('hit' as SfxName);
    const hitSrc =
      findSource(ctx, 'sfx/hit_1.ogg') ?? findSource(ctx, 'sfx/hit_2.ogg') ?? findSource(ctx, 'sfx/hit_3.ogg');
    expect(hitSrc).toBeTruthy();
    const voiceGain = hitSrc!.connections[0] as FakeGainNode;
    const panner = voiceGain.connections[0] as FakePannerNode;
    expect(panner.connections).toContain(sfxGain);
    expect(voiceGain.connections).not.toContain(musicGain);
    expect(musicDuck.connections).not.toContain(panner);

    await waitFor(() => ctx.decoded.includes('sfx/victory_1.ogg'));
    audio.play('victory' as SfxName);
    await waitFor(() => ctx.sources.some((s) => s.buffer?.name === 'sfx/victory_1.ogg' && s.startedAt !== null));
    const victorySfx = findSource(ctx, 'sfx/victory_1.ogg')!;
    const vGain = victorySfx.connections[0] as FakeGainNode;
    const vPanner = vGain.connections[0] as FakePannerNode;
    expect(vPanner.connections).toContain(sfxGain);
    expect(audio.debugState().errors).toEqual([]);
  });

  it('starts title promptly, is idempotent on double unlock, and decodes title first', async () => {
    const audio = createAudio({ base: '/audio/' }) as AudioSystemExt;
    const p1 = audio.unlock();
    const p2 = audio.unlock();
    await Promise.all([p1, p2]);
    expect(FakeAudioContext.instances).toHaveLength(1);
    const ctx = latestCtx();
    expect(ctx.decoded[0]).toBe('music/title.ogg');
    const titleSources = ctx.sources.filter((s) => s.buffer?.name === 'music/title.ogg' && s.startedAt !== null);
    expect(titleSources).toHaveLength(1);
    expect(audio.debugState().currentState).toBe('title');
    expect(audio.debugState().musicSourceCount).toBe(1);
    expect(audio.debugState().errors).toEqual([]);
  });

  it('supports setMusic before unlock and after unlock', async () => {
    const before = createAudio({ base: '/audio/' }) as AudioSystemExt;
    before.setMusic('explore' as MusicState);
    await before.unlock();
    await waitFor(() => before.debugState().currentState === 'explore');
    const ctxBefore = latestCtx();
    expect(ctxBefore.decoded[0]).toBe('music/title.ogg');
    expect(findSource(ctxBefore, 'music/explore.ogg')).toBeTruthy();
    expect(before.debugState().currentFiles).toEqual(['music/explore.ogg']);
    expect(before.debugState().errors).toEqual([]);

    const after = createAudio({ base: '/audio/' }) as AudioSystemExt;
    await after.unlock();
    expect(after.debugState().currentState).toBe('title');
    after.setMusic('battle' as MusicState);
    await waitFor(() => after.debugState().currentState === 'battle');
    const ctxAfter = latestCtx();
    const baseSrc = findSource(ctxAfter, 'music/battle_base.ogg');
    const intSrc = findSource(ctxAfter, 'music/battle_intensity.ogg');
    expect(baseSrc).toBeTruthy();
    expect(intSrc).toBeTruthy();
    expect(after.debugState().currentFiles).toEqual(['music/battle_base.ogg', 'music/battle_intensity.ogg']);
    expect(after.debugState().errors).toEqual([]);
  });

  it('includes the gale and bloom reaction sounds in the fallback manifest', () => {
    expect(SFX_NAMES).toContain('gale');
    expect(SFX_NAMES).toContain('bloom');
    const manifest = fallbackManifest();
    expect(manifest.sfx.gale.files).toEqual(['sfx/gale_1.ogg', 'sfx/gale_2.ogg']);
    expect(manifest.sfx.bloom.files).toEqual(['sfx/bloom_1.ogg', 'sfx/bloom_2.ogg']);
    expect(manifest.sfx.gale.loop).toBe(false);
    expect(manifest.sfx.bloom.loop).toBe(false);
  });

  it('exposes a debug analyser and applies volumes set before unlock', async () => {
    const audio: AudioSystem = createAudio({ base: '/audio/' });
    audio.setVolumes({ music: 0.35, sfx: 0.5 });
    await audio.unlock();
    const ctx = latestCtx();
    const musicGain = ctx.gains[1];
    expect(musicGain.gain.value).toBeCloseTo(musicSliderGain(0.35), 5);
    expect(ctx.gains[3].gain.value).toBeCloseTo(sfxSliderGain(0.5), 5);
    const analyser = (audio as AudioSystemExt).createDebugAnalyser('master');
    expect(analyser).toBeTruthy();
    expect(ctx.analysers).toHaveLength(1);
  });
});

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function gainOf(source: FakeBufferSource): FakeGainNode {
  return source.connections[0] as FakeGainNode;
}

function setSources(ctx: FakeAudioContext, name: string): FakeBufferSource[] {
  return ctx.sources.filter((s) => s.buffer?.name === name);
}

describe('music sets and caves audio', () => {
  beforeEach(() => installFakes());
  afterEach(() => restoreFakes());

  it('never fetches caves audio until asked, then switches set with a 1.2 s crossfade', async () => {
    const audio = createAudio({ base: '/audio/' }) as AudioSystemExt;
    await audio.unlock();
    const ctx = latestCtx();
    audio.setMusic('explore' as MusicState);
    await waitFor(() => audio.debugState().currentState === 'explore');
    expect(audio.debugState().currentFiles).toEqual(['music/explore.ogg']);
    await waitFor(() => fetched.some((f) => f.startsWith('sfx/')));
    expect(fetched.some((f) => f.includes('caves'))).toBe(false);
    expect(ctx.decoded.some((f) => f.includes('caves'))).toBe(false);

    ctx.currentTime = 5;
    const oldSource = findSource(ctx, 'music/explore.ogg')!;
    const oldGain = gainOf(oldSource);
    const switching = audio.setMusicSet('caves');
    expect(audio.debugState().musicSet).toBe('caves');
    await switching;
    expect(audio.debugState().musicSet).toBe('caves');
    expect(audio.debugState().currentState).toBe('explore');
    expect(audio.debugState().currentFiles).toEqual(['music/caves_explore.ogg']);

    for (const file of [
      'music/caves_explore.ogg',
      'music/caves_battle_base.ogg',
      'music/caves_battle_intensity.ogg',
      'music/caves_boss_base.ogg',
      'music/caves_boss_intensity.ogg',
      'ambient/caves.ogg',
    ]) {
      expect(ctx.decoded).toContain(file);
    }
    const newSource = findSource(ctx, 'music/caves_explore.ogg');
    expect(newSource).toBeTruthy();
    expect(newSource!.startedAt).toBeGreaterThan(5);
    const newGain = gainOf(newSource!);
    const rampIn = newGain.gain.events.find(
      (e) => e.type === 'linearRampToValueAtTime' && e.value === 1 && e.time !== undefined && (e.time ?? 0) > 5.01
    );
    expect(rampIn).toBeTruthy();
    expect((rampIn!.time ?? 0) - (newSource!.startedAt ?? 0)).toBeCloseTo(1.2, 2);
    const rampOut = oldGain.gain.events.find(
      (e) => e.type === 'linearRampToValueAtTime' && e.value === 0 && e.time !== undefined && (e.time ?? 0) > 5.01
    );
    expect(rampOut).toBeTruthy();
    expect(oldSource.stoppedAt.some((t) => t > 6)).toBe(true);

    const caveAmbient = findSource(ctx, 'ambient/caves.ogg');
    expect(caveAmbient).toBeTruthy();
    expect(audio.debugState().ambienceStarted).toBe(true);
    const meadowAmbient = findSource(ctx, 'ambient/meadow.ogg');
    expect(meadowAmbient?.stoppedAt.some((t) => t > 6)).toBe(true);

    // The same state (battle) changes tracks when the set changes.
    audio.setMusic('battle' as MusicState);
    await waitFor(() => audio.debugState().currentState === 'battle');
    expect(audio.debugState().currentFiles).toEqual([
      'music/caves_battle_base.ogg',
      'music/caves_battle_intensity.ogg',
    ]);
    expect(findSource(ctx, 'music/caves_battle_base.ogg')).toBeTruthy();
    expect(findSource(ctx, 'music/caves_battle_intensity.ogg')).toBeTruthy();
    expect(setSources(ctx, 'music/battle_base.ogg')).toHaveLength(0);

    ctx.currentTime = 10;
    await audio.setMusicSet('meadow');
    expect(audio.debugState().musicSet).toBe('meadow');
    expect(audio.debugState().currentState).toBe('battle');
    expect(audio.debugState().currentFiles).toEqual(['music/battle_base.ogg', 'music/battle_intensity.ogg']);
    expect(findSource(ctx, 'music/battle_base.ogg')).toBeTruthy();
    expect(findSource(ctx, 'music/battle_intensity.ogg')).toBeTruthy();
    const caveBattle = findSource(ctx, 'music/caves_battle_base.ogg')!;
    expect(caveBattle.stoppedAt.some((t) => t > 11)).toBe(true);
    expect(audio.debugState().errors).toEqual([]);
  });

  it('applies a set chosen before unlock and keeps the title first decode', async () => {
    const audio = createAudio({ base: '/audio/' }) as AudioSystemExt;
    audio.setMusic('explore' as MusicState);
    const pre = audio.setMusicSet('caves');
    await pre;
    await audio.unlock();
    const ctx = latestCtx();
    expect(ctx.decoded[0]).toBe('music/title.ogg');
    await waitFor(() => audio.debugState().currentState === 'explore');
    expect(audio.debugState().musicSet).toBe('caves');
    expect(audio.debugState().currentFiles).toEqual(['music/caves_explore.ogg']);
    expect(findSource(ctx, 'music/caves_explore.ogg')).toBeTruthy();
    expect(setSources(ctx, 'music/explore.ogg')).toHaveLength(0);
    await waitFor(() => audio.debugState().ambienceStarted);
    expect(findSource(ctx, 'ambient/caves.ogg')).toBeTruthy();
    expect(setSources(ctx, 'ambient/meadow.ogg')).toHaveLength(0);
    expect(audio.debugState().errors).toEqual([]);

    const title = createAudio({ base: '/audio/' }) as AudioSystemExt;
    void title.setMusicSet('caves');
    await title.unlock();
    const ctx2 = latestCtx();
    expect(title.debugState().currentState).toBe('title');
    expect(title.debugState().currentFiles).toEqual(['music/title.ogg']);
    expect(findSource(ctx2, 'music/title.ogg')).toBeTruthy();
    await waitFor(() => title.debugState().ambienceStarted);
    expect(findSource(ctx2, 'ambient/caves.ogg')).toBeTruthy();
    expect(title.debugState().errors).toEqual([]);
  });

  it('ends on the last set asked for when called twice quickly or going back mid-load', async () => {
    const audio = createAudio({ base: '/audio/' }) as AudioSystemExt;
    await audio.unlock();
    const ctx = latestCtx();
    audio.setMusic('explore' as MusicState);
    await waitFor(() => audio.debugState().currentState === 'explore');
    ctx.currentTime = 5;

    const gate = deferred();
    fetchDelay = (rel) => (rel.includes('caves') ? gate.promise : null);
    const p1 = audio.setMusicSet('caves');
    const p2 = audio.setMusicSet('caves');
    await sleep(10);
    gate.resolve();
    await Promise.all([p1, p2]);
    expect(audio.debugState().musicSet).toBe('caves');
    expect(audio.debugState().currentState).toBe('explore');
    expect(audio.debugState().currentFiles).toEqual(['music/caves_explore.ogg']);
    expect(findSource(ctx, 'music/caves_explore.ogg')).toBeTruthy();
    await sleep(20);
    expect(audio.debugState().errors).toEqual([]);

    const back = createAudio({ base: '/audio/' }) as AudioSystemExt;
    await back.unlock();
    const ctxBack = latestCtx();
    back.setMusic('explore' as MusicState);
    await waitFor(() => back.debugState().currentState === 'explore');
    ctxBack.currentTime = 5;
    const original = findSource(ctxBack, 'music/explore.ogg')!;
    const gate2 = deferred();
    fetchDelay = (rel) => (rel.includes('caves') ? gate2.promise : null);
    const cavesCall = back.setMusicSet('caves');
    const meadowCall = back.setMusicSet('meadow');
    await meadowCall;
    expect(back.debugState().musicSet).toBe('meadow');
    expect(back.debugState().currentFiles).toEqual(['music/explore.ogg']);
    expect(original.stoppedAt).toEqual([]);
    gate2.resolve();
    await cavesCall;
    await sleep(20);
    expect(back.debugState().musicSet).toBe('meadow');
    expect(back.debugState().currentState).toBe('explore');
    expect(back.debugState().currentFiles).toEqual(['music/explore.ogg']);
    const anyCavePlayed = ctxBack.sources.some(
      (s) => !!s.buffer?.name.includes('caves') && s.startedAt !== null && s.startedAt > 0
    );
    expect(anyCavePlayed).toBe(false);
    expect(back.debugState().errors).toEqual([]);
  });

  it('silences a failed track, logs once, and retries it on the next call', async () => {
    const audio = createAudio({ base: '/audio/' }) as AudioSystemExt;
    await audio.unlock();
    const ctx = latestCtx();
    audio.setMusic('explore' as MusicState);
    await waitFor(() => audio.debugState().currentState === 'explore');
    ctx.currentTime = 5;
    const meadowSource = findSource(ctx, 'music/explore.ogg')!;
    fetchFail = (rel) => rel === 'music/caves_explore.ogg';

    const first = audio.setMusicSet('caves');
    await expect(first).resolves.toBeUndefined();
    expect(audio.debugState().musicSet).toBe('caves');
    expect(audio.debugState().currentState).toBe('explore');
    expect(audio.debugState().currentFiles).toEqual([]);
    expect(audio.debugState().currentEnded).toBe(false);
    expect(findSource(ctx, 'music/caves_explore.ogg')).toBeUndefined();
    expect(meadowSource.stoppedAt.length).toBeGreaterThan(0);
    expect(audio.debugState().errors).toHaveLength(1);
    expect(audio.debugState().errors[0]).toContain('music/caves_explore.ogg');
    const fetchesAfterFirst = fetched.filter((f) => f === 'music/caves_explore.ogg').length;
    expect(fetchesAfterFirst).toBe(1);

    audio.setMusic('explore' as MusicState);
    await sleep(10);
    expect(audio.debugState().errors).toHaveLength(1);

    fetchFail = null;
    const second = audio.setMusicSet('caves');
    await expect(second).resolves.toBeUndefined();
    expect(audio.debugState().currentState).toBe('explore');
    expect(audio.debugState().currentFiles).toEqual(['music/caves_explore.ogg']);
    expect(findSource(ctx, 'music/caves_explore.ogg')).toBeTruthy();
    expect(audio.debugState().errors).toHaveLength(1);
    expect(fetched.filter((f) => f === 'music/caves_explore.ogg').length).toBeGreaterThan(fetchesAfterFirst);
  });

  it('releases the unused set decoded buffers once its fade is over', async () => {
    const audio = createAudio({ base: '/audio/' }) as AudioSystemExt;
    await audio.unlock();
    const ctx = latestCtx();
    audio.setMusic('explore' as MusicState);
    await waitFor(() => audio.debugState().currentState === 'explore');
    await audio.setMusicSet('meadow');
    const buffers = (audio as unknown as { buffers: Map<string, AudioBuffer> }).buffers;
    expect(buffers.has('music/explore.ogg')).toBe(true);
    expect(buffers.has('ambient/meadow.ogg')).toBe(true);
    ctx.currentTime = 5;
    await audio.setMusicSet('caves');
    expect(buffers.has('music/caves_explore.ogg')).toBe(true);
    // Still fading out: the meadow set is kept until the crossfade finishes.
    expect(buffers.has('music/explore.ogg')).toBe(true);
    await sleep(1350);
    expect(buffers.has('music/explore.ogg')).toBe(false);
    expect(buffers.has('music/battle_base.ogg')).toBe(false);
    expect(buffers.has('music/battle_intensity.ogg')).toBe(false);
    expect(buffers.has('music/boss_base.ogg')).toBe(false);
    expect(buffers.has('music/boss_intensity.ogg')).toBe(false);
    expect(buffers.has('ambient/meadow.ogg')).toBe(false);
    expect(buffers.has('music/caves_explore.ogg')).toBe(true);
    expect(buffers.has('ambient/caves.ogg')).toBe(true);
    expect(buffers.has('music/title.ogg')).toBe(true);
    expect(audio.debugState().errors).toEqual([]);
  });

  it('plays the asked file of a sound, and any that is loaded when that one is missing', async () => {
    fetchFail = (rel) => rel === 'sfx/wordWrite_2.ogg';
    const audio = createAudio({ base: '/audio/' }) as AudioSystemExt;
    await audio.unlock();
    const ctx = latestCtx();
    await waitFor(
      () => ctx.decoded.includes('sfx/wordWrite_1.ogg') && ctx.decoded.includes('sfx/wordWrite_3.ogg'),
      4000
    );
    const played = (): string[] =>
      ctx.sources.filter((s) => s.buffer?.name.startsWith('sfx/wordWrite')).map((s) => s.buffer!.name);
    for (const variant of [2, 0, 2]) audio.play('wordWrite', { variant });
    expect(played()).toEqual(['sfx/wordWrite_3.ogg', 'sfx/wordWrite_1.ogg', 'sfx/wordWrite_3.ogg']);
    audio.play('wordWrite', { variant: 1 });
    expect(played()).toHaveLength(4);
  });

  it('plays the ending once, whichever stage it follows', async () => {
    const audio = createAudio({ base: '/audio/' }) as AudioSystemExt;
    await audio.unlock();
    const ctx = latestCtx();
    await audio.setMusicSet('caves');
    audio.setMusic('ending');
    await waitFor(() => findSource(ctx, 'music/ending.ogg') !== undefined);
    expect(audio.debugState().currentState).toBe('ending');
    expect(findSource(ctx, 'music/ending.ogg')!.loop).toBe(false);
  });

  it('limits caves SFX voices, tames stacked crystal chimes and echoes cave footsteps', async () => {
    const audio = createAudio({ base: '/audio/' }) as AudioSystemExt;
    await audio.unlock();
    const ctx = latestCtx();
    await waitFor(
      () =>
        ctx.decoded.includes('sfx/crystalChime_1.ogg') &&
        ctx.decoded.includes('sfx/crystalChime_2.ogg') &&
        ctx.decoded.includes('sfx/resonance_1.ogg') &&
        ctx.decoded.includes('sfx/rockfall_1.ogg') &&
        ctx.decoded.includes('sfx/rockfall_2.ogg') &&
        ctx.decoded.includes('sfx/footstep_1.ogg') &&
        ctx.decoded.includes('sfx/footstep_2.ogg') &&
        ctx.decoded.includes('sfx/footstep_3.ogg'),
      4000
    );

    for (let i = 0; i < 4; i++) audio.play('crystalChime');
    expect(audio.debugState().voicesByName.crystalChime).toBe(4);
    const chimeSources = ctx.sources.filter(
      (s) => !!s.buffer?.name.startsWith('sfx/crystalChime') && s.startedAt !== null && s.stoppedAt.length === 0
    );
    expect(chimeSources).toHaveLength(4);
    const sum = chimeSources.map((s) => gainOf(s).gain.value).reduce((a, b) => a + b, 0);
    expect(sum).toBeLessThanOrEqual(0.78 + 0.01);
    for (const s of chimeSources) expect(gainOf(s).gain.value).toBeLessThan(0.25);
    expect(audio.debugState().lastPlay!.gain).toBeLessThan(0.25);

    audio.play('crystalChime');
    expect(audio.debugState().voicesByName.crystalChime).toBe(4);
    expect(chimeSources[0]!.stoppedAt.length).toBeGreaterThan(0);

    audio.play('resonance');
    audio.play('resonance');
    expect(audio.debugState().voicesByName.resonance).toBe(1);
    const resonanceSources = ctx.sources.filter(
      (s) => s.buffer?.name === 'sfx/resonance_1.ogg' && s.startedAt !== null
    );
    expect(resonanceSources).toHaveLength(2);
    expect(resonanceSources[0]!.stoppedAt.length).toBeGreaterThan(0);
    expect(resonanceSources[1]!.stoppedAt.length).toBe(0);

    audio.play('rockfall');
    audio.play('rockfall');
    audio.play('rockfall');
    expect(audio.debugState().voicesByName.rockfall).toBe(2);

    // Footsteps are dry in the meadow and get one quiet echo in the caves.
    audio.setMusic('explore' as MusicState);
    await waitFor(() => audio.debugState().currentState === 'explore');
    const beforeMeadow = ctx.sources.length;
    audio.play('footstep');
    expect(ctx.sources.length - beforeMeadow).toBe(1);

    ctx.currentTime = 5;
    await audio.setMusicSet('caves');
    const beforeCave = ctx.sources.length;
    audio.play('footstep');
    const cavesFootsteps = ctx.sources.slice(beforeCave).filter((s) => !!s.buffer?.name.startsWith('sfx/footstep'));
    expect(cavesFootsteps).toHaveLength(2);
    const echo = cavesFootsteps.find((s) => (s.startedAt ?? 0) > 5.1)!;
    expect(echo).toBeTruthy();
    expect(gainOf(echo).gain.value).toBeCloseTo(0.3 * 0.22, 3);
    expect(audio.debugState().errors).toEqual([]);
  });
});
