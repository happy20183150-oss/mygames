import {
  ACHIEVEMENTS, ATELIER_UPGRADES, BOSSES, CHARACTERS, ENEMIES, EVOLUTIONS,
  INITIAL_WELCOME_COINS, STAGES, STORAGE_KEY, createInitialAchievementProgress, createInitialAtelierLevels,
} from '../shared/catalog'
import type { SaveData } from '../shared/types'

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {}
}

function counter(value: unknown, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(value))) : fallback
}

function ids<T extends string>(value: unknown, valid: T[]): T[] {
  return Array.isArray(value) ? [...new Set(value.filter((v): v is T => valid.includes(v)))] : []
}

export function sanitizeSave(value: unknown): SaveData {
  const raw = record(value)
  const unlockedCharacters = ids(raw.unlockedCharacters, CHARACTERS.map(c => c.id))
  if (!unlockedCharacters.includes('milfy')) unlockedCharacters.unshift('milfy')
  const selectedCharacter = unlockedCharacters.find(id => id === raw.selectedCharacter) ?? 'milfy'
  const atelierLevels = createInitialAtelierLevels()
  for (const { id, maxLevel } of ATELIER_UPGRADES) {
    atelierLevels[id] = Math.min(maxLevel, counter(record(raw.atelierLevels)[id]))
  }
  const discoveredEvolutions = ids(raw.discoveredEvolutions, EVOLUTIONS.map(e => e.id))
  const achievementProgress = createInitialAchievementProgress()
  for (const { id } of ACHIEVEMENTS) {
    achievementProgress[id] = counter(record(raw.achievementProgress)[id])
  }
  achievementProgress.evo_collector = discoveredEvolutions.length
  return {
    coins: counter(raw.coins, INITIAL_WELCOME_COINS),
    bestScore: counter(raw.bestScore), totalRuns: counter(raw.totalRuns),
    unlockedCharacters, selectedCharacter, atelierLevels, discoveredEvolutions,
    selectedStage: STAGES.find(stage => stage.id === raw.selectedStage)?.id ?? 'parfait_promenade',
    clearedStages: ids(raw.clearedStages, STAGES.map(stage => stage.id)),
    discoveredEnemies: ids(raw.discoveredEnemies, ENEMIES.map(e => e.kind)),
    discoveredBosses: ids(raw.discoveredBosses, BOSSES.map(b => b.kind)),
    achievementProgress, claimedAchievements: ids(raw.claimedAchievements, ACHIEVEMENTS.map(a => a.id)),
    soundMuted: raw.soundMuted === true,
  }
}

/** Memory belongs to one engine, including when browser storage throws mid-session. */
export function createStorage(disabled = false) {
  let storage: Pick<Storage, 'getItem' | 'setItem'> | undefined
  let memory: string | null = null
  try {
    // Avoid touching Node's experimental localStorage getter in a headless process.
    if (!disabled && (typeof window !== 'undefined' ||
        Object.getOwnPropertyDescriptor(globalThis, 'localStorage')?.value)) {
      storage = globalThis.localStorage
      memory = storage?.getItem(STORAGE_KEY) ?? null
    }
  } catch { storage = undefined }
  return {
    load(): SaveData {
      try { return sanitizeSave(JSON.parse(memory ?? 'null')) }
      catch { return sanitizeSave(null) }
    },
    save(data: SaveData) {
      memory = JSON.stringify(data)
      try { storage?.setItem(STORAGE_KEY, memory) }
      catch { storage = undefined }
    },
  }
}
