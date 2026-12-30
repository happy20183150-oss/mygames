import { describe, expect, it } from 'vitest'
import { createGameEngine } from '../../src/engine'
import { MAX_ENEMIES, direct, spawnEnemy } from '../../src/engine/director'
import { RNG } from '../../src/engine/rng'
import { Run } from '../../src/engine/state'
import { sanitizeSave } from '../../src/engine/storage'
import type { DebugTriggerAction, GamePhase } from '../../src/shared/types'

function assertFinite(node: unknown) {
  if (typeof node === 'number' && !Number.isFinite(node)) throw new Error('Non-finite snapshot value')
  if (node && typeof node === 'object') {
    for (const v of Object.values(node)) assertFinite(v)
  }
}

function simulate() {
  const game = createGameEngine({ seed: 12, disableStorage: true })
  game.startRun()
  const s = game.getSnapshot()
  const stages: number[] = [], bosses: string[] = [], defeated: string[] = []
  let maxEnemies = 0, maxPickups = 0, victory = false, frames = 0
  // Allow extra frames for parry hit stops while playing 220 seconds at 60 Hz.
  for (; frames < 230 * 60 && s.elapsedSec < 220 && s.phase !== 'gameover'; frames++) {
    if (s.phase === 'victory') {
      victory = !!s.runSummary?.victory
      game.continueEndless()
    }
    if (s.activeDraft) {
      // Take evolutions first, then prioritize crowd control and regeneration.
      const cards = s.activeDraft.cards
      const priorities = ['whip_orbit', 'caramel_crown', 'strawberry_wand', 'heart_ribbon', 'sugar_bell', 'pudding_bomb']
      const choice = priorities.map(id => cards.findIndex(c => c.id === id)).find(index => index >= 0)
      game.pickDraftCard(cards[0].kind === 'evolution' ? 0 : choice ?? 0)
    }
    if (s.activeChest) game.confirmChest()
    game.setMoveInput(Math.sin(s.elapsedSec * 0.9), Math.cos(s.elapsedSec * 0.9))
    if (s.player.parryHintNearby || s.player.hp < 50) game.triggerDash()
    game.step(1 / 60)
    for (const event of game.consumeEvents()) {
      if (event.type === 'stage_act_change') stages.push(event.actId)
      if (event.type === 'boss_spawn') bosses.push(event.bossKind)
      if (event.type === 'boss_ko') defeated.push(event.bossKind)
    }
    maxEnemies = Math.max(maxEnemies, s.enemies.length)
    maxPickups = Math.max(maxPickups, s.pickups.length)
    assertFinite(s)
  }
  expect(s.elapsedSec).toBeGreaterThanOrEqual(220)
  expect(stages).toEqual([1, 2])
  expect(bosses).toEqual(['king_pudding', 'macaron_queen'])
  expect(defeated).toEqual(bosses)
  expect(s.save.discoveredBosses).toEqual(bosses)
  expect(s.save.achievementProgress.king_pudding_clear).toBe(1)
  expect(s.save.achievementProgress.macaron_queen_clear).toBe(1)
  expect(s.save.discoveredEnemies).toHaveLength(7)
  expect(s.parryCount).toBeGreaterThan(0)
  expect(victory && s.endlessMode).toBe(true)
  expect(maxEnemies).toBeLessThanOrEqual(MAX_ENEMIES)
  expect(maxPickups).toBeLessThanOrEqual(140)
  return { score: s.score, ko: s.koCount, hp: s.player.hp, maxEnemies, maxPickups, save: s.save }
}

describe('director and engine boundaries', () => {
  it('replays both boss fights and 220 seconds of finite gameplay deterministically', () => {
    expect(simulate()).toEqual(simulate())
  }, 15000)

  it('blends into each act and schedules treasure and encore waves', () => {
    const r = new Run(sanitizeSave(null), new RNG(4), () => {})
    const s = r.s
    for (const [t, act, blend, treasure] of [[35, 0, 0, 1], [58, 0, 0.5, 1], [60, 1, 0, 1],
      [112, 1, 0, 2], [133, 1, 0.5, 2], [135, 2, 0, 2], [168, 2, 0, 3], [223, 2, 0, 4]]) {
      s.elapsedSec = t
      s.endlessMode = t > 210
      direct(r)
      expect(s.actId).toBe(act)
      expect(s.actBlend).toBeCloseTo(blend)
      expect(s.enemies.filter(e => e.kind === 'pinata_cake')).toHaveLength(treasure)
    }
    s.boss = null
    s.elapsedSec = 245
    direct(r)
    expect(s.boss).toMatchObject({ kind: 'king_pudding' })
  })

  it('spawns off camera even against a wall, respects the cap, and links trains', () => {
    const r = new Run(sanitizeSave(null), new RNG(3), () => {})
    const s = r.s
    s.camera.x = s.viewportWidth / 2
    s.camera.y = s.viewportHeight / 2
    s.elapsedSec = 61
    r.wave = 2
    direct(r)
    const train = s.enemies.filter(e => e.kind === 'candy_train')
    expect(train.map(e => e.trainIndex)).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(r.links.get(train[2])).toBe(train[1])
    expect(spawnEnemy(r, 'biscuit_knight', 0)?.shieldHp).toBeGreaterThan(0)
    for (let i = 0; i < 200; i++) spawnEnemy(r, 'marshmallow', i)
    expect(s.enemies).toHaveLength(MAX_ENEMIES)
    for (const e of s.enemies) {
      expect(e.x >= s.viewportWidth || e.y >= s.viewportHeight).toBe(true)
      expect(e.x >= e.radius && e.x <= s.worldWidth - e.radius).toBe(true)
      expect(e.y >= e.radius && e.y <= s.worldHeight - e.radius).toBe(true)
    }
  })

  it('clamps time, clears input on phase changes and drains events', () => {
    const game = createGameEngine({ disableStorage: true })
    game.startRun()
    const s = game.getSnapshot()
    game.setViewport(Infinity, NaN)
    game.setMoveInput(NaN, Infinity)
    game.step(NaN)
    game.step(-1)
    expect(s.elapsedSec).toBe(0)
    game.setMoveInput(4, 3, { active: true, originX: 1, originY: 2, currentX: 3, currentY: 4 })
    game.step(100)
    expect(s.elapsedSec).toBeCloseTo(0.05)
    expect(s.stick.dx).toBe(0.8)
    game.togglePause()
    game.step(0.05)
    expect(s.elapsedSec).toBeCloseTo(0.05)
    expect(s.stick.active).toBe(false)
    expect(s.stick.dx).toBe(0)
    game.togglePause()
    game.triggerDash()
    game.triggerDash()
    expect(game.consumeEvents().filter(e => e.type === 'dash')).toHaveLength(1)
    expect(game.consumeEvents()).toEqual([])
    assertFinite(s)
    game.startRun()
    expect(game.getSnapshot().enemies).toHaveLength(0)
    expect(game.getSnapshot().player.dashCooldown).toBe(0)
  })

  const actions: [DebugTriggerAction, GamePhase][] = [
    ['levelup', 'levelup'], ['fever', 'playing'], ['chest_miss', 'chest'], ['chest3', 'chest'], ['chest5', 'chest'],
    ['midboss', 'playing'], ['finalboss', 'playing'], ['boss_break', 'playing'],
    ['victory', 'victory'], ['gameover', 'gameover'],
  ]
  it.each(actions)('handles debug action %s', (action, phase) => {
    const game = createGameEngine({ seed: 1, disableStorage: true })
    game.debugTrigger!(action)
    const s = game.getSnapshot()
    expect(s.phase).toBe(phase)
    if (action === 'boss_break') expect(s.boss).toMatchObject({ kind: 'king_pudding', guard: 0, brokenSec: 5 })
    if (action === 'midboss') expect(s.boss).toMatchObject({ kind: 'king_pudding' })
    if (action === 'finalboss') expect(s.boss?.kind).toBe('macaron_queen')
    if (action === 'fever') expect(s.fever.active).toBe(true)
    if (action === 'levelup') expect(s.activeDraft?.cards).toHaveLength(3)
    if (phase === 'chest') {
      const slotCount = action === 'chest_miss' ? 0 : action === 'chest3' ? 3 : 5
      expect(s.activeChest?.rewards).toHaveLength(slotCount)
      expect(game.consumeEvents()).toContainEqual({ type: 'chest_open', won: !!slotCount, slotCount, isJackpot: !!slotCount })
    }
    if (phase === 'victory' || phase === 'gameover') expect(s.runSummary?.victory).toBe(phase === 'victory')
    assertFinite(s)
  })
})
