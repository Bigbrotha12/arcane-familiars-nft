import { describe, expect, it } from 'vitest';
import { makeGame, addDummyEnemy, spawnDummyAt, hitEnemy, step } from './helpers.ts';
import { COMBO_NAMES, TUNING, comboId, dodgeRecharge, reactionKind } from '../tuning.ts';
import { damageHero } from '../combat.ts';

describe('element marks and reactions', () => {
  it('marks on a hero hit and refreshes for the same element', () => {
    const h = makeGame();
    const e = addDummyEnemy(h);
    const hpBefore = e.hp;
    hitEnemy(h, e, 'fire', 10);
    expect(e.mark).toBe('fire');
    expect(e.markT).toBeCloseTo(TUNING.markDuration, 1);
    expect(e.hp).toBe(hpBefore - 10);
    expect(h.game.stats.reactions).toBe(0);
    hitEnemy(h, e, 'fire', 10);
    expect(e.mark).toBe('fire');
    expect(h.game.stats.reactions).toBe(0);
  });

  it('fire + water triggers Steam Burst: area damage, slow and miss', () => {
    const h = makeGame();
    const e = addDummyEnemy(h, 'honeyguard', 3, 0);
    const near = addDummyEnemy(h, 'fernhop', 4.5, 0);
    near.stunT = 999;
    near.graceT = 0;
    near.state = 'stunned';
    hitEnemy(h, e, 'fire', 5);
    const hpNear = near.hp;
    const hpBefore = e.hp;
    hitEnemy(h, e, 'water', 5);
    expect(h.game.stats.reactions).toBe(1);
    expect(h.game.tutorialFlags.reacted).toBe(true);
    expect(near.hp).toBeLessThan(hpNear);
    expect(e.slowT).toBeGreaterThan(0);
    expect(e.slowFactor).toBeLessThan(1);
    expect(e.missT).toBeGreaterThan(0);
    expect(h.vfx.stats.burstNames.get('steam')).toBeGreaterThan(0);
    expect(e.hp).toBeLessThan(hpBefore - 5);
    expect(e.mark).toBe('water');
  });

  it('water + light triggers Prism Arc chaining to 4 enemies total', () => {
    const h = makeGame();
    const enemies = [];
    for (let i = 0; i < 6; i++) {
      const e = addDummyEnemy(h, 'fernhop', 3 + i * 0.8, 0);
      e.hp = 200;
      e.maxHp = 200;
      e.waverUsed = true;
      enemies.push(e);
    }
    hitEnemy(h, enemies[0], 'water', 5);
    hitEnemy(h, enemies[0], 'light', 5);
    expect(h.game.stats.reactions).toBe(1);
    const damaged = enemies.filter((e) => e.hp < 195).length;
    expect(damaged).toBe(4);
    // supercell chains twice more
    const h2 = makeGame();
    h2.game.giveBoon('supercell');
    const enemies2 = [];
    for (let i = 0; i < 8; i++) {
      const e = addDummyEnemy(h2, 'fernhop', 3 + i * 0.75, 0);
      e.hp = 200;
      e.maxHp = 200;
      e.waverUsed = true;
      enemies2.push(e);
    }
    hitEnemy(h2, enemies2[0], 'water', 5);
    hitEnemy(h2, enemies2[0], 'light', 5);
    const damaged2 = enemies2.filter((e) => e.hp < 195).length;
    expect(damaged2).toBeGreaterThan(damaged);
    expect(damaged2).toBeGreaterThanOrEqual(6);
  });

  it('fire + light triggers Solar Flare with heavy damage and stagger', () => {
    const h = makeGame();
    const e = addDummyEnemy(h, 'honeyguard', 4, 0);
    e.hp = 300;
    e.maxHp = 320;
    hitEnemy(h, e, 'fire', 5);
    const hpBefore = e.hp;
    hitEnemy(h, e, 'light', 5);
    expect(h.game.stats.reactions).toBe(1);
    expect(hpBefore - e.hp).toBeGreaterThan(45);
    expect(e.state).toBe('stunned');
    expect(h.vfx.stats.burstNames.get('solarFlare')).toBeGreaterThan(0);
  });

  it('mark expires after 5 seconds', () => {
    const h = makeGame();
    const e = addDummyEnemy(h);
    hitEnemy(h, e, 'fire', 5);
    expect(e.mark).toBe('fire');
    step(h.game, 4.8);
    expect(e.mark).toBe('fire');
    step(h.game, 0.4);
    expect(e.mark).toBeNull();
  });

  it('hitting a marked enemy with a different element consumes the old mark and applies the new one', () => {
    const h = makeGame();
    const e = addDummyEnemy(h, 'honeyguard', 4, 0);
    e.hp = 170;
    hitEnemy(h, e, 'fire', 5);
    hitEnemy(h, e, 'water', 5);
    expect(e.mark).toBe('water');
    expect(h.game.stats.reactions).toBe(1);
  });

  it('wind + any other element triggers Gale: pulls in, damages once, and spreads the other mark without chaining', () => {
    const h = makeGame();
    const target = addDummyEnemy(h, 'honeyguard', 3, 0);
    target.hp = 300;
    target.maxHp = 320;
    target.waverUsed = true;
    const near = addDummyEnemy(h, 'fernhop', 5.0, 0);
    near.hp = 200;
    near.maxHp = 200;
    near.waverUsed = true;
    const far = addDummyEnemy(h, 'fernhop', 10.0, 0);
    far.hp = 200;
    far.maxHp = 200;
    far.waverUsed = true;
    const hpTarget = target.hp;
    const hpFar = far.hp;
    hitEnemy(h, target, 'wind', 5);
    hitEnemy(h, target, 'fire', 5);
    expect(h.game.stats.reactions).toBe(1);
    expect(h.game.stats.reactions).toBe(1);
    expect(h.audio.played.some((p) => p.name === 'firestorm')).toBe(true);
    expect(h.vfx.stats.burstNames.get('firestorm')).toBe(1);
    expect(h.game.reactionFx.some((fx) => fx.kind === 'gale')).toBe(true);
    expect(target.hp).toBeLessThan(hpTarget - 5);
    expect(near.hp).toBeLessThan(200);
    expect(far.hp).toBe(hpFar);
    expect(near.mark).toBe('fire');
    expect(far.mark).toBeNull();
    // pulling: near enemy gains velocity toward the target
    expect(near.vx).toBeLessThan(0);
    const d0 = Math.hypot(near.x - target.x, near.z - target.z);
    step(h.game, 0.25);
    expect(Math.hypot(near.x - target.x, near.z - target.z)).toBeLessThan(d0);
    expect(h.game.stats.reactions).toBe(1);
  });

  it('Gale pull beams follow the dragged enemies as they move', () => {
    const h = makeGame();
    const target = addDummyEnemy(h, 'honeyguard', 3, 0);
    target.hp = 300;
    target.maxHp = 320;
    target.waverUsed = true;
    const near = addDummyEnemy(h, 'fernhop', 5.0, 0);
    near.hp = 200;
    near.maxHp = 200;
    near.waverUsed = true;
    hitEnemy(h, target, 'wind', 5);
    hitEnemy(h, target, 'fire', 5);
    expect(h.vfx.stats.beamCalls.length).toBe(1);
    const beam = h.vfx.stats.beamCalls[0]!;
    expect(beam.to().x).toBeCloseTo(target.x, 5);
    expect(beam.from().x).toBeCloseTo(near.x, 5);
    near.x += 2.5;
    near.z -= 1.2;
    target.x -= 0.7;
    target.z += 1.4;
    expect(beam.from().x).toBeCloseTo(near.x, 5);
    expect(beam.from().z).toBeCloseTo(near.z, 5);
    expect(beam.to().x).toBeCloseTo(target.x, 5);
    expect(beam.to().z).toBeCloseTo(target.z, 5);
  });

  it('earth + fire/water/light triggers Bloom: area damage, ~1.2 s hold, and a small active-hero heal', () => {
    for (const other of ['fire', 'water', 'light'] as const) {
      const h = makeGame();
      const hero = h.game.activeHero();
      hero.x = 0;
      hero.z = 0;
      const target = addDummyEnemy(h, 'honeyguard', 3, 0);
      target.hp = 320;
      target.maxHp = 320;
      target.waverUsed = true;
      const near = addDummyEnemy(h, 'fernhop', 5.0, 0);
      near.hp = 200;
      near.maxHp = 200;
      near.waverUsed = true;
      hero.hp = 50;
      const hpNear = near.hp;
      const hpTarget = target.hp;
      hitEnemy(h, target, 'earth', 5);
      hitEnemy(h, target, other, 5);
      expect(h.game.stats.reactions).toBe(1);
      const sound = { fire: 'magmaBurst', water: 'bloom', light: 'crystalBloom' }[other];
      expect(h.audio.played.some((p) => p.name === sound)).toBe(true);
      expect(h.game.reactionFx.some((fx) => fx.kind === 'bloom')).toBe(true);
      expect(near.hp).toBeLessThan(hpNear);
      expect(target.hp).toBeLessThan(hpTarget - 5);
      expect(near.state).toBe('stunned');
      expect(near.stunT).toBeGreaterThan(0.8);
      expect(hero.hp).toBe(50 + TUNING.react.bloom.heal);
      step(h.game, 0.6);
      const look = { fire: 'magmaBurst', water: 'bloomPetals', light: 'crystalBloom' }[other];
      expect(h.vfx.stats.burstNames.get(look)).toBe(1);
    }
  });

  it('wind + earth is Gale (wind rule wins) and same elements never react', () => {
    expect(reactionKind('wind', 'earth')).toBe('gale');
    expect(reactionKind('earth', 'wind')).toBe('gale');
    expect(reactionKind('earth', 'water')).toBe('bloom');
    expect(reactionKind('earth', 'earth')).toBeNull();
    expect(reactionKind('wind', 'wind')).toBeNull();
    expect(reactionKind('fire', 'water')).toBe('steam');
    expect(reactionKind('water', 'light')).toBe('prism');
    expect(reactionKind('fire', 'light')).toBe('solar');
    const h = makeGame();
    const e = addDummyEnemy(h, 'honeyguard', 3, 0);
    e.hp = 300;
    e.maxHp = 320;
    e.waverUsed = true;
    hitEnemy(h, e, 'earth', 5);
    hitEnemy(h, e, 'earth', 5);
    expect(h.game.stats.reactions).toBe(0);
    expect(e.mark).toBe('earth');
  });

  it('fire meeting a puddle turns it to steam and damages nearby enemies', () => {
    const h = makeGame();
    const e = addDummyEnemy(h, 'honeyguard', 4, 0);
    e.hp = 170;
    e.maxHp = 170;
    e.x = 2.5;
    e.z = 0;
    h.game.addPuddle(2, 0, 2);
    expect(h.world.sampleSurface(2, 0).wet).toBeGreaterThan(0);
    h.game.addFire(2, 0, 1.5, 3, 8, 'burn');
    expect(h.world.sampleSurface(2, 0).wet).toBeGreaterThan(0);
    expect(h.game.stats.reactions).toBeGreaterThan(0);
    expect(e.hp).toBeLessThan(170);
  });

  it('light projectiles electrify puddles they pass over', () => {
    const h = makeGame();
    h.game.setActiveHero(1, true, false);
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 4;
    h.game.addPuddle(0, 1.5, 1.6);
    h.frame.aimX = 0;
    h.frame.aimZ = -1;
    h.frame.attackPressed = true;
    h.game.stepFixed(1 / 60);
    h.frame.attackPressed = false;
    step(h.game, 0.7);
    expect(h.world.sampleSurface(0, 1.5).charged).toBeGreaterThan(0);
  });
});

describe('hero combat feel', () => {
  it('perfect dodge grants slow motion and a crit on the next hit', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    const enemy = addDummyEnemy(h);
    h.frame.moveX = 1;
    h.frame.dodgePressed = true;
    h.game.stepFixed(1 / 60);
    expect(hero.dodgeActive).toBe(true);
    expect(hero.dodgeT).toBeLessThanOrEqual(TUNING.dodge.perfectWindow);
    const res = damageHero(h.game, hero, 20, 'test');
    expect(res).toBe('perfect');
    expect(h.game.slowmoT).toBeGreaterThan(0);
    expect(h.game.nextCrit).toBe(true);
    expect(hero.hp).toBe(hero.maxHp);
    const before = enemy.hp;
    hitEnemy(h, enemy, 'fire', 10);
    expect(before - enemy.hp).toBeGreaterThan(10);
    expect(h.game.nextCrit).toBe(false);
  });

  it('dodge i-frames last 0.22 s and normal dodge does not grant a crit', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    h.frame.moveX = 1;
    h.frame.dodgePressed = true;
    h.game.stepFixed(1 / 60);
    h.frame.dodgePressed = false;
    // advance to 0.18s into dodge (still inside i-frames, past perfect window)
    step(h.game, 0.17);
    expect(hero.dodgeActive).toBe(true);
    const res = damageHero(h.game, hero, 20, 'test');
    expect(res).toBe('dodged');
    expect(h.game.nextCrit).toBe(false);
    expect(hero.hp).toBe(hero.maxHp);
    step(h.game, 0.2);
    expect(hero.dodgeActive).toBe(false);
    const res2 = damageHero(h.game, hero, 20, 'test');
    expect(res2).toBe('hit');
    expect(hero.hp).toBe(hero.maxHp - 20);
  });

  it('dodge has 2 charges and recharges them one after the other', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    h.frame.moveX = 1;
    h.frame.dodgePressed = true;
    h.game.stepFixed(1 / 60);
    h.frame.dodgePressed = false;
    expect(hero.dodgeCharges).toBe(1);
    // wait for dodge to end, then second dodge
    step(h.game, 0.35);
    h.frame.dodgePressed = true;
    h.game.stepFixed(1 / 60);
    h.frame.dodgePressed = false;
    expect(hero.dodgeCharges).toBe(0);
    const each = dodgeRecharge(hero.speed);
    step(h.game, each - 0.3);
    expect(hero.dodgeCharges).toBe(1);
    step(h.game, each);
    expect(hero.dodgeCharges).toBe(2);
  });

  it('hurt grants 0.6 s mercy invulnerability and resets combo timer after 3 s', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    const enemy = addDummyEnemy(h);
    expect(damageHero(h.game, hero, 15, 'test')).toBe('hit');
    expect(hero.invuln).toBeCloseTo(0.6, 2);
    expect(damageHero(h.game, hero, 15, 'test')).toBe('immune');
    step(h.game, 0.65);
    hitEnemy(h, enemy, 'fire', 5);
    expect(h.game.combo).toBeGreaterThan(0);
    step(h.game, 2.9);
    expect(h.game.combo).toBeGreaterThan(0);
    step(h.game, 0.2);
    expect(h.game.combo).toBe(0);
  });

  it('attacks lunge toward the nearest enemy within 40 degrees of aim', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    hero.prevX = 0;
    hero.prevZ = 0;
    const enemy = spawnDummyAt(h, 'fernhop', 0, -2.5);
    const startDist = Math.hypot(enemy.x - hero.x, enemy.z - hero.z);
    h.frame.aimX = 0;
    h.frame.aimZ = -1;
    h.frame.attackPressed = true;
    h.frame.cursorX = 0;
    h.frame.cursorZ = -3;
    h.game.stepFixed(1 / 60);
    h.frame.attackPressed = false;
    expect(hero.attacking).toBe(true);
    const newDist = Math.hypot(enemy.x - hero.x, enemy.z - hero.z);
    expect(newDist).toBeLessThan(startDist);
    // strike lands shortly after windup
    step(h.game, 0.36);
    expect(enemy.hp).toBeLessThan(enemy.maxHp);
    expect(enemy.mark).toBe('fire');
  });

  it('does not lunge toward enemies outside the 40 degree cone', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const enemy = spawnDummyAt(h, 'fernhop', 2.5, 0);
    h.frame.aimX = 0;
    h.frame.aimZ = -1;
    h.frame.attackPressed = true;
    h.game.stepFixed(1 / 60);
    h.frame.attackPressed = false;
    expect(hero.attacking).toBe(true);
    expect(Math.hypot(enemy.x - hero.x, enemy.z - hero.z)).toBeCloseTo(2.5, 1);
    expect(enemy.hp).toBe(enemy.maxHp);
  });

  it('renders attack interpolation data and animation events', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    h.frame.attackPressed = true;
    h.game.stepFixed(1 / 60);
    expect(hero.anim.seq).toBeGreaterThan(0);
    expect(hero.anim.name).toBe('attack1');
  });

  it('swapping triggers an entry strike, invulnerability and per-familiar cooldown', () => {
    const h = makeGame();
    const enemy = addDummyEnemy(h, 'honeyguard', 4, 0);
    h.game.placeAtIslet(0);
    const startHero = h.game.activeHero();
    const target = h.game.heroes[1];
    // place enemy near hero
    enemy.x = startHero.x + 1.5;
    enemy.z = startHero.z;
    enemy.graceT = 0;
    enemy.state = 'stunned';
    enemy.stunT = 999;
    enemy.hp = 170;
    h.frame.pickHero = 1;
    h.game.stepFixed(1 / 60);
    expect(h.game.activeIndex).toBe(1);
    expect(target.active).toBe(true);
    expect(target.invuln).toBeGreaterThan(0.3);
    expect(enemy.hp).toBeLessThan(170);
    expect(enemy.mark).toBe('light');
    expect(startHero.cooldowns.swap).toBeCloseTo(TUNING.swap.cooldown, 1);
    expect(target.cooldowns.swap).toBeCloseTo(TUNING.swap.cooldown, 1);
    // cannot immediately swap back to startHero
    h.frame.pickHero = 0;
    h.game.stepFixed(1 / 60);
    expect(h.game.activeIndex).toBe(1);
  });

  it('melee combo chains when attack is held', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    spawnDummyAt(h, 'fernhop', hero.x, hero.z - 1.5);
    h.frame.attackHeld = true;
    h.frame.aimX = 0;
    h.frame.aimZ = -1;
    let maxStepSeen = 0;
    for (let i = 0; i < 90; i++) {
      h.game.stepFixed(1 / 60);
      if (hero.attacking) maxStepSeen = Math.max(maxStepSeen, hero.attackStep);
    }
    expect(maxStepSeen).toBeGreaterThanOrEqual(2);
  });
});

function sturdyEnemy(h: ReturnType<typeof makeGame>, x = 3, z = 0, hp = 1000) {
  const e = addDummyEnemy(h, 'honeyguard', x, z);
  e.hp = hp;
  e.maxHp = hp;
  e.waverUsed = true;
  return e;
}

describe('combo ids, names and extras', () => {
  it('keeps reactionKind for wind and earth and maps ten combos with names', () => {
    expect(reactionKind('wind', 'earth')).toBe('gale');
    expect(reactionKind('earth', 'fire')).toBe('bloom');
    const pairs: [Parameters<typeof comboId>[0], Parameters<typeof comboId>[1], string][] = [
      ['fire', 'water', 'steam'],
      ['water', 'light', 'prism'],
      ['fire', 'light', 'solar'],
      ['wind', 'earth', 'gale'],
      ['earth', 'water', 'bloom'],
      ['fire', 'wind', 'firestorm'],
      ['water', 'wind', 'maelstrom'],
      ['light', 'wind', 'aurora'],
      ['fire', 'earth', 'magma'],
      ['light', 'earth', 'crystalBloom'],
    ];
    for (const [a, b, id] of pairs) {
      expect(comboId(a, b)).toBe(id);
      expect(comboId(b, a)).toBe(id);
      expect(COMBO_NAMES[id as keyof typeof COMBO_NAMES].length).toBeGreaterThan(3);
    }
    expect(comboId('fire', 'fire')).toBeNull();
    expect(Object.keys(COMBO_NAMES)).toHaveLength(10);
  });

  it('pushes a combo event for every combo', () => {
    const pairs: [Parameters<typeof comboId>[0], Parameters<typeof comboId>[1], string][] = [
      ['fire', 'water', 'steam'],
      ['water', 'light', 'prism'],
      ['fire', 'light', 'solar'],
      ['wind', 'earth', 'gale'],
      ['earth', 'water', 'bloom'],
      ['fire', 'wind', 'firestorm'],
      ['water', 'wind', 'maelstrom'],
      ['light', 'wind', 'aurora'],
      ['fire', 'earth', 'magma'],
      ['light', 'earth', 'crystalBloom'],
    ];
    for (const [a, b, id] of pairs) {
      const h = makeGame();
      const e = sturdyEnemy(h);
      hitEnemy(h, e, a, 5);
      hitEnemy(h, e, b, 5);
      expect(
        h.game.events.some(
          (ev) => (ev as { type: string; id?: string }).type === 'combo' && (ev as { id?: string }).id === id
        )
      ).toBe(true);
      expect(h.game.stats.reactions).toBe(1);
    }
  });

  it('no two combos look or sound the same', () => {
    const elements = ['fire', 'water', 'light', 'wind', 'earth'] as const;
    const looks = new Set<string>();
    const sounds = new Set<string>();
    for (const [i, a] of elements.entries())
      for (const b of elements.slice(i + 1)) {
        const h = makeGame();
        const e = sturdyEnemy(h);
        hitEnemy(h, e, a, 5);
        const [bursts, played] = [new Map(h.vfx.stats.burstNames), h.audio.played.length];
        hitEnemy(h, e, b, 5);
        looks.add([...h.vfx.stats.burstNames].flatMap(([n, c]) => (c > (bursts.get(n) ?? 0) ? n : [])).join());
        sounds.add(
          h.audio.played
            .slice(played)
            .map((p) => p.name)
            .join()
        );
      }
    expect(looks.size).toBe(10);
    expect(sounds.size).toBe(10);
  });

  it('fire + wind is Gale plus Firestorm: burns enemies, never the ground the player stands on', () => {
    const h = makeGame();
    const e = sturdyEnemy(h);
    const before = h.world.igniteCount;
    hitEnemy(h, e, 'fire', 5);
    hitEnemy(h, e, 'wind', 5);
    expect(h.game.reactionFx.some((fx) => fx.kind === 'gale')).toBe(true);
    expect(h.world.igniteCount).toBe(before);
    expect(e.burnT).toBeCloseTo(3, 5);
    expect(h.vfx.stats.lastNumberStyle).toBe('reaction');
  });

  it('water + wind is Gale plus Maelstrom water radius 3', () => {
    const h = makeGame();
    const e = sturdyEnemy(h);
    const before = h.world.soakCount;
    hitEnemy(h, e, 'water', 5);
    hitEnemy(h, e, 'wind', 5);
    expect(h.game.reactionFx.some((fx) => fx.kind === 'gale')).toBe(true);
    expect(h.world.soakCount).toBeGreaterThan(before);
  });

  it('light + wind is Gale plus Aurora: abilities recharge 30% faster for 3 s', () => {
    const control = makeGame();
    const h = makeGame();
    const e = sturdyEnemy(h);
    hitEnemy(h, e, 'light', 5);
    hitEnemy(h, e, 'wind', 5);
    expect(h.game.auroraT).toBeCloseTo(3, 5);
    const ch = control.game.activeHero();
    const hero = h.game.activeHero();
    for (const x of [ch, hero]) {
      x.cooldowns.q = 10;
      x.cooldowns.e = 10;
    }
    step(control.game, 3);
    step(h.game, 3);
    expect(ch.cooldowns.q - hero.cooldowns.q).toBeCloseTo(0.9, 1);
    expect(ch.cooldowns.e - hero.cooldowns.e).toBeCloseTo(0.9, 1);
  });

  it('fire + earth is Bloom plus Magma Burst: rooted enemies burn', () => {
    const h = makeGame();
    const e = sturdyEnemy(h, 3, 0);
    const near = spawnDummyAt(h, 'fernhop', e.x + 1.2, e.z);
    near.hp = 200;
    near.maxHp = 200;
    near.waverUsed = true;
    const before = h.world.igniteCount;
    hitEnemy(h, e, 'earth', 5);
    hitEnemy(h, e, 'fire', 5);
    expect(h.game.reactionFx.some((fx) => fx.kind === 'bloom')).toBe(true);
    expect(h.world.igniteCount).toBe(before);
    expect(near.burnT).toBeCloseTo(3, 5);
    expect(near.state).toBe('stunned');
    expect(near.stunT).toBeGreaterThanOrEqual(1);
  });

  it('light + earth is Bloom plus Crystal Bloom: five shards that hit others and never mark', () => {
    const h = makeGame();
    const e = sturdyEnemy(h);
    hitEnemy(h, e, 'light', 5);
    hitEnemy(h, e, 'earth', 5);
    expect(h.game.reactionFx.some((fx) => fx.kind === 'bloom')).toBe(true);
    const shards = h.game.projectiles.filter((p) => p.source === 'crystalBloom');
    expect(shards).toHaveLength(5);
    const other = spawnDummyAt(h, 'honeyguard', e.x + Math.sin(0.3) * 2.6, e.z + Math.cos(0.3) * 2.6);
    const [hpTarget, hpOther] = [e.hp, other.hp];
    step(h.game, 0.4);
    expect(e.hp).toBe(hpTarget);
    expect(other.hp).toBeLessThan(hpOther);
    expect(other.mark).toBeNull();
    expect(h.game.stats.reactions).toBe(1);
  });
});
