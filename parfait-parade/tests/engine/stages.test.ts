import { describe, expect, it } from 'vitest'
import { tick } from '../../src/engine/combat'
import { direct, spawnBoss, spawnEnemy } from '../../src/engine/director'
import { RNG } from '../../src/engine/rng'
import { Run } from '../../src/engine/state'
import { sanitizeSave } from '../../src/engine/storage'
import { shoot } from '../../src/engine/weapons'
import { BOSSES, ENEMY_BY_ID, SKY_ACTS, STAGES } from '../../src/shared/catalog'
import type { EnemyKind, StageId } from '../../src/shared/types'

function setup(selectedStage: StageId) {
  const r = new Run(sanitizeSave({ selectedStage }), new RNG(12), () => {})
  r.phase('playing')
  r.s.player.equippedWeapons = []
  r.nextWave = r.nextTreasure = Infinity
  r.nextBoss = Infinity
  return r
}

describe.each(STAGES)('$id combat and progression', stage => {
  it('applies stage HP, movement, contact damage, and hit immunity', () => {
    const r = setup(stage.id), p = r.s.player
    const e = spawnEnemy(r, 'marshmallow', 0)!
    expect(e.maxHp).toBe(Math.round(42 * stage.enemyHpMult))
    Object.assign(e, { x: p.x + 20, y: p.y })
    tick(r, 1 / 60)
    expect(-e.vx).toBeCloseTo(84 * stage.enemySpeedMult)
    expect(p.maxHp - p.hp).toBe(Math.round(14 * stage.enemyDmgMult))
    expect(p.invulnSec).toBeCloseTo(0.68)
    e.slowSec = 1
    tick(r, 1 / 60)
    expect(-e.vx).toBeCloseTo(84 * stage.enemySpeedMult * 0.42)
    expect(p.maxHp - p.hp).toBe(Math.round(14 * stage.enemyDmgMult))
  })

  it('scales elite knights, shields and bosses in the third act and endless mode', () => {
    const r = setup(stage.id), s = r.s
    s.elapsedSec = s.runDurationSec + 60 - 1 / 60
    s.endlessMode = true
    direct(r)
    const e = spawnEnemy(r, 'biscuit_knight', 0, true)!
    const hp = Math.round(210 * stage.enemyHpMult * (1 + 0.9 + (1 - 1 / 3600) * 0.65) * 3)
    expect(e).toMatchObject({ hp, maxHp: hp, shieldHp: Math.round(hp * 0.5) })
    Object.assign(e, { x: s.player.x + 25, y: s.player.y })
    tick(r, 1 / 60)
    expect(-e.vx).toBeCloseTo(72 * stage.enemySpeedMult * 1.34 * 1.12)
    expect(s.player.maxHp - s.player.hp).toBe(Math.round(26 * stage.enemyDmgMult * 1.32 * 1.45))
    for (const def of BOSSES) {
      spawnBoss(r, def.kind)
      expect(s.boss!.maxHp).toBe(Math.round(def.baseHp * stage.bossHpMult * 1.7))
    }
  })

  it('reports stage-specific act names, spawn intervals and parryable fan patterns', () => {
    const r = setup(stage.id), s = r.s
    for (const act of SKY_ACTS) {
      s.elapsedSec = act.startSec
      r.nextWave = 0
      direct(r)
      expect(s.actId).toBe(act.id)
      if (act.id > 0) expect(r.events).toContainEqual({
        type: 'stage_act_change', actId: act.id, title: stage.actTitles[act.id],
      })
      expect(r.nextWave - s.elapsedSec).toBeCloseTo([2.15, 1.25, 0.92][act.id] / stage.spawnRateMult)
      s.enemies.length = s.projectiles.length = 0
      const e = spawnEnemy(r, 'teacup_sprite', 0)!
      r.shots.set(e, s.elapsedSec)
      tick(r, 1 / 60)
      const shots = s.projectiles
      const count = [[1, 2, 3], [2, 2, 3], [3, 3, 3], [3, 3, 3]][stage.difficulty - 1][act.id]
      expect(shots).toHaveLength(count)
      expect(new Set(shots.map(q => q.angle)).size).toBe(count)
      for (const q of shots) {
        expect(q).toMatchObject({ owner: 'enemy', visual: 'pink_candy', parryable: true })
        expect(Math.hypot(q.vx, q.vy)).toBeCloseTo(160 + act.id * 18)
      }
      const interval = (r.shots.get(e)! - s.elapsedSec) * Math.sqrt(stage.spawnRateMult)
      expect(interval).toBeGreaterThanOrEqual(1.65)
      expect(interval).toBeLessThanOrEqual(2.35)
    }
  })

  it('applies score and coin multipliers once and reports the actual earnings', () => {
    const r = setup(stage.id), s = r.s
    spawnEnemy(r, 'gummy_bear', 0)!.hp = 0
    s.pickups.push({ kind: 'coin', value: 7, x: s.player.x, y: s.player.y, id: r.nextId++, magnetized: false, bobPhase: 0 })
    tick(r, 1 / 60)
    const score = Math.round(ENEMY_BY_ID.gummy_bear.score * 1.01 * stage.scoreMult)
    const coins = Math.round(7 * stage.coinMult)
    expect(s.score).toBe(score)
    expect(s.runCoins).toBe(coins)
    expect(r.events).toContainEqual(expect.objectContaining({ type: 'ko', scoreGained: score }))
    expect(r.events).toContainEqual(expect.objectContaining({ type: 'pickup', kind: 'coin', value: coins }))
    spawnBoss(r, 'king_pudding')
    expect(s.boss!.maxHp).toBe(Math.round(2600 * stage.bossHpMult))
    s.boss!.hp = 0
    tick(r, 1 / 60)
    const reward = Math.round(45 * stage.coinMult)
    expect(s.runCoins).toBe(coins + reward)
    expect(s.score).toBe(score + Math.round(2500 * 1.02 * stage.scoreMult))
    expect(r.events).toContainEqual(expect.objectContaining({ type: 'boss_ko', coins: reward }))
  })

  it('scales both types of hostile bullets and boss contact', () => {
    const r = setup(stage.id), p = r.s.player
    for (const visual of ['pink_candy', 'custard_drop'] as const) {
      const before = p.hp
      shoot(r, p, visual, 0, 0, 10, 1, 1)
      tick(r, 1 / 60)
      expect(before - p.hp).toBe(Math.round((visual === 'pink_candy' ? 14 : 16) * stage.enemyDmgMult))
      p.invulnSec = 0
    }
    const before = p.hp
    spawnBoss(r, 'king_pudding')
    Object.assign(r.s.boss!, { x: p.x, y: p.y })
    tick(r, 1 / 60)
    expect(before - p.hp).toBe(Math.round(24 * stage.enemyDmgMult))
  })
})

it('distinguishes the opening rosters and increases elite frequency with difficulty', () => {
  function opening(id: StageId) {
    const r = setup(id)
    const waves: EnemyKind[] = []
    let elites = 0
    for (r.s.elapsedSec = 17; r.s.elapsedSec < 59; r.s.elapsedSec += 0.5) {
      r.s.enemies.length = 0
      r.nextWave = 0
      direct(r)
      waves.push(r.s.enemies[0].kind)
      if (r.s.enemies[0].isElite) elites++
    }
    return { waves, elites }
  }
  const [parfait, matcha, choco, galaxy] = STAGES.map(stage => opening(stage.id))
  expect(new Set(parfait.waves)).toEqual(new Set(['marshmallow', 'teacup_sprite', 'donut', 'gummy_bear']))
  expect(matcha.waves.filter(k => k === 'teacup_sprite' || k === 'biscuit_knight').length).toBeGreaterThan(42)
  expect(choco.waves.filter(k => ['candy_train', 'donut', 'gummy_bear'].includes(k)).length).toBeGreaterThan(42)
  expect(new Set(galaxy.waves.slice(0, 6)).size).toBe(6)
  expect(galaxy.elites).toBeGreaterThan(choco.elites)
  expect(choco.elites).toBeGreaterThan(matcha.elites)
  expect(matcha.elites).toBeGreaterThan(parfait.elites)
})
