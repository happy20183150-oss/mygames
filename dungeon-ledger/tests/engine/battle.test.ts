import { describe, expect, it } from 'vitest';
import { TRAP_DEFS } from '../../src/shared/config';
import type { GameState } from '../../src/shared/types';
import {
  addItem,
  clearTraps,
  cloneStaff,
  engineWith,
  expectBalanced,
  must,
  patch,
  refused,
  setTrap,
  startWith,
  stepUntil,
} from './helpers';

/** No guards at all except a harmless farmhand, so traps can be observed alone. */
function unmanned(state: GameState): void {
  state.farm.plots = [
    { id: 'p', soilQuality: 50, cropType: null, daysGrown: 0, daysRequired: 0, strainGrade: 1, fertilizedWithCompost: false, readyToHarvest: false },
  ];
  state.staff = [
    ...state.staff.map((member) => ({ ...member, assignment: { kind: 'farm' as const } })),
    // A lone hauler by the core stops the family head from being auto-deployed.
    cloneStaff(state.staff[1], { id: 'decoy', name: 'decoy', role: 'hauler', assignment: { kind: 'tile', x: 12, y: 5 } }),
  ];
}

const trapAt = (state: GameState, x: number, y = 5) => state.dungeon.tiles[y][x].trap!;

describe('real-time flow', () => {
  it('spawns at the entrance and moves smoothly along the corridor', () => {
    const engine = engineWith();
    must(engine, { type: 'START_DAY' });
    expect(engine.getState().phase).toBe('battle');
    expect(stepUntil(engine, (s) => s.battle!.enemies.length > 0, 5)).toBe(true);
    const { id, x: startX } = engine.getState().battle!.enemies[0];
    let lastX = startX;
    for (let i = 0; i < 30; i++) {
      engine.stepBattle(1 / 60);
      const enemy = engine.getState().battle!.enemies.find((entry) => entry.id === id)!;
      expect(enemy.x).toBeGreaterThan(lastX);
      expect(enemy.x - lastX).toBeLessThan(0.05);
      expect(enemy.y).toBe(5);
      lastX = enemy.x;
    }
  });

  it('honours speed, pause and the per-frame clamp', () => {
    const engine = engineWith();
    must(engine, { type: 'START_DAY' });
    engine.stepBattle(10);
    expect(engine.getState().battle!.elapsedSeconds).toBeCloseTo(0.25);
    must(engine, { type: 'SET_BATTLE_SPEED', speed: 4 });
    engine.stepBattle(0.1);
    expect(engine.getState().battle!.elapsedSeconds).toBeCloseTo(0.65);
    must(engine, { type: 'SET_BATTLE_SPEED', speed: 0 });
    const paused = engine.getState();
    engine.stepBattle(0.1);
    engine.stepBattle(Number.NaN);
    expect(engine.getState()).toBe(paused);
    refused(engine, { type: 'PLACE_TRAP', x: 7, y: 5, trapType: 'spike_trap' });
  });

  it('wins day one with the starting setup across many seeds', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const engine = engineWith(() => {}, seed);
      const cash = engine.getState().cash;
      must(engine, { type: 'START_DAY' });
      engine.skipToSettlement();
      const { battleSummary, cashAfter } = engine.getState().lastSettlement!;
      expect(battleSummary!.defeated).toBe(3);
      expect(battleSummary!.coreDamage).toBe(0);
      expect(battleSummary!.trapsTriggered).toBeGreaterThan(0);
      expect(cashAfter).toBeGreaterThan(cash);
    }
  });

  it('never mutates snapshots that were already handed out', () => {
    const engine = engineWith();
    must(engine, { type: 'START_DAY' });
    const snapshot = engine.getState();
    const frozen = JSON.stringify(snapshot);
    const seen: GameState[] = [];
    const unsubscribe = engine.subscribe((state) => seen.push(state));
    for (let i = 0; i < 100; i++) engine.stepBattle(0.05);
    engine.skipToSettlement();
    expect(JSON.stringify(snapshot)).toBe(frozen);
    expect(new Set(seen).size).toBe(101);
    unsubscribe();
    must(engine, { type: 'FINISH_SETTLEMENT' });
    expect(seen).toHaveLength(101);
  });

  it('is deterministic for the same seed when skipping', () => {
    const run = (seed: number): string => {
      const engine = engineWith(() => {}, seed);
      must(engine, { type: 'START_DAY' });
      engine.skipToSettlement();
      return JSON.stringify(engine.getState());
    };
    expect(run(99)).toBe(run(99));
    expect(run(99)).not.toBe(run(100));
  });

  it('gives stepping and skipping the same result for equal time slices', () => {
    const stepped = engineWith();
    const skipped = engineWith();
    for (const engine of [stepped, skipped]) must(engine, { type: 'START_DAY' });
    expect(stepUntil(stepped, (s) => s.phase !== 'battle')).toBe(true);
    skipped.skipToSettlement();
    expect(stepped.getState()).toEqual(skipped.getState());
  });
});

describe('traps', () => {
  it('damages enemies and wears down with every trigger', () => {
    const engine = startWith(engineWith(unmanned), 'infantry');
    stepUntil(engine, (s) => trapAt(s, 4).triggersTotal >= 2);
    const state = engine.getState();
    const trap = trapAt(state, 4);
    expect(trap.durability).toBeCloseTo(100 - trap.triggersTotal * TRAP_DEFS.spike_trap.wearPerTrigger, 5);
    const enemy = state.battle!.enemies[0];
    expect(enemy.hp).toBeLessThan(enemy.maxHp);
    expect(state.battle!.stats.trapsTriggered).toBe(trap.triggersTotal);
  });

  it('stops firing once broken', () => {
    const engine = startWith(
      engineWith((state) => {
        unmanned(state);
        trapAt(state, 4).durability = 5;
      }),
      'infantry',
      3,
    );
    stepUntil(engine, (s) => s.phase !== 'battle');
    expect(trapAt(engine.getState(), 4).triggersTotal).toBe(1);
    expect(trapAt(engine.getState(), 4).durability).toBe(0);
    must(engine, { type: 'FINISH_SETTLEMENT', repairAllTraps: true });
    expect(trapAt(engine.getState(), 4).durability).toBe(100);
  });

  it('reinforced traps and a maintenance bay reduce wear and repair cost', () => {
    const wearFor = (mutate: (state: GameState) => void): number => {
      const engine = startWith(engineWith((state) => { unmanned(state); mutate(state); }), 'infantry');
      stepUntil(engine, (s) => trapAt(s, 4).triggersTotal === 1);
      return 100 - trapAt(engine.getState(), 4).durability;
    };
    const plain = wearFor(() => {});
    const tech = wearFor((state) => { state.unlockedTechs = ['reinforced_traps']; });
    const bay = wearFor((state) => {
      state.facilities.push({ ...state.facilities[1], id: 'bay', type: 'maintenance_bay' });
    });
    expect(tech).toBeLessThan(plain);
    expect(bay).toBeLessThan(plain);
  });

  it('slows with tar, burns with fire and shreds armour with shock', () => {
    const observe = (type: 'tar_pit' | 'flame_vent' | 'shock_coil') => {
      const engine = startWith(
        engineWith((state) => {
          unmanned(state);
          clearTraps(state);
          setTrap(state, 4, 5, type);
        }),
        'heavy_trooper',
      );
      stepUntil(engine, (s) => trapAt(s, 4).triggersTotal === 1);
      return engine.getState().battle!.enemies[0];
    };
    expect(observe('tar_pit').slowTimer).toBeGreaterThan(0);
    expect(observe('flame_vent').burnTimer).toBeGreaterThan(0);
    const shocked = observe('shock_coil');
    expect(shocked.shockTimer).toBeGreaterThan(0);
    expect(shocked.armor).toBeCloseTo(0.36 * 0.55, 2);
  });

  it('lets sappers sabotage traps far beyond normal wear', () => {
    const durabilityAfter = (archetype: 'sapper' | 'infantry'): number => {
      const engine = startWith(
        engineWith((state) => {
          unmanned(state);
          clearTraps(state);
          setTrap(state, 6, 5, 'tar_pit');
        }),
        archetype,
      );
      stepUntil(engine, (s) => s.phase !== 'battle');
      return trapAt(engine.getState(), 6).durability;
    };
    expect(durabilityAfter('sapper')).toBe(0);
    expect(durabilityAfter('infantry')).toBeGreaterThan(80);
  });

  it('forces enemies to break barricades before passing', () => {
    const engine = engineWith((state) => { unmanned(state); clearTraps(state); });
    must(engine, { type: 'PLACE_BARRICADE', x: 3, y: 5 });
    startWith(engine, 'infantry');
    stepUntil(engine, (s) => (s.dungeon.tiles[5][3].barricadeHp ?? 90) < 90);
    expect(engine.getState().battle!.enemies[0].x).toBeLessThan(3);
    stepUntil(engine, (s) => s.dungeon.tiles[5][3].kind === 'floor');
    expect(engine.getState().dungeon.tiles[5][3].kind).toBe('floor');
    expect(engine.getState().dungeon.tiles[5][3].barricadeHp).toBeUndefined();
  });
});

describe('defenders and loot', () => {
  it('fights harder and survives better when equipped', () => {
    const fight = (equipped: boolean) => {
      const engine = engineWith((state) => {
        clearTraps(state);
        addItem(state, 'artisan_blade', { id: 'blade', quality: 80 });
        addItem(state, 'siege_cuirass', { id: 'plate', quality: 80 });
      });
      if (equipped) {
        must(engine, { type: 'EQUIP_ITEM', staffId: 'staff_johan', itemId: 'blade', slot: 'weapon' });
        must(engine, { type: 'EQUIP_ITEM', staffId: 'staff_johan', itemId: 'plate', slot: 'armor' });
      }
      startWith(engine, 'heavy_trooper');
      stepUntil(engine, (s) => s.battle!.stage !== 'active' || s.battle!.defenders[0].state === 'downed');
      const { battle } = engine.getState();
      return { hp: battle!.defenders[0].hp, time: battle!.elapsedSeconds, attack: battle!.defenders[0].attack };
    };
    const bare = fight(false);
    const geared = fight(true);
    expect(geared.attack).toBeGreaterThan(bare.attack + 10);
    expect(geared.hp).toBeGreaterThan(bare.hp);
    expect(geared.time).toBeLessThan(bare.time);
  });

  it('applies the tactician aura to the whole team', () => {
    const attackOfJohan = (focus: 'tactician' | 'ace_combat'): number => {
      const engine = engineWith((state) => {
        state.staff.push(
          cloneStaff(state.staff[1], { id: 'second', name: 'second', growthFocus: focus, assignment: { kind: 'idle' } }),
        );
      });
      must(engine, { type: 'START_DAY' });
      return engine.getState().battle!.defenders.find((d) => d.staffId === 'staff_johan')!.attack;
    };
    expect(attackOfJohan('tactician')).toBeGreaterThan(attackOfJohan('ace_combat'));
  });

  it('drops battle-damaged loot that a hauler visibly carries home', () => {
    const engine = engineWith((state) => {
      state.staff.push(
        cloneStaff(state.staff[1], {
          id: 'hauler', name: '運び手', role: 'hauler', aptitude: 'hauler', assignment: { kind: 'idle' },
        }),
      );
    });
    startWith(engine, 'infantry', 2);
    expect(stepUntil(engine, (s) => s.battle!.lootDrops.length > 0)).toBe(true);
    const dropId = engine.getState().battle!.lootDrops[0].id;
    const cashBefore = engine.getState().cash;
    const carrying = (s: GameState) => s.battle!.defenders.find((d) => d.carryingLootId === dropId);
    expect(stepUntil(engine, (s) => carrying(s) !== undefined)).toBe(true);
    expect(engine.getState().battle!.effects.some((fx) => fx.kind === 'loot_pickup')).toBe(true);
    const start = carrying(engine.getState())!;
    engine.stepBattle(0.1);
    const moved = carrying(engine.getState())!;
    const drop = engine.getState().battle!.lootDrops.find((d) => d.id === dropId)!;
    expect(moved.x !== start.x || moved.y !== start.y).toBe(true);
    expect([drop.x, drop.y]).toEqual([moved.x, moved.y]);
    expect(drop.collected).toBe(false);
    stepUntil(engine, (s) => s.battle!.lootDrops.find((d) => d.id === dropId)!.collected);
    const banked = engine.getState().battle!.lootDrops.find((d) => d.id === dropId)!;
    expect(banked.collectorStaffId).not.toBeNull();
    expect(engine.getState().cash).toBeGreaterThanOrEqual(cashBefore + banked.cashAmount);
    stepUntil(engine, (s) => s.phase !== 'battle');
    expect(engine.getState().battle!.lootDrops.every((d) => d.collected)).toBe(true);
    expectBalanced(engine.getState().lastSettlement!);
  });

  it('generates unappraised, damaged items and records them in the summary', () => {
    let items = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const engine = engineWith(() => {}, seed);
      const owned = new Set(engine.getState().inventory.map((item) => item.id));
      must(engine, { type: 'START_DAY' });
      engine.skipToSettlement();
      const state = engine.getState();
      const fresh = state.inventory.filter((item) => !owned.has(item.id));
      expect(state.lastSettlement!.battleSummary!.recoveredItems.map((item) => item.id).sort()).toEqual(
        fresh.map((item) => item.id).sort(),
      );
      for (const item of fresh) {
        expect(item.appraised).toBe(false);
        expect(item.condition).toBeGreaterThanOrEqual(14);
        expect(item.condition).toBeLessThanOrEqual(56);
        expect(item.potential).toBeGreaterThanOrEqual(12);
        expect(item.potential).toBeLessThanOrEqual(95);
      }
      items += fresh.length;
    }
    expect(items).toBeGreaterThan(10);
  });

  it('converts loot into materials when the warehouse is full', () => {
    const engine = engineWith((state) => {
      while (state.inventory.length < 18) addItem(state, 'battlefield_remains', {});
      state.staff[1].stats.combat = 90;
    });
    const before = engine.getState();
    startWith(engine, 'infantry', 8);
    engine.skipToSettlement();
    const after = engine.getState();
    expect(after.battle!.stats.itemsDropped).toBeGreaterThan(0);
    expect(after.inventory).toHaveLength(18);
    expect(after.materials.iron_scrap).toBeGreaterThan(before.materials.iron_scrap);
    expect(after.lastSettlement!.battleSummary!.recoveredItems).toHaveLength(0);
  });
});

describe('era 3 bombardment', () => {
  const bombard = (withAegis: boolean) => {
    const engine = engineWith((state) => {
      state.day = 16;
      state.era = 3;
      unmanned(state);
      state.staff[2].assignment = { kind: 'tile', x: 11, y: 5 };
      clearTraps(state);
      if (withAegis) {
        state.unlockedTechs = ['reinforced_traps', 'shock_engineering', 'aegis_shielding'];
        setTrap(state, 10, 5, 'aegis_node');
      }
    });
    startWith(engine, 'artillery_spotter');
    return engine;
  };

  it('telegraphs, then hits when nothing shields the target', () => {
    const engine = bombard(false);
    expect(stepUntil(engine, (s) => s.battle!.effects.some((fx) => fx.kind === 'bombard_warn'))).toBe(true);
    expect(engine.getState().battle!.stats.bombardmentsHit).toBe(0);
    expect(stepUntil(engine, (s) => s.battle!.stats.bombardmentsHit > 0, 5)).toBe(true);
    const { battle, coreHp } = engine.getState();
    expect(battle!.stats.bombardmentsBlocked).toBe(0);
    expect(coreHp < 100 || battle!.defenders[0].hp < battle!.defenders[0].maxHp).toBe(true);
  });

  it('is intercepted by an operational aegis node, which wears down', () => {
    const engine = bombard(true);
    expect(stepUntil(engine, (s) => s.battle!.stats.bombardmentsBlocked > 0)).toBe(true);
    const state = engine.getState();
    expect(state.battle!.stats.bombardmentsHit).toBe(0);
    expect(state.coreHp).toBe(100);
    expect(trapAt(state, 10).durability).toBeLessThan(100);
    expect(state.battle!.effects.some((fx) => fx.kind === 'aegis_block')).toBe(true);
  });

  it('is not stopped by a broken aegis node', () => {
    const engine = patch(bombard(true), (state) => { trapAt(state, 10).durability = 0; });
    stepUntil(engine, (s) => s.battle!.stats.bombardmentsHit > 0, 30);
    expect(engine.getState().battle!.stats.bombardmentsHit).toBeGreaterThan(0);
    expect(engine.getState().battle!.stats.bombardmentsBlocked).toBe(0);
  });
});

describe('defeat', () => {
  it('collapses when the core falls and recovers through an emergency rebuild', () => {
    const engine = engineWith((state) => { unmanned(state); clearTraps(state); state.coreHp = 12; });
    startWith(engine, 'infantry', 4);
    engine.skipToSettlement();
    const collapsed = engine.getState();
    expect(collapsed.phase).toBe('collapsed');
    expect(collapsed.coreHp).toBe(0);
    expectBalanced(collapsed.lastSettlement!);
    refused(engine, { type: 'START_DAY' });
    must(engine, { type: 'EMERGENCY_REBUILD' });
    const rebuilt = engine.getState();
    expect(rebuilt.phase).toBe('planning');
    expect(rebuilt.coreHp).toBe(60);
    expect(rebuilt.cash).toBe(collapsed.cash - 120);
    expect(rebuilt.nextRaidForecast.isRaidDay).toBe(false);
    must(engine, { type: 'START_DAY' });
    expectBalanced(engine.getState().lastSettlement!);
  });
});
