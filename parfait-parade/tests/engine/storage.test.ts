import { afterEach, describe, expect, it, vi } from 'vitest'
import { createGameEngine } from '../../src/engine'
import { RNG } from '../../src/engine/rng'
import { Run } from '../../src/engine/state'
import { createStorage, sanitizeSave } from '../../src/engine/storage'
import { CHARACTERS, STAGES, STORAGE_KEY } from '../../src/shared/catalog'
import type { StageId } from '../../src/shared/types'

function memoryStorage(initial: string | null) {
  let value = initial
  const storage = {
    getItem: vi.fn((key: string) => key === STORAGE_KEY ? value : null),
    setItem: vi.fn((key: string, next: string) => { if (key === STORAGE_KEY) value = next }),
  }
  vi.stubGlobal('localStorage', storage)
  return storage
}

afterEach(() => vi.unstubAllGlobals())

describe('save data', () => {
  it('grants the welcome bonus and guards against invalid or locked choices', () => {
    const game = createGameEngine({ disableStorage: true })
    const s = game.getSnapshot()
    expect(s.save).toMatchObject({ coins: 50, unlockedCharacters: ['milfy'], selectedCharacter: 'milfy' })
    expect(game.unlockCharacter('luna')).toBe(false)
    expect(game.selectCharacter('luna')).toBe(false)
    expect(game.claimAchievement('first_parade')).toBe(false)
    expect(game.buyAtelierUpgrade('sweet_power')).toBe(true)
    expect(game.buyAtelierUpgrade('sweet_power')).toBe(false)
    game.startRun('sugar')
    expect(game.getSnapshot().player.characterId).toBe('milfy')
    expect(game.claimAchievement('first_parade')).toBe(true)
    expect(game.claimAchievement('first_parade')).toBe(false)
    expect(game.getSnapshot().save.coins).toBe(50)
    expect(createGameEngine({ disableStorage: true }).getSnapshot().save.totalRuns).toBe(0)
  })

  it('persists every character, achievement, mute setting and purchased starting bonuses on reload', () => {
    const storage = memoryStorage('{"coins":2500}')
    const game = createGameEngine({ seed: 1 })
    const initial = game.getSnapshot().uiRevision
    for (const character of CHARACTERS.slice(1)) {
      expect(game.unlockCharacter(character.id)).toBe(true)
      expect(game.unlockCharacter(character.id)).toBe(false)
      expect(game.selectCharacter(character.id)).toBe(true)
      game.startRun()
      const p = game.getSnapshot().player
      expect(p.equippedWeapons[0].id).toBe(character.starterWeapon)
      expect(p.maxHp).toBe(character.baseHp)
      game.returnToTitle()
    }
    expect(game.selectCharacter('milfy')).toBe(true)
    for (const id of ['fluffy_heart', 'sweet_power', 'ribbon_dash', 'parfait_fever', 'star_magnet', 'kirakira_luck'] as const) {
      expect(game.buyAtelierUpgrade(id)).toBe(true)
    }
    expect(game.claimAchievement('first_parade')).toBe(true)
    game.toggleMute()
    expect(game.getSnapshot().uiRevision).toBeGreaterThan(initial)
    expect(storage.setItem).toHaveBeenCalledWith(STORAGE_KEY, expect.any(String))
    const loaded = createGameEngine({ seed: 1 })
    expect(loaded.getSnapshot().save).toEqual(game.getSnapshot().save)
    expect(loaded.getSnapshot().save).toMatchObject({
      soundMuted: true, totalRuns: 3, coins: 2500 - 440 - 150 + 25, claimedAchievements: ['first_parade'],
    })
    loaded.startRun()
    const s = loaded.getSnapshot()
    expect(s.player.maxHp).toBe(126)
    expect(s.player.dashMaxCooldown).toBeCloseTo(1.45 * 0.94)
    expect(s.fever.durationSec).toBe(11)
    const run = new Run(sanitizeSave(s.save), new RNG(1), () => {})
    expect(run.atk).toBeCloseTo(1.08)
    expect(run.speed).toBeCloseTo(235 * 1.04)
    expect(run.magnet).toBeCloseTo(110 * 1.16)
    expect(run.crit).toBeCloseTo(0.15)
    expect(loaded.claimAchievement('first_parade')).toBe(false)
  })

  it('loads old saves, rejects unknown stages and keeps active runs on their original stage', () => {
    const storage = memoryStorage('{"totalRuns":8}')
    const game = createGameEngine()
    expect(game.getSnapshot()).toMatchObject({
      stageId: 'parfait_promenade', save: { totalRuns: 8, selectedStage: 'parfait_promenade', clearedStages: [] },
    })
    for (const id of ['missing', '__proto__', 'constructor']) expect(game.selectStage(id as StageId)).toBe(false)
    expect(storage.setItem).not.toHaveBeenCalled()
    expect(game.selectStage('matcha_garden')).toBe(true)
    expect(game.getSnapshot().stageId).toBe('matcha_garden')
    expect(createGameEngine().getSnapshot().stageId).toBe('matcha_garden')
    game.startRun()
    expect(game.selectStage('choco_volcano')).toBe(true)
    expect(game.getSnapshot().stageId).toBe('matcha_garden')
    game.debugTrigger!('gameover')
    expect(game.getSnapshot().runSummary?.stageId).toBe('matcha_garden')
    game.returnToTitle()
    expect(game.getSnapshot().stageId).toBe('choco_volcano')
    game.startRun(undefined, 'unknown' as StageId)
    expect(game.getSnapshot().stageId).toBe('choco_volcano')
    expect(createGameEngine().getSnapshot().save.clearedStages).toEqual([])
  })

  it('persists direct stage starts and records each victory only once across reloads', () => {
    memoryStorage('{"unlockedCharacters":["luna"]}')
    const cleared: StageId[] = []
    for (const stage of STAGES) {
      const game = createGameEngine()
      game.startRun('luna', stage.id)
      expect(game.getSnapshot()).toMatchObject({ stageId: stage.id, player: { characterId: 'luna' } })
      expect(createGameEngine().getSnapshot().stageId).toBe(stage.id)
      game.debugTrigger!('victory')
      expect(game.getSnapshot().runSummary).toMatchObject({ victory: true, stageId: stage.id })
      cleared.push(stage.id)
      game.startRun()
      game.debugTrigger!('victory')
      expect(createGameEngine().getSnapshot().save.clearedStages).toEqual(cleared)
    }
  })

  it('sanitizes corrupt JSON, numeric ranges and all ID lists', () => {
    memoryStorage('corrupt{')
    expect(createStorage().load()).toEqual(sanitizeSave(null))
    const cleaned = sanitizeSave({
      coins: -1, totalRuns: 4.9, bestScore: Infinity, unlockedCharacters: ['luna', 'oops', 'luna'],
      selectedCharacter: 'sugar', atelierLevels: { sweet_power: 45, star_magnet: '1', ribbon_dash: -2 },
      selectedStage: '__proto__', clearedStages: ['matcha_garden', 'unknown', 'matcha_garden', false],
      discoveredEvolutions: [null, 'evo_macaron_galaxy', 'evo_macaron_galaxy'],
      discoveredEnemies: ['teacup_sprite', 'macaron_queen'], discoveredBosses: ['king_pudding', false],
      achievementProgress: { first_parade: -5, parry_sparkle: 12.8, boss_breaker: NaN },
      claimedAchievements: ['parry_sparkle', '__proto__'], soundMuted: 'yes',
    })
    expect(cleaned).toMatchObject({
      coins: 0, totalRuns: 4, bestScore: 0, unlockedCharacters: ['milfy', 'luna'], selectedCharacter: 'milfy',
      atelierLevels: { sweet_power: 5, star_magnet: 0, ribbon_dash: 0 },
      selectedStage: 'parfait_promenade', clearedStages: ['matcha_garden'],
      discoveredEvolutions: ['evo_macaron_galaxy'], discoveredEnemies: ['teacup_sprite'],
      discoveredBosses: ['king_pudding'], claimedAchievements: ['parry_sparkle'], soundMuted: false,
      achievementProgress: { first_parade: 0, parry_sparkle: 12, boss_breaker: 0, evo_collector: 1 },
    })
  })

  it('remains writable if storage is disabled, denied or full', () => {
    const browser = memoryStorage('{"coins":15}')
    const disabled = createStorage(true)
    expect(disabled.load().coins).toBe(50)
    disabled.save(sanitizeSave({ coins: 3 }))
    expect(disabled.load().coins).toBe(3)
    expect(browser.getItem).not.toHaveBeenCalled()
    expect(browser.setItem).not.toHaveBeenCalled()
    browser.setItem.mockImplementation(() => { throw new Error('quota') })
    const full = createStorage()
    expect(full.load().coins).toBe(15)
    full.save(sanitizeSave({ coins: 8 }))
    expect(full.load().coins).toBe(8)
    browser.getItem.mockImplementation(() => { throw new Error('denied') })
    expect(createStorage().load().coins).toBe(50)
  })

  it('uses the Mulberry32 stream and inclusive integer bounds', () => {
    const rng = new RNG(1)
    expect(rng.next()).toBeCloseTo(0.6270739405881613, 12)
    expect(rng.chance(0)).toBe(false)
    expect(rng.chance(1)).toBe(true)
    expect(rng.pick(['item'])).toBe('item')
    expect(new Set(Array.from({ length: 50 }, () => rng.int(1, 3)))).toEqual(new Set([1, 2, 3]))
  })
})
