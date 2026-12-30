import { describe, expect, it, vi } from 'vitest'
import { createGameEngine } from '../../src/engine'
import { addFever, breakGuard, dash, hit, tick } from '../../src/engine/combat'
import { spawnBoss, spawnEnemy } from '../../src/engine/director'
import { confirm } from '../../src/engine/rewards'
import { RNG } from '../../src/engine/rng'
import { Run } from '../../src/engine/state'
import { sanitizeSave } from '../../src/engine/storage'
import { shoot } from '../../src/engine/weapons'
import { COMBO_MILESTONES, COMBO_WINDOW_SEC } from '../../src/shared/catalog'

function setup() {
  const r = new Run(sanitizeSave(null), new RNG(2), () => {})
  r.phase('playing')
  r.nextWave = Infinity
  r.crit = 0
  r.s.player.equippedWeapons = []
  return r
}

describe('dash combat', () => {
  it('hints on pink bullets, reverses only parryable shots and deals 3.5x with heavy guard damage', () => {
    const r = setup(), s = r.s, p = s.player
    spawnBoss(r, 'king_pudding')
    const b = s.boss!
    const pink = shoot(r, { x: p.x, y: p.y - 88 }, 'pink_candy', 0, 0, 10, 1, 10)
    const orange = shoot(r, { x: p.x, y: p.y + 60 }, 'custard_drop', 0, 0, 10, 1, 12)
    tick(r, 1 / 60)
    expect(p.parryHintNearby).toBe(true)
    dash(r)
    expect(pink).toMatchObject({ owner: 'player', visual: 'counter_star', parryable: false })
    expect(orange.owner).toBe('enemy')
    expect(p.parryHintNearby).toBe(false)
    expect(p.invulnSec).toBeCloseTo(0.38)
    expect(s.hitStopSec).toBeCloseTo(0.045)
    expect(s.parryCount).toBe(1)
    expect(s.fever.gauge).toBe(22)
    expect(s.save.achievementProgress.parry_sparkle).toBe(1)
    expect(r.events).toContainEqual(expect.objectContaining({ type: 'parry', reflectedCount: 1, feverGain: 22 }))
    for (let i = 0; i < 14; i++) tick(r, 1 / 60)
    expect(b.maxHp - b.hp).toBe(35)
    expect(b.maxGuard - b.guard).toBe(90)
    expect(s.projectiles.some(q => q.visual === 'dash_cream')).toBe(true)
  })

  it('can parry a real opening teacup volley and freezes exactly 45 ms', () => {
    const game = createGameEngine({ seed: 3, disableStorage: true })
    game.startRun()
    const s = game.getSnapshot()
    for (let i = 0; i < 150 && !s.player.parryHintNearby; i++) game.step(1 / 60)
    expect(s.player.parryHintNearby).toBe(true)
    const t = s.elapsedSec
    game.triggerDash()
    game.step(0.04)
    expect(s.elapsedSec).toBe(t)
    game.step(0.01)
    expect(s.elapsedSec - t).toBeCloseTo(0.005)
    expect(s.projectiles.some(q => q.visual === 'counter_star')).toBe(true)
  })

  it('knocks the first target into the next target while invulnerable', () => {
    const r = setup(), p = r.s.player
    const first = spawnEnemy(r, 'biscuit_knight', 0)!
    const next = spawnEnemy(r, 'gummy_bear', 0)!
    Object.assign(first, { x: p.x + 40, y: p.y })
    Object.assign(next, { x: p.x + 110, y: p.y })
    r.s.stick.dx = 1
    dash(r)
    for (let i = 0; i < 4; i++) tick(r, 1 / 60)
    expect(first.vx).toBeGreaterThan(0)
    expect(first.hp).toBe(first.maxHp)
    expect(next.hp).toBeLessThan(next.maxHp)
    expect(r.events.some(e => e.type === 'bowling_hit' && e.damage === 38)).toBe(true)
    expect(p.hp).toBe(p.maxHp)
  })
})

describe('boss patterns', () => {
  it.each([
    { kind: 'king_pudding', phase: 1, shots: 6, interval: 0.85, speed: 76, damage: 30, escorts: 2 },
    { kind: 'macaron_queen', phase: 1, shots: 12, interval: 0.62, speed: 122, damage: 28, escorts: 4 },
    { kind: 'macaron_queen', phase: 2, shots: 16, interval: 0.44, speed: 122, damage: 28, escorts: 5 },
  ] as const)('scales $kind phase $phase volleys, telegraphed damage and escorts', pattern => {
    const r = setup(), s = r.s
    s.stageId = 'galaxy_patisserie'
    spawnBoss(r, pattern.kind)
    const b = s.boss!
    if (pattern.phase === 2) b.hp = b.maxHp / 2
    r.volleyTimer = 1 / 60
    tick(r, 1 / 60)
    expect(Math.hypot(b.vx, b.vy)).toBeCloseTo(pattern.speed)
    expect(s.projectiles).toHaveLength(pattern.shots)
    expect(r.volleyTimer).toBeCloseTo(pattern.interval)
    for (const q of s.projectiles) {
      expect(q.parryable).toBe(true)
      const speed = pattern.kind === 'king_pudding' ? 158 : 168 + Math.sin(q.angle * 5) * 48
      expect(Math.hypot(q.vx, q.vy)).toBeCloseTo(speed)
    }
    s.projectiles.length = 0
    r.bossTimer = 0
    tick(r, 1 / 60)
    expect(b.attackState).toBe('windup')
    r.bossTimer = 0
    tick(r, 1 / 60)
    expect(s.player.maxHp - s.player.hp).toBe(Math.round(pattern.damage * 1.8))
    expect(s.enemies).toHaveLength(pattern.escorts)
  })

  it('breaks only once, doubles dizzy damage and restores guard after five seconds', () => {
    const r = setup()
    spawnBoss(r, 'king_pudding')
    const b = r.s.boss!
    hit(r, b, 10)
    expect(b.maxHp - b.hp).toBe(10)
    b.guard = 30
    hit(r, b, 35, true)
    breakGuard(r, b)
    expect(b).toMatchObject({ guard: 0, brokenSec: 5, attackState: 'dizzy', expression: 'dizzy' })
    expect(r.s.bossBreakCount).toBe(1)
    expect(r.save.achievementProgress.boss_breaker).toBe(1)
    expect(r.s.pickups.length).toBeGreaterThan(0)
    const hp = b.hp
    hit(r, b, 10)
    expect(hp - b.hp).toBe(20)
    for (let i = 0; i < 300; i++) tick(r, 1 / 60)
    expect(b.guard).toBe(b.maxGuard)
    expect(b.attackState).toBe('idle')
    expect(r.events.filter(e => e.type === 'boss_break')).toHaveLength(1)
  })

  it('telegraphs the jump slam, summons two bears and drops two independently rolled chests', () => {
    const r = setup()
    spawnBoss(r, 'king_pudding')
    for (let i = 0; i < 100; i++) tick(r, 1 / 60)
    expect(r.s.telegraphs[0]).toMatchObject({ kind: 'slam', shape: 'circle' })
    for (let i = 0; i < 64; i++) tick(r, 1 / 60)
    expect(r.s.projectiles.some(q => q.visual === 'custard_drop')).toBe(true)
    expect(r.s.enemies.map(e => e.kind)).toEqual(['gummy_bear', 'gummy_bear'])
    r.s.boss!.hp = 0
    tick(r, 1 / 60)
    expect(r.s.activeChest).toMatchObject({ won: false, slotCount: 0, oddsDenominator: 99 })
    expect(r.s.pickups.filter(i => i.bossChest)).toHaveLength(1)
    confirm(r)
    tick(r, 1 / 60)
    expect(r.events.filter(e => e.type === 'chest_open')).toHaveLength(2)
    expect(r.s.pickups.filter(i => i.bossChest)).toHaveLength(0)
    expect(r.s.runCoins).toBe(45)
    expect(r.s.pickups.some(i => i.kind === 'xp_big')).toBe(true)
    expect(r.events.some(e => e.type === 'boss_ko')).toBe(true)
  })

  it('telegraphs cross beams and summons in phase two, then banks the queen reward once', () => {
    const r = setup()
    spawnBoss(r, 'macaron_queen')
    const b = r.s.boss!
    expect(b.phaseIndex).toBe(1)
    b.hp = b.maxHp / 2
    for (let i = 0; i < 96; i++) tick(r, 1 / 60)
    expect(b.phaseIndex).toBe(2)
    expect(r.s.telegraphs).toHaveLength(2)
    expect(r.s.telegraphs.every(z => z.shape === 'beam' && z.progress > 0)).toBe(true)
    expect(r.s.projectiles.filter(q => q.parryable).length).toBeGreaterThan(10)
    for (let i = 0; i < 48; i++) tick(r, 1 / 60)
    expect(r.s.enemies).toHaveLength(5)
    b.hp = 0
    tick(r, 1 / 60)
    expect(r.s.phase).toBe('victory')
    expect(r.s.pickups.filter(i => i.bossChest && i.kind === 'chest')).toHaveLength(2)
    expect(r.s.runSummary).toMatchObject({ runCoins: 90, totalCoins: 140, victory: true })
  })
})

describe('chest drops', () => {
  it('guarantees one chest each from elites and pinatas', () => {
    const r = setup()
    spawnEnemy(r, 'marshmallow', 0, true)!.hp = 0
    spawnEnemy(r, 'pinata_cake', Math.PI)!.hp = 0
    tick(r, 1 / 60)
    expect(r.s.pickups.filter(item => item.kind === 'chest')).toHaveLength(2)
  })

  it.each([0, 5])('applies luck level %i to regular chest drops', luck => {
    const r = setup()
    r.save.atelierLevels.kirakira_luck = luck
    spawnEnemy(r, 'marshmallow', 0)!.hp = 0
    const chance = vi.spyOn(r.rng, 'chance').mockImplementation(p => p > 0.03)
    tick(r, 1 / 60)
    expect(chance).toHaveBeenCalledWith(0.018 + luck * 0.004)
    expect(r.s.pickups.some(item => item.kind === 'chest')).toBe(luck === 5)
  })
})

describe('combo and fever', () => {
  it('fires each milestone once and decays after the combo window', () => {
    const r = setup()
    for (let i = 0; i < 100; i++) spawnEnemy(r, 'marshmallow', i)!.hp = 0
    tick(r, 1 / 60)
    expect(r.s.combo).toBe(100)
    expect(r.s.comboTimer).toBe(COMBO_WINDOW_SEC)
    expect(r.save.achievementProgress.combo_100).toBe(100)
    const milestones = r.events.filter(e => e.type === 'combo_milestone')
    expect(milestones.map(e => e.combo)).toEqual(COMBO_MILESTONES.filter(m => m.combo <= 100).map(m => m.combo))
    r.s.pickups.length = 0
    for (let i = 0; i < 193; i++) tick(r, 1 / 60)
    expect(r.s.combo).toBe(0)
    expect(r.s.maxCombo).toBe(100)
  })

  it('magnetizes distant coins and XP, boosts damage, and clears fever after upgraded duration', () => {
    const r = new Run(sanitizeSave({ atelierLevels: { parfait_fever: 2 } }), new RNG(4), () => {})
    r.phase('playing')
    r.nextWave = Infinity
    r.crit = 0
    const s = r.s
    for (const kind of ['xp_small', 'coin', 'chest'] as const) {
      s.pickups.push({ kind, id: r.nextId++, x: 20, y: 20, value: 1, magnetized: false, bobPhase: 0 })
    }
    addFever(r, 84)
    expect(s.fever).toMatchObject({ active: true, remainingSec: 12 })
    expect(s.pickups.map(i => i.magnetized)).toEqual([true, true, false])
    const e = spawnEnemy(r, 'gummy_bear', 0)!
    hit(r, e, 20)
    expect(e.maxHp - e.hp).toBe(29)
    s.enemies.length = 0
    for (let i = 0; i < 720; i++) tick(r, 1 / 60)
    expect(s.runCoins).toBe(1)
    expect(s.player.xp).toBe(1)
    expect(s.fever.active).toBe(false)
    expect(r.save.achievementProgress.fever_dancer).toBe(1)
    expect(r.events.map(e => e.type)).toContain('fever_end')
  })

  it('compacts crowded drops without losing value', () => {
    const r = setup()
    for (let i = 0; i < 180; i++) {
      r.s.pickups.push({ id: r.nextId++, x: 20, y: 20, kind: 'coin', value: 2, magnetized: false, bobPhase: 0 })
    }
    tick(r, 1 / 60)
    expect(r.s.pickups).toHaveLength(140)
    expect(r.s.pickups.reduce((sum, item) => sum + item.value, 0)).toBe(360)
  })
})
