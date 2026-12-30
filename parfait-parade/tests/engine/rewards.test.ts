import { describe, expect, it, vi } from 'vitest'
import { createGameEngine } from '../../src/engine'
import { hit } from '../../src/engine/combat'
import { spawnEnemy } from '../../src/engine/director'
import { confirm, draft, openChest, pick } from '../../src/engine/rewards'
import { RNG } from '../../src/engine/rng'
import { Run } from '../../src/engine/state'
import { sanitizeSave } from '../../src/engine/storage'
import { shoot, syncBuddies, weapons } from '../../src/engine/weapons'
import { CHARMS, SLOT_SYMBOLS, STAGES, WEAPONS } from '../../src/shared/catalog'

function setup(seed = 4) {
  const r = new Run(sanitizeSave(null), new RNG(seed), () => {})
  r.phase('playing')
  return r
}

describe('weapon upgrades and synergies', () => {
  it.each(WEAPONS)('evolves $id via draft, syncs its buddy and attacks at all levels', def => {
    const r = setup(), s = r.s, p = s.player
    p.equippedWeapons = [{ id: def.id, level: 3, evolved: false }]
    p.equippedCharms = [{ id: def.pairedCharm, level: 1 }]
    draft(r)
    expect(s.activeDraft!.cards[0]).toMatchObject({
      kind: 'evolution', evolutionId: def.evolutionId, weaponId: def.id, rarity: 'ssr', isNew: true,
    })
    pick(r, 0)
    expect(s.phase).toBe('playing')
    expect(p.equippedWeapons[0]).toMatchObject({ evolved: true, evolutionId: def.evolutionId })
    expect(s.save.discoveredEvolutions).toEqual([def.evolutionId])
    expect(s.save.achievementProgress).toMatchObject({ first_evolution: 1, evo_collector: 1 })
    expect(s.buddies[0]).toMatchObject({ weaponId: def.id, evolved: true })
    expect(r.events).toContainEqual(expect.objectContaining({ type: 'evolution', evolutionId: def.evolutionId }))

    for (const evolved of [false, true]) {
      for (let level = evolved ? 3 : 1; level <= 5; level++) {
        const run = setup(), player = run.s.player
        player.equippedWeapons = [{ id: def.id, level, evolved }]
        for (let i = 0; i < 4; i++) {
          const enemy = spawnEnemy(run, 'gummy_bear', 0)!
          Object.assign(enemy, { x: player.x + 82 + i * 8, y: player.y, hp: 10000 })
          run.targets.push(enemy)
        }
        const visuals = new Set<string>()
        const zones = new Set<string>()
        for (let i = 0; i < 72; i++) {
          run.s.elapsedSec += 1 / 60
          weapons(run, 1 / 60, hit)
          for (const q of run.s.projectiles) visuals.add(q.visual)
          for (const z of run.s.zones) zones.add(z.kind)
          if (def.id === 'ramune_beam' && i === 0) {
            expect(run.s.lightningArcs.length).toBeGreaterThanOrEqual(2)
            expect(run.s.lightningArcs[0]).toMatchObject({ evolved })
            expect(run.s.lightningArcs[0].points.length).toBeGreaterThan(3)
          }
        }
        expect(run.targets[0].hp).toBeLessThan(10000)
        if (def.id === 'strawberry_wand') {
          expect(visuals.has('strawberry')).toBe(true)
          expect(zones.has('meteor_impact')).toBe(evolved)
        } else if (def.id === 'pudding_bomb') {
          expect(zones.has('caramel_puddle')).toBe(true)
          expect(zones.has('heal_nova')).toBe(evolved)
        } else if (def.id === 'macaron_boomerang') {
          expect(visuals.has(evolved ? 'rainbow_macaron' : 'macaron')).toBe(true)
          expect(run.events.filter(e => e.type === 'hit').length).toBeGreaterThan(4)
        } else if (def.id === 'whip_orbit') {
          expect(visuals.has(evolved ? 'angel_wing' : 'cream_orb')).toBe(true)
        } else if (def.id === 'cotton_vortex') {
          expect(zones.has(evolved ? 'dream_blackhole' : 'cotton_vortex')).toBe(true)
          expect(run.targets[3].x).toBeLessThan(player.x + 106)
        }
      }
    }
  })

  it('blocks bullets on evolved wings and trails one buddy per weapon', () => {
    const r = setup(), p = r.s.player
    p.equippedWeapons = WEAPONS.slice(0, 4).map(w => ({ id: w.id, level: 3, evolved: true }))
    const q = shoot(r, { x: p.x + 94, y: p.y }, 'pink_candy', 0, 80, 10, 1, 10)
    weapons(r, 1 / 60, hit)
    expect(q.life).toBe(0)
    p.facingAngle = 0
    for (let i = 0; i < 90; i++) {
      p.x += 2
      syncBuddies(r, 1 / 60)
    }
    expect(r.s.buddies.map(b => b.weaponId)).toEqual(p.equippedWeapons.map(w => w.id))
    expect(r.s.buddies.every((b, i, all) => b.x < (i ? all[i - 1].x : p.x))).toBe(true)
  })

  it('allows one reroll, resets it per run and refuses invalid choices', () => {
    const game = createGameEngine({ seed: 10, disableStorage: true })
    for (let i = 0; i < 2; i++) {
      game.startRun()
      game.debugTrigger!('levelup')
      const s = game.getSnapshot()
      expect(s.activeDraft?.cards).toHaveLength(3)
      expect(s.activeDraft?.cards.some(c => c.kind === 'evolution')).toBe(false)
      expect(game.rerollDraft()).toBe(true)
      expect(game.rerollDraft()).toBe(false)
      game.pickDraftCard(50)
      expect(s.phase).toBe('levelup')
      game.pickDraftCard(1)
      expect(s.phase).toBe('playing')
      expect(s.buddies).toHaveLength(s.player.equippedWeapons.length)
    }
  })

  it('fills late drafts with distinct treats when only one upgrade remains', () => {
    const r = setup(), p = r.s.player
    p.equippedWeapons = WEAPONS.slice(0, 4).map(w => ({ id: w.id, level: 5, evolved: true }))
    p.equippedCharms = CHARMS.slice(0, 4).map(c => ({ id: c.id, level: 5 }))
    p.equippedWeapons[0].level = 4
    draft(r)
    expect(r.s.activeDraft!.cards.map(c => c.kind)).toEqual(['weapon', 'treat', 'treat'])
    pick(r, 1)
    expect(r.s.runCoins).toBe(30)
    expect(p.equippedWeapons[0].level).toBe(4)
  })

  it('offers only the treat once gear is maxed', () => {
    const r = setup(), p = r.s.player
    p.equippedWeapons = WEAPONS.slice(0, 4).map(w => ({ id: w.id, level: 5, evolved: true }))
    p.equippedCharms = CHARMS.slice(0, 4).map(c => ({ id: c.id, level: 5 }))
    draft(r)
    expect(r.s.activeDraft!.cards.map(c => c.kind)).toEqual(['treat'])
    pick(r, 0)
    expect(r.s.runCoins).toBe(20)
  })
})

describe('chest roulette', () => {
  it('rolls 9,900 seeded chests with identical wins at zero and maximum luck', () => {
    function simulate(luck: number) {
      const r = setup(99)
      r.save.atelierLevels.kirakira_luck = luck
      const wins: number[] = []
      const payouts = new Set<number>()
      let reaches = 0
      for (let roll = 0; roll < 9900; roll++) {
        openChest(r)
        const chest = r.s.activeChest!
        if (chest.won) {
          wins.push(roll)
          payouts.add(chest.slotCount)
        } else if (chest.isReach) reaches++
        confirm(r)
      }
      expect(payouts).toEqual(new Set([3, 5]))
      expect(reaches).toBeGreaterThan(3100)
      expect(reaches).toBeLessThan(3800)
      return wins
    }
    const wins = simulate(0)
    expect(wins.length).toBeGreaterThanOrEqual(50)
    expect(wins.length).toBeLessThanOrEqual(160)
    expect(simulate(5)).toEqual(wins)
  })

  it.each([false, true])('wins only on the first of 99 outcomes with maximum luck (boss=%s)', boss => {
    const r = setup()
    r.save.atelierLevels.kirakira_luck = 5
    const draw = vi.spyOn(r.rng, 'int')
    for (let outcome = 1; outcome <= 99; outcome++) {
      draw.mockClear().mockReturnValueOnce(outcome)
      openChest(r, boss)
      expect(draw).toHaveBeenNthCalledWith(1, 1, 99)
      const chest = r.s.activeChest!
      expect(chest.won).toBe(outcome === 1)
      if (boss && chest.won) expect(chest).toMatchObject({ slotCount: 5, bonusCoins: 350 })
      if (!chest.won) expect(chest).toMatchObject({ rewards: [], bonusCoins: 0, slotCount: 0 })
      confirm(r)
    }
  })

  it('grants nothing on either kind of miss and never shows a matching triple', () => {
    const game = createGameEngine({ seed: 2, disableStorage: true })
    game.startRun('milfy', 'galaxy_patisserie')
    const s = game.getSnapshot(), p = s.player
    p.hp = 25
    p.equippedCharms.push({ id: 'heart_ribbon', level: 1 })
    const before = structuredClone({ player: p, save: s.save, coins: s.runCoins })
    const reaches = new Set<boolean>()
    for (let i = 0; i < 40; i++) {
      game.debugTrigger!('chest_miss')
      const chest = s.activeChest!
      expect(chest).toMatchObject({
        won: false, isJackpot: false, oddsDenominator: 99, slotCount: 0, rewards: [], bonusCoins: 0,
      })
      const [a, b, c] = chest.reels
      reaches.add(chest.isReach)
      expect(a === b).toBe(chest.isReach)
      if (chest.isReach) expect(c).not.toBe(a)
      expect(new Set(chest.reels).size).toBeGreaterThan(1)
      game.confirmChest()
      expect(s.phase).toBe('playing')
      expect(s.activeChest).toBeNull()
      expect({ player: p, save: s.save, coins: s.runCoins }).toEqual(before)
    }
    expect(reaches).toEqual(new Set([false, true]))
  })

  it.each(STAGES)('shows and grants each jackpot exactly once on $id', stage => {
    for (const slotCount of [3, 5] as const) {
      const game = createGameEngine({ seed: 7, disableStorage: true })
      game.startRun('milfy', stage.id)
      const s = game.getSnapshot(), before = structuredClone(s.player)
      game.debugTrigger!(slotCount === 3 ? 'chest3' : 'chest5')
      const chest = s.activeChest!
      expect(chest).toMatchObject({
        won: true, isJackpot: true, isReach: true, oddsDenominator: 99, slotCount,
        bonusCoins: Math.round((slotCount === 3 ? 150 : 280) * stage.coinMult),
      })
      expect(new Set(chest.reels).size).toBe(1)
      expect(SLOT_SYMBOLS.map(sym => sym.id)).toContain(chest.reels[0])
      expect(chest.rewards).toHaveLength(slotCount)
      expect(s.save.achievementProgress.jackpot_lucky).toBe(1)
      expect(s.runCoins).toBe(0)
      expect(s.player).toEqual(before)
      const coins = chest.rewards.reduce((n, item) => n + (item.kind === 'coins' ? item.amount! : 0), chest.bonusCoins)
      game.confirmChest()
      expect(s.runCoins).toBe(coins)
      expect(s.player).not.toEqual(before)
      expect(s.phase).toBe('playing')
      expect(s.activeChest).toBeNull()
      const once = structuredClone(s)
      game.confirmChest()
      expect(s).toEqual(once)
    }
  })

  it('reserves a valid evolution and never grants it before confirmation', () => {
    const r = setup(), p = r.s.player
    p.equippedWeapons[0].level = 3
    p.equippedCharms.push({ id: 'heart_ribbon', level: 1 })
    openChest(r, true, 5)
    expect(r.s.activeChest?.rewards[0].evolutionId).toBe('evo_strawberry_meteor')
    expect(p.equippedWeapons[0].evolved).toBe(false)
    confirm(r)
    expect(p.equippedWeapons[0].evolved).toBe(true)
    expect(r.events.filter(e => e.type === 'evolution')).toHaveLength(1)
  })

  it('banks only post-victory coins when endless ends', () => {
    const game = createGameEngine({ seed: 1, disableStorage: true })
    game.startRun()
    const s = game.getSnapshot()
    game.debugTrigger!('chest3')
    game.confirmChest()
    game.debugTrigger!('victory')
    expect(s.save.coins).toBe(50 + s.runCoins)
    game.continueEndless()
    expect(s.runSummary).toBeNull()
    game.debugTrigger!('chest5')
    game.confirmChest()
    game.debugTrigger!('gameover')
    expect(s.save.coins).toBe(50 + s.runCoins)
    expect(s.runSummary).toMatchObject({ endlessMode: true, victory: false })
  })
})
