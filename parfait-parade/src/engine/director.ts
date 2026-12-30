import { BOSSES, BOSS_BY_ID, ENEMY_BY_ID, SKY_ACTS, WORLD_HEIGHT, WORLD_WIDTH } from '../shared/catalog'
import type { BossKind, EnemyEntity, EnemyKind, GameSnapshot, StageId } from '../shared/types'
import { clamp, contain, offset, Run, TAU } from './state'

export const MAX_ENEMIES = 120
export const encore = (s: GameSnapshot) => s.endlessMode ? Math.max(0, (s.elapsedSec - s.runDurationSec) / 60) : 0

// Intersect a ray with the viewport. At a wall, try the other three directions in order.
function edge(s: GameSnapshot, angle: number, margin: number) {
  const w = s.viewportWidth / 2 + margin + 4, h = s.viewportHeight / 2 + margin + 4
  let point = offset(s.camera, angle, Math.hypot(WORLD_WIDTH, WORLD_HEIGHT))
  for (let i = 0; i < 4; i++, angle += Math.PI / 2) {
    const distance = Math.min(w / Math.max(1e-6, Math.abs(Math.cos(angle))),
      h / Math.max(1e-6, Math.abs(Math.sin(angle))))
    point = offset(s.camera, angle, distance)
    contain(point, margin)
    if (Math.abs(point.x - s.camera.x) >= w - 1 || Math.abs(point.y - s.camera.y) >= h - 1) break
  }
  return point
}

export function spawnEnemy(r: Run, kind: EnemyKind, direction: number, elite = false, trainIndex?: number) {
  const s = r.s, def = ENEMY_BY_ID[kind]
  if (s.enemies.length >= MAX_ENEMIES) {
    if (kind !== 'pinata_cake') return
    const replace = s.enemies.findIndex(e => !e.isElite && e.kind !== 'pinata_cake')
    if (replace < 0) return
    s.enemies.splice(replace, 1)
  }
  const hp = Math.round(def.baseHp * r.stage.enemyHpMult * (1 + 0.45 * s.actId + encore(s) * 0.65) * (elite ? 3 : 1))
  const radius = def.radius * (elite ? 1.18 : 1)
  const enemy: EnemyEntity = {
    id: r.nextId++, kind, ...edge(s, direction, radius + 3), vx: 0, vy: 0, radius, hp, maxHp: hp,
    hitFlash: 0, bouncePhase: r.rng.range(0, TAU), facingAngle: direction + Math.PI,
    expression: 'happy', slowSec: 0, shieldHp: kind === 'biscuit_knight' ? Math.round(hp * 0.5) : 0,
    trainIndex, isElite: elite,
  }
  if (kind === 'teacup_sprite') r.shots.set(enemy, s.elapsedSec + 0.45)
  if (!r.save.discoveredEnemies.includes(kind)) {
    r.save.discoveredEnemies.push(kind)
    r.dirty = true
  }
  s.enemies.push(enemy)
  return enemy
}

export function spawnBoss(r: Run, kind: BossKind) {
  const s = r.s, def = BOSS_BY_ID[kind]
  const hp = Math.round(def.baseHp * r.stage.bossHpMult * (1 + encore(s) * 0.7))
  const above = s.player.y > WORLD_HEIGHT / 2 - 80
  const pos = { x: s.player.x, y: s.player.y + (above ? -1 : 1) * Math.min(265, s.viewportHeight * 0.33) }
  contain(pos, def.radius)
  s.boss = {
    id: r.nextId++, kind, name: def.name, ...pos, vx: 0, vy: 0, radius: def.radius,
    hp, maxHp: hp, guard: def.maxGuard, maxGuard: def.maxGuard, brokenSec: 0, phaseIndex: 1,
    hitFlash: 0, bouncePhase: 0, expression: 'excited', attackState: 'idle',
  }
  s.telegraphs.length = 0
  r.bossTimer = 1.4
  r.bossBurst = 180
  r.bossAction = 0
  r.volleyTimer = 0.7
  r.events.push({ type: 'boss_spawn', bossKind: kind, name: def.name })
  s.uiRevision++
}

const rosters: Record<StageId, EnemyKind[]> = {
  parfait_promenade: ['marshmallow', 'teacup_sprite', 'candy_train', 'donut', 'biscuit_knight', 'gummy_bear'],
  matcha_garden: ['teacup_sprite', 'marshmallow', 'biscuit_knight', 'teacup_sprite', 'donut',
    'biscuit_knight', 'gummy_bear', 'teacup_sprite', 'biscuit_knight', 'candy_train'],
  choco_volcano: ['donut', 'gummy_bear', 'candy_train', 'marshmallow', 'donut', 'gummy_bear',
    'candy_train', 'teacup_sprite', 'donut', 'biscuit_knight', 'candy_train'],
  galaxy_patisserie: ['biscuit_knight', 'teacup_sprite', 'candy_train', 'gummy_bear', 'donut', 'marshmallow', 'teacup_sprite'],
}
const openingRosters: Record<StageId, EnemyKind[]> = {
  parfait_promenade: ['marshmallow', 'marshmallow', 'teacup_sprite', 'donut', 'gummy_bear'],
  matcha_garden: rosters.matcha_garden.filter(kind => kind !== 'candy_train'),
  choco_volcano: rosters.choco_volcano.filter(kind => kind !== 'biscuit_knight'),
  galaxy_patisserie: rosters.galaxy_patisserie,
}

function wave(r: Run) {
  const s = r.s, index = r.wave++, a = r.rng.range(0, TAU)
  if (s.stageId === 'parfait_promenade' && s.actId === 0 && index === 0) {
    spawnEnemy(r, 'marshmallow', 0)
    spawnEnemy(r, 'marshmallow', 0.22)
    spawnEnemy(r, 'teacup_sprite', Math.PI)
    return
  }
  const roster = (s.actId === 0 ? openingRosters : rosters)[s.stageId]
  const kind = roster[index % roster.length]
  const count = kind === 'candy_train' ? 7 : kind === 'donut' ? 6 + s.actId :
    kind === 'marshmallow' ? 4 + s.actId : 2 + s.actId
  const eliteInterval = 9 - r.stage.difficulty - s.actId - (s.stageId === 'galaxy_patisserie' ? 1 : 0)
  const eliteWave = s.elapsedSec > 16 && index % eliteInterval === 0
  let lead: EnemyEntity | undefined
  for (let i = 0; i < count; i++) {
    const spread = kind === 'donut' ? TAU / count : kind === 'teacup_sprite' ? 2.8 : 0.16
    const train = kind === 'candy_train'
    const e = spawnEnemy(r, kind, a + i * spread, eliteWave && i === 0, train ? i : undefined)
    if (!e) break
    if (train && lead) r.links.set(e, lead)
    lead = e
  }
}

export function direct(r: Run) {
  const s = r.s, t = s.elapsedSec + 1e-8
  const act = SKY_ACTS[t >= SKY_ACTS[2].startSec ? 2 : t >= SKY_ACTS[1].startSec ? 1 : 0]
  if (s.actId !== act.id) {
    s.actId = act.id
    r.events.push({ type: 'stage_act_change', actId: act.id, title: r.stage.actTitles[act.id] })
    s.uiRevision++
  }
  const blend = clamp((t - act.endSec + 4) / 4, 0, 1)
  s.actBlend = act.id === 2 ? 0 : blend * blend * (3 - 2 * blend)
  if (t >= r.nextTreasure && (r.nextTreasure <= s.runDurationSec || s.endlessMode)) {
    spawnEnemy(r, 'pinata_cake', r.rng.pick([0, Math.PI]))
    r.nextTreasure = r.nextTreasure === 35 ? 112 : r.nextTreasure === 112 ? 168 : r.nextTreasure + 55
  }
  const boss = BOSSES[r.nextBoss]
  if (boss && t >= boss.spawnSec) {
    spawnBoss(r, boss.kind)
    r.nextBoss++
  } else if (!boss && s.endlessMode && !s.boss && t >= s.runDurationSec + 35 + 50 * (r.nextBoss - 2)) {
    spawnBoss(r, BOSSES[r.nextBoss++ % 2].kind)
  }
  if (t >= r.nextWave) {
    wave(r)
    const interval = s.actId === 0 ? 2.15 - 0.016 * t : s.actId === 1 ? 1.25 : 0.92
    r.nextWave = t + Math.max(0.38, interval / r.stage.spawnRateMult * (s.boss ? 1.3 : 1) / (1 + encore(s) * 0.2))
  }
}
