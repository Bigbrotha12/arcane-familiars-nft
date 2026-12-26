import type { WildId } from '../core/contracts.ts';
import type { Game } from './sim.ts';
import { TUNING, tokensForStage } from './tuning.ts';
import type { ArenaDef, Formation, WaveEntry } from './tuning.ts';
import { randRange } from './util.ts';
import { reviveAllDown } from './combat.ts';
import { isSearching } from './senses.ts';

export type DirectorState = 'idle' | 'combat' | 'cleared' | 'boss' | 'done';

interface SpawnEntry {
  wild: WildId;
  elite: boolean;
  t: number;
  x: number;
  z: number;
  spawned: boolean;
}

export class Director {
  islet = 0;
  state: DirectorState = 'idle';
  arenaLabel = '';
  waveIndex = 0;
  waveTotal = 0;
  waveT = 0;
  queue: SpawnEntry[] = [];
  allSpawned = true;
  waveAdvanceDelay = 0;
  clearedHandled = false;
  extraEnemies = 0;

  reset(): void {
    this.islet = 0;
    this.state = 'idle';
    this.arenaLabel = '';
    this.waveIndex = 0;
    this.waveTotal = 0;
    this.waveT = 0;
    this.queue.length = 0;
    this.allSpawned = true;
    this.waveAdvanceDelay = 0;
    this.clearedHandled = false;
    this.extraEnemies = 0;
  }

  requestToken(game: Game, e: import('./entities.ts').EnemyState): boolean {
    if (e.state === 'frozen') return false;
    if (e.tokenHeld) return true;
    if (isSearching(game, e)) return false;
    if (game.tokenHolders.size >= game.maxTokens) return false;
    e.tokenHeld = true;
    game.tokenHolders.add(e.id);
    return true;
  }

  releaseToken(game: Game, e: import('./entities.ts').EnemyState): void {
    if (!e.tokenHeld) return;
    e.tokenHeld = false;
    game.tokenHolders.delete(e.id);
  }

  tokenCount(game: Game): number {
    return game.tokenHolders.size;
  }

  private arenaDef(game: Game, islet: number): ArenaDef | null {
    if (islet === 1 || islet === 2 || islet === 3) return game.stageDef.arenas[islet] ?? null;
    return null;
  }

  startArena(game: Game, islet: number): void {
    const def = this.arenaDef(game, islet);
    if (!def) return;
    this.islet = islet;
    this.state = 'combat';
    this.arenaLabel = def.label;
    this.waveIndex = 0;
    this.waveTotal = def.waves.length;
    this.clearedHandled = false;
    game.maxTokens = tokensForStage(game.stageDef, islet);
    this.extraEnemies = Math.max(0, Math.floor(game.rule?.extraEnemies?.(game, islet) ?? 0));
    this.beginWave(game, 0);
    game.events.push({ type: 'arenaStarted', islet });
  }

  private formationPositions(
    game: Game,
    formation: Formation,
    entries: WaveEntry[],
    idx: number
  ): { x: number; z: number }[] {
    const center = game.isletCenter(this.islet);
    const R = game.arenaBaseRadius;
    const hero = game.activeHero();
    const hx = hero.x - center.x;
    const hz = hero.z - center.z;
    const farAngle =
      Math.hypot(hx, hz) > 0.8 ? Math.atan2(center.x - hero.x, center.z - hero.z) : game.rng() * Math.PI * 2;
    const polar = (angle: number, radius: number) => ({
      x: center.x + Math.sin(angle) * radius,
      z: center.z + Math.cos(angle) * radius,
    });
    const total = entries.reduce((n, e) => n + e.count, 0);
    const result: { x: number; z: number }[] = [];
    const entryOffset = entries.slice(0, idx).reduce((n, e) => n + e.count, 0);
    const entry = entries[idx]!;

    if (formation === 'behind') {
      const row = idx % 2 === 0 ? 0.48 : 0.68;
      const tx = Math.cos(farAngle);
      const tz = -Math.sin(farAngle);
      const base = polar(farAngle, R * row);
      const spacing = Math.max(1.8, (R * 0.5) / Math.max(2, entry.count));
      for (let i = 0; i < entry.count; i++) {
        const off = (i - (entry.count - 1) / 2) * spacing;
        result.push({ x: base.x + tx * off, z: base.z + tz * off });
      }
      return result;
    }
    if (formation === 'pincer') {
      for (let i = 0; i < entry.count; i++) {
        const k = entryOffset + i;
        const side = k % 2 === 0 ? Math.PI / 2 : -Math.PI / 2;
        const row = Math.floor(k / 2);
        const ang = farAngle + side + (k % 2 === 0 ? 1 : -1) * row * 0.24;
        result.push(polar(ang, R * 0.56));
      }
      return result;
    }
    if (formation === 'ring' || formation === 'elite') {
      const phase =
        formation === 'elite' ? farAngle + Math.PI * 0.75 : farAngle + Math.PI / Math.max(1, total) + game.rng() * 0.25;
      const rad = R * (formation === 'elite' ? 0.5 : 0.6);
      for (let i = 0; i < entry.count; i++) {
        const k = entryOffset + i;
        const ang = phase + (k / Math.max(1, total)) * Math.PI * 2;
        result.push(polar(ang, rad));
      }
      return result;
    }
    if (formation === 'arc') {
      const spread = Math.min(1.35, 0.34 * Math.max(1, total));
      for (let i = 0; i < entry.count; i++) {
        const k = entryOffset + i;
        const f = total <= 1 ? 0 : k / (total - 1);
        const ang = farAngle + (f * 2 - 1) * spread;
        result.push(polar(ang, R * (0.52 + (k % 2) * 0.06)));
      }
      return result;
    }
    if (formation === 'centerFar') {
      const base = polar(farAngle, R * 0.46);
      const tx = Math.cos(farAngle);
      const tz = -Math.sin(farAngle);
      for (let i = 0; i < entry.count; i++) {
        const off = (i - (entry.count - 1) / 2) * 2.0;
        result.push({ x: base.x + tx * off, z: base.z + tz * off });
      }
      return result;
    }
    // random ring: evenly spaced with a random offset so packs stay readable
    const phase = farAngle + Math.PI / Math.max(1, total) + game.rng() * 0.4;
    for (let i = 0; i < entry.count; i++) {
      const k = entryOffset + i;
      const ang = phase + (k / Math.max(1, total)) * Math.PI * 2;
      const rad = R * (0.54 + (k % 2) * 0.07);
      result.push(polar(ang, rad));
    }
    return result;
  }

  private withExtraEnemies(game: Game, entries: readonly WaveEntry[], extra: number): WaveEntry[] {
    const firstElite = entries.findIndex((e) => e.elite);
    const insertAt = firstElite >= 0 ? firstElite : entries.length;
    const templates = entries.filter((e) => !e.elite);
    const fallbackWild = entries[0]?.wild ?? game.stageDef.wilds[0] ?? 'fernhop';
    const wilds: WildId[] = templates.length > 0 ? templates.map((e) => e.wild) : [fallbackWild];
    let delayStart: number;
    if (firstElite >= 0) {
      const eliteDelay = entries[firstElite]!.delay;
      delayStart = Math.max(0.2, eliteDelay - extra * 0.35);
    } else {
      let last = 0;
      for (const e of entries) last = Math.max(last, e.delay + Math.max(0, e.count - 1) * e.gap);
      delayStart = last + 0.35;
    }
    const added: WaveEntry[] = [];
    for (let k = 0; k < extra; k++) {
      added.push({ wild: wilds[k % wilds.length]!, count: 1, gap: 0.35, delay: delayStart + k * 0.35 });
    }
    return [...entries.slice(0, insertAt), ...added, ...entries.slice(insertAt)];
  }

  private beginWave(game: Game, idx: number): void {
    const def = this.arenaDef(game, this.islet);
    if (!def) return;
    const wave = def.waves[idx]!;
    this.waveT = 0;
    this.waveAdvanceDelay = 0;
    this.queue.length = 0;
    this.allSpawned = false;
    game.onWaveStarted(this.islet, idx);
    const entries =
      idx === this.waveTotal - 1 && this.extraEnemies > 0
        ? this.withExtraEnemies(game, wave.entries, this.extraEnemies)
        : wave.entries;
    for (let ei = 0; ei < entries.length; ei++) {
      const entry = entries[ei]!;
      const positions = this.formationPositions(game, wave.formation, entries, ei);
      for (let i = 0; i < entry.count; i++) {
        const raw = positions[i] ?? { x: game.isletCenter(this.islet).x, z: game.isletCenter(this.islet).z };
        const pos = game.findSpawnPos(raw.x, raw.z, entry.elite ? 4.2 : 3.4);
        this.queue.push({
          wild: entry.wild,
          elite: !!entry.elite,
          t: entry.delay + i * entry.gap + randRange(game.rng, 0, 0.08),
          x: pos.x,
          z: pos.z,
          spawned: false,
        });
      }
    }
    this.queue.sort((a, b) => a.t - b.t);
  }

  startBoss(game: Game): void {
    this.islet = 4;
    this.state = 'boss';
    this.arenaLabel = game.stageDef.boss.name;
    this.waveIndex = 0;
    this.waveTotal = 1;
    this.queue.length = 0;
    this.allSpawned = true;
    game.maxTokens = TUNING.enemyMaxTokens;
    game.spawnBoss();
    game.events.push({ type: 'bossStarted', islet: 4 });
  }

  update(game: Game, dt: number): void {
    if (this.state !== 'combat') return;
    this.waveT += dt;
    let pending = false;
    let spawnedAny = false;
    for (const s of this.queue) {
      if (s.spawned) continue;
      if (s.t <= this.waveT) {
        if (game.enemies.length >= TUNING.maxAlive) {
          pending = true;
          continue;
        }
        game.spawnEnemy(s.wild, s.x, s.z, s.elite);
        s.spawned = true;
        spawnedAny = true;
      } else {
        pending = true;
      }
    }
    if (!pending) this.allSpawned = true;
    void spawnedAny;
    if (this.allSpawned) {
      const alive = game.enemies.length;
      if (this.waveIndex + 1 < this.waveTotal) {
        if (alive <= TUNING.waveAdvanceThreshold) {
          this.waveAdvanceDelay += dt;
          if (this.waveAdvanceDelay >= TUNING.waveAdvanceDelay) {
            this.waveIndex++;
            this.beginWave(game, this.waveIndex);
          }
        } else {
          this.waveAdvanceDelay = 0;
        }
      } else if (alive === 0) {
        this.waveAdvanceDelay += dt;
        if (this.waveAdvanceDelay >= TUNING.finalClearDelay) {
          this.state = 'cleared';
          this.clearedHandled = true;
          reviveAllDown(game, TUNING.reviveOnClear, 'clear');
          game.events.push({ type: 'arenaCleared', islet: this.islet });
          game.rule?.onArenaCleared?.(game, this.islet);
        }
      } else {
        this.waveAdvanceDelay = 0;
      }
    }
  }
}

export function arenaEnemyCount(game: Game): number {
  return game.enemies.length;
}
