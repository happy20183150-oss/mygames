import { ACHIEVEMENT_BY_ID, ATELIER_UPGRADE_BY_ID, CHARACTER_BY_ID, STAGE_BY_ID } from '../shared/catalog'
import type { CharacterId, GameEngineAPI, StageId } from '../shared/types'
import { addFever, breakGuard, camera, dash, finish, tick } from './combat'
import { spawnBoss } from './director'
import { confirm, draft, openChest, pick } from './rewards'
import { RNG } from './rng'
import { clamp, Run } from './state'
import { createStorage } from './storage'
import { syncBuddies } from './weapons'

const finite = (value: number) => Number.isFinite(value) ? value : 0
const validStage = (id: unknown): id is StageId => typeof id === 'string' && Object.hasOwn(STAGE_BY_ID, id)

export function createGameEngine(options: { seed?: number; disableStorage?: boolean } = {}): GameEngineAPI {
  const storage = createStorage(options.disableStorage)
  const save = storage.load()
  const rng = new RNG(options.seed)
  let r = new Run(save, rng, storage.save)

  function reset() {
    if (r.dirty) r.persist()
    r = new Run(save, rng, storage.save, r.s)
    syncBuddies(r, 0)
  }

  function startRun(id?: CharacterId, stageId?: StageId) {
    if (id && save.unlockedCharacters.includes(id)) save.selectedCharacter = id
    if (validStage(stageId)) save.selectedStage = stageId
    reset()
    save.totalRuns++
    save.achievementProgress.first_parade++
    r.persist()
    r.phase('playing')
  }

  syncBuddies(r, 0)
  return {
    startRun,
    getSnapshot: () => r.s,
    consumeEvents() {
      const events = r.events
      r.events = []
      return events
    },
    step(dtSec) {
      if (r.s.phase !== 'playing') return
      let dt = clamp(finite(dtSec), 0, 0.05)
      if (r.s.hitStopSec > 0) {
        const freeze = Math.min(dt, r.s.hitStopSec)
        dt -= freeze
        r.s.hitStopSec -= freeze
      }
      // Substep long frames so a dash cannot skip a small target.
      const steps = Math.ceil(dt * 60)
      for (let i = 0; i < steps && r.s.phase === 'playing' && !r.s.hitStopSec; i++) tick(r, dt / steps)
    },
    setViewport(width, height) {
      if (Number.isFinite(width) && width > 0) r.s.viewportWidth = width
      if (Number.isFinite(height) && height > 0) r.s.viewportHeight = height
      camera(r, 1)
    },
    setMoveInput(x, y, visual) {
      if (r.s.phase !== 'playing') return
      const dx = finite(x), dy = finite(y)
      const length = Math.max(1, Math.hypot(dx, dy))
      r.s.stick = {
        dx: dx / length, dy: dy / length, active: !!visual?.active,
        originX: finite(visual?.originX ?? 0), originY: finite(visual?.originY ?? 0),
        currentX: finite(visual?.currentX ?? 0), currentY: finite(visual?.currentY ?? 0),
      }
    },
    triggerDash: () => dash(r),
    selectCharacter(id) {
      if (!save.unlockedCharacters.includes(id)) return false
      save.selectedCharacter = id
      if (r.s.phase === 'title') reset()
      r.persist()
      return true
    },
    selectStage(id) {
      if (!validStage(id)) return false
      save.selectedStage = id
      if (r.s.phase === 'title') reset()
      r.persist()
      return true
    },
    unlockCharacter(id) {
      const def = CHARACTER_BY_ID[id]
      if (!def || save.unlockedCharacters.includes(id) || save.coins < def.unlockCost) return false
      save.coins -= def.unlockCost
      save.unlockedCharacters.push(id)
      r.persist()
      return true
    },
    buyAtelierUpgrade(id) {
      const def = ATELIER_UPGRADE_BY_ID[id], level = save.atelierLevels[id]
      if (!def || level >= def.maxLevel || save.coins < def.costs[level]) return false
      save.coins -= def.costs[level]
      save.atelierLevels[id]++
      if (r.s.phase === 'title') reset()
      r.persist()
      return true
    },
    claimAchievement(id) {
      const def = ACHIEVEMENT_BY_ID[id]
      if (!def || save.claimedAchievements.includes(id) || save.achievementProgress[id] < def.target) return false
      save.coins += def.rewardCoins
      save.claimedAchievements.push(id)
      r.persist()
      return true
    },
    toggleMute() {
      save.soundMuted = !save.soundMuted
      r.persist()
    },
    pickDraftCard: index => pick(r, index),
    rerollDraft() {
      if (r.s.phase !== 'levelup' || !r.s.activeDraft?.rerollsLeft) return false
      r.rerolls--
      draft(r, true)
      return true
    },
    confirmChest: () => confirm(r),
    togglePause() {
      if (r.s.phase === 'playing') {
        r.phase('paused')
        if (r.dirty) r.persist()
      } else if (r.s.phase === 'paused') r.phase('playing')
    },
    continueEndless() {
      if (r.s.phase !== 'victory') return
      const s = r.s
      s.endlessMode = true
      s.runSummary = null
      s.elapsedSec = Math.max(s.elapsedSec, s.runDurationSec)
      s.actId = 2
      s.actBlend = 0
      s.boss = null
      s.telegraphs.length = 0
      r.nextBoss = 2
      r.nextTreasure = 223
      s.player.hp = s.player.maxHp
      s.player.invulnSec = 2
      r.phase('playing')
    },
    returnToTitle: reset,
    debugTrigger(action) {
      if (r.s.phase === 'title' || r.s.runSummary) startRun()
      if (r.s.phase !== 'playing') r.phase('playing')
      switch (action) {
        case 'levelup': draft(r); break
        case 'fever': addFever(r, r.s.fever.maxGauge); break
        case 'chest_miss': openChest(r, false, 'miss'); break
        case 'chest3': openChest(r, false, 3); break
        case 'chest5': openChest(r, false, 5); break
        case 'midboss': spawnBoss(r, 'king_pudding'); break
        case 'finalboss': spawnBoss(r, 'macaron_queen'); break
        case 'boss_break':
          if (!r.s.boss) spawnBoss(r, 'king_pudding')
          breakGuard(r, r.s.boss!)
          break
        case 'victory': finish(r, true); break
        case 'gameover': r.s.player.hp = 0; finish(r, false); break
      }
    },
  }
}
