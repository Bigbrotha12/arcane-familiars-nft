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
};

const originalFetch = globalThis.fetch;
const originalWindow = (globalThis as unknown as { window?: unknown }).window;

function installFakes(): void {
  FakeAudioContext.instances = [];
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
