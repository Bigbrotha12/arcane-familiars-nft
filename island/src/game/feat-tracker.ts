import type { PlayableId, StageId } from '../core/contracts.ts';
import { BOSS_HITS_ALLOWED, COMBO_GOAL, isOneElement, isStarterTeam, type FeatCount, type Feats } from './badges.ts';
import type { GameEvent } from './entities.ts';

/** The numbers of a running game that feats are read from. */
export interface FeatGame {
  stats: { hurtCount: number; reactions: number; tamed: readonly unknown[] };
  perfectDodges: number;
  bestCombo: number;
}

/** Watches one run and writes what the player did into the feats of the save. */
export class FeatTracker {
  private readonly feats: Feats;
  private dodges = 0;
  private reactions = 0;
  /** Hits taken when the fight began; -1 while there is none. */
  private hurtAtStart = -1;
  private faints = 0;

  constructor(feats: Feats) {
    this.feats = feats;
  }

  /** Returns true when something changed that may earn a badge. */
  watch(game: FeatGame): boolean {
    let changed = false;
    if (game.perfectDodges > this.dodges) {
      this.add('dodges', game.perfectDodges - this.dodges);
      changed = true;
    }
    this.dodges = game.perfectDodges;
    if (game.stats.reactions > this.reactions) {
      this.add('reactions', game.stats.reactions - this.reactions);
      changed = true;
    }
    this.reactions = game.stats.reactions;
    if (game.bestCombo >= COMBO_GOAL) changed = this.mark('comboHits') || changed;
    if (game.stats.tamed.length >= 3) changed = this.mark('tame3') || changed;
    return changed;
  }

  onEvent(ev: GameEvent, game: FeatGame): void {
    switch (ev.type) {
      case 'charged':
        this.add('charged', 1);
        if (ev.heroId && !this.feats.charged.includes(ev.heroId)) this.feats.charged.push(ev.heroId);
        break;
      case 'lavaHarden':
        this.add('glass', 1);
        break;
      case 'ambush':
        this.add('ambushes', 1);
        break;
      case 'sweep':
      case 'resonance':
        this.mark(ev.type);
        break;
      case 'spell':
        if (ev.element) this.mark(`spell:${ev.element}`);
        break;
      case 'heroDown':
        this.faints++;
        break;
      case 'arenaStarted':
      case 'bossStarted':
        this.hurtAtStart = game.stats.hurtCount;
        break;
      case 'arenaCleared':
        if (this.hurtSinceStart(game) === 0) this.mark('cleanIsland');
        this.hurtAtStart = -1;
        break;
      case 'bossPurified':
        if (this.hurtSinceStart(game) <= BOSS_HITS_ALLOWED) this.mark('cleanBoss');
        this.hurtAtStart = -1;
        break;
    }
  }

  onWin(team: readonly PlayableId[], stage: StageId): void {
    for (const id of team) if (!this.feats.winners.includes(id)) this.feats.winners.push(id);
    if (this.faints === 0) this.mark('noFaint');
    if (isOneElement(team)) this.mark('sameElement');
    if (stage === 'archive' && isStarterTeam(team)) this.mark('startersArchive');
  }

  private hurtSinceStart(game: FeatGame): number {
    return this.hurtAtStart < 0 ? Infinity : game.stats.hurtCount - this.hurtAtStart;
  }

  private add(id: FeatCount, n: number): void {
    this.feats.counts[id] = (this.feats.counts[id] ?? 0) + n;
  }

  private mark(id: string): boolean {
    if (this.feats.done.includes(id)) return false;
    this.feats.done.push(id);
    return true;
  }
}
