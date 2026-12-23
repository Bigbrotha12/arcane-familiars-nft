import type { Game } from '../sim.ts';
import { ALLY_BEHAVIOURS, allyBehaviour } from '../assist.ts';
import type { WildId } from '../../core/contracts.ts';
import { sfx } from '../combat.ts';
import { dist } from '../util.ts';
import { CAVES_BRIDGES, CAVES_CRYSTALS, insideIslet, pathDistanceAt, PATH_WIDTH } from '../../world/caves/layout.ts';
import { CURIO_PROMPTS, RULE_TUNING } from './tuning-rule.ts';
import { Curios as GenericCurios } from '../curios.ts';
import type { CurioKindDef, CurioSpot, CurioView as GenericCurioView } from '../curios.ts';

export type CurioKind = 'pool' | 'nest';
export type CurioView = GenericCurioView<CurioKind>;

const NEST_ORDER: readonly WildId[] = ['geodig', 'driftshell', 'pingwing'];

function placeOnBridge(game: Game, islet: number): CurioSpot | null {
  const b = CAVES_BRIDGES[islet];
  const cfg = RULE_TUNING.curio;
  const tries: [number, number][] = [
    [cfg.bridgeLateral, cfg.bridgeInset],
    [cfg.bridgeLateral, cfg.bridgeFallbackInset[0]],
    [cfg.bridgeLateral, cfg.bridgeFallbackInset[1]],
    [cfg.bridgeLateral, cfg.bridgeFallbackInset[2]],
    [cfg.bridgeLateral, cfg.bridgeFallbackInset[3]],
    [cfg.bridgeFallbackLateral[1], cfg.bridgeInset],
    [cfg.bridgeFallbackLateral[2], cfg.bridgeInset],
    [cfg.bridgeFallbackLateral[3], cfg.bridgeInset],
  ];
  let x = b ? b.startX - b.dirX * cfg.bridgeInset : game.isletCenter(islet).x;
  let z = b ? b.startZ - b.dirZ * cfg.bridgeInset : game.isletCenter(islet).z;
  if (b) {
    let found = false;
    for (const side of [1, -1]) {
      for (const [lat, inset] of tries) {
        const cx = b.startX - b.dirX * inset + b.nx * lat * side;
        const cz = b.startZ - b.dirZ * inset + b.nz * lat * side;
        if (!insideIslet(islet, cx, cz, 1.0)) continue;
        if (!game.world.isWalkable(cx, cz)) continue;
        if (pathDistanceAt(islet, cx, cz) < PATH_WIDTH * 0.5 + 0.9) continue;
        let nearCrystal = false;
        for (const c of CAVES_CRYSTALS[islet] ?? []) {
          if (dist(cx, cz, c.x, c.z) < 2.2) nearCrystal = true;
        }
        if (nearCrystal) continue;
        x = cx;
        z = cz;
        found = true;
        break;
      }
      if (found) break;
    }
  }
  return { x, z };
}

function curioFlourish(game: Game, x: number, z: number): void {
  const py = game.world.heightAt(x, z);
  game.vfx.burst('tameHearts', { x, y: py + 0.8, z } as never);
  game.vfx.burst('tameBurst', { x, y: py + 0.8, z } as never);
  sfx(game, 'tameSuccess', x, z, 0.8, 1);
}

export const CAVE_CURIO_KINDS: readonly CurioKindDef<CurioKind>[] = [
  {
    id: 'nest',
    prompt: CURIO_PROMPTS.nest,
    afterArena: 1,
    available: (game) => game.assists.length === 0,
    place: (game, islet) => placeOnBridge(game, islet),
    complete(game, spot) {
      curioFlourish(game, spot.x, spot.z);
      const wild: WildId = NEST_ORDER.find((w) => !!ALLY_BEHAVIOURS[w]) ?? 'geodig';
      allyBehaviour(wild);
      game.addAssist(wild);
    },
  },
  {
    id: 'pool',
    prompt: CURIO_PROMPTS.pool,
    afterArena: 2,
    place: (game, islet) => placeOnBridge(game, islet),
    complete(game, spot) {
      curioFlourish(game, spot.x, spot.z);
      const cfg = RULE_TUNING.curio;
      for (const h of game.heroes) {
        if (h.down) continue;
        h.hp = Math.max(cfg.minHp, h.hp - cfg.poolHp);
      }
      game.events.push({ type: 'curioBoon', choices: cfg.poolChoices });
    },
  },
];

export class Curios extends GenericCurios<CurioKind> {
  constructor() {
    super(CAVE_CURIO_KINDS, { range: RULE_TUNING.curio.range, holdTime: RULE_TUNING.curio.holdTime });
  }
}
