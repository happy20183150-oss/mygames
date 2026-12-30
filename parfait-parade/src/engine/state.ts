import {
  CHARACTER_BY_ID, CHARM_BY_ID, COMBO_WINDOW_SEC, FEVER_DURATION_SEC, FEVER_MAX_GAUGE,
  PLAYER_RADIUS, RUN_DURATION_SEC, STAGE_BY_ID, WORLD_HEIGHT, WORLD_WIDTH,
} from '../shared/catalog'
import type {
  BossEntity, CharmId, EnemyEntity, GameEvent, GamePhase, GameSnapshot, SaveData, WeaponId,
} from '../shared/types'
import type { RNG } from './rng'

export type Target = BossEntity | EnemyEntity
export type Point = { x: number; y: number }
export const TAU = Math.PI * 2
export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
export const dist2 = (a: Point, b: Point) => (b.x - a.x) ** 2 + (b.y - a.y) ** 2
export const angle = (a: Point, b: Point) => Math.atan2(b.y - a.y, b.x - a.x)
export const offset = (p: Point, a: number, d: number) =>
  ({ x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d })
export function contain(p: Point, margin: number) {
  p.x = clamp(p.x, margin, WORLD_WIDTH - margin)
  p.y = clamp(p.y, margin, WORLD_HEIGHT - margin)
}
export const idleStick = () => ({
  active: false, originX: 0, originY: 0, currentX: 0, currentY: 0, dx: 0, dy: 0,
})

export function initialState(save: SaveData, width = 390, height = 844): GameSnapshot {
  const character = CHARACTER_BY_ID[save.selectedCharacter]
  const x = WORLD_WIDTH / 2, y = WORLD_HEIGHT / 2
  const maxHp = character.baseHp + 16 * save.atelierLevels.fluffy_heart
  return {
    worldWidth: WORLD_WIDTH, worldHeight: WORLD_HEIGHT, viewportWidth: width, viewportHeight: height,
    camera: { x, y, shake: 0 }, phase: 'title', elapsedSec: 0, runDurationSec: RUN_DURATION_SEC,
    stageId: save.selectedStage, endlessMode: false, actId: 0, actBlend: 0, hitStopSec: 0,
    player: {
      x, y, vx: 0, vy: 0, facingAngle: -Math.PI / 2, radius: PLAYER_RADIUS, hp: maxHp, maxHp,
      characterId: character.id, level: 1, xp: 0, xpToNext: 6, dashCooldown: 0,
      dashMaxCooldown: character.dashCooldown * (1 - 0.06 * save.atelierLevels.ribbon_dash),
      dashActiveSec: 0, invulnSec: 0, hitFlash: 0, expression: 'happy', walkPhase: 0,
      parryHintNearby: false, equippedWeapons: [{ id: character.starterWeapon, level: 1, evolved: false }],
      equippedCharms: [],
    },
    buddies: [], enemies: [], boss: null, projectiles: [], lightningArcs: [], zones: [],
    telegraphs: [], pickups: [], stick: idleStick(), combo: 0, maxCombo: 0, comboTimer: 0,
    comboWindowSec: COMBO_WINDOW_SEC,
    fever: {
      gauge: 0, maxGauge: FEVER_MAX_GAUGE, active: false, remainingSec: 0,
      durationSec: FEVER_DURATION_SEC * (1 + save.atelierLevels.parfait_fever * 0.1),
    },
    score: 0, runCoins: 0, koCount: 0, parryCount: 0, bossBreakCount: 0, activeDraft: null,
    activeChest: null, runSummary: null, save, uiRevision: 0,
  }
}

/** Transient simulation state. No globals or wall clock timers are shared across runs. */
export class Run {
  readonly s: GameSnapshot
  readonly save: SaveData
  readonly rng: RNG
  private readonly write: (save: SaveData) => void
  events: GameEvent[] = []
  nextId = 1
  rerolls = 1
  bankedCoins = 0
  dirty = false
  nextSave = 1
  wave = 0
  nextWave = 0
  nextTreasure = 35
  nextBoss = 0
  bossAction = 0
  bossTimer = 0
  bossBurst = 0
  volleyTimer = 0
  dashAngle = 0
  creamTimer = 0
  regen = 0
  cooldowns: Partial<Record<WeaponId, number>> = {}
  shots = new WeakMap<EnemyEntity, number>()
  links = new WeakMap<EnemyEntity, EnemyEntity>()
  knocked = new WeakMap<EnemyEntity, { until: number; hits: Set<number> }>()
  springs = new Map<WeaponId, { vx: number; vy: number }>()
  targets: Target[] = []
  bonus = {} as Record<CharmId, number>
  speed = 0
  atk = 0
  crit = 0
  magnet = 0

  constructor(save: SaveData, rng: RNG, write: (save: SaveData) => void, previous?: GameSnapshot) {
    this.save = save
    this.rng = rng
    this.write = write
    this.s = initialState(save, previous?.viewportWidth, previous?.viewportHeight)
    this.s.uiRevision = (previous?.uiRevision ?? 0) + 1
    this.refreshStats()
  }

  get stage() { return STAGE_BY_ID[this.s.stageId] }

  stageCoins(amount: number) {
    return amount > 0 ? Math.max(1, Math.round(amount * this.stage.coinMult)) : 0
  }

  refreshStats() {
    const p = this.s.player, c = CHARACTER_BY_ID[p.characterId], lv = this.save.atelierLevels
    for (const def of Object.values(CHARM_BY_ID)) {
      const item = p.equippedCharms.find(ch => ch.id === def.id)
      this.bonus[def.id] = item ? def.bonusPerLevel[item.level - 1] : 0
    }
    const hp = c.baseHp + 16 * lv.fluffy_heart + this.bonus.caramel_crown
    p.hp = Math.min(hp, p.hp + Math.max(0, hp - p.maxHp))
    p.maxHp = hp
    p.dashMaxCooldown = c.dashCooldown * (1 - 0.06 * lv.ribbon_dash) / (1 + this.bonus.fluffy_wing)
    this.speed = c.baseSpeed * (1 + lv.ribbon_dash * 0.04 + this.bonus.fluffy_wing)
    this.atk = c.baseAtkMult * (1 + lv.sweet_power * 0.08 + this.bonus.heart_ribbon)
    this.crit = c.baseCritChance + 0.05 * lv.kirakira_luck + this.bonus.rainbow_spoon
    this.magnet = c.baseMagnetRadius * (1 + lv.star_magnet * 0.16 + this.bonus.star_pierce)
  }

  phase(phase: GamePhase) {
    const s = this.s
    s.phase = phase
    s.stick = idleStick()
    if (phase !== 'levelup') s.activeDraft = null
    if (phase !== 'chest') s.activeChest = null
    s.uiRevision++
  }

  persist() {
    this.write(this.save)
    this.dirty = false
    this.s.uiRevision++
  }

  heal(amount: number) {
    const p = this.s.player
    p.hp = Math.min(p.maxHp, p.hp + Math.round(amount * (1 + this.save.atelierLevels.fluffy_heart * 0.08)))
  }

  nearest(from: Point, range: number, exclude?: Set<number>) {
    let nearest: Target | undefined
    let best = range * range
    for (const e of this.targets) {
      if (e.hp <= 0 || exclude?.has(e.id)) continue
      const d = dist2(from, e)
      if (d < best) { best = d; nearest = e }
    }
    return nearest
  }
}
