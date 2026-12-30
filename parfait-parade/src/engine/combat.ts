import { BOSS_BY_ID, COMBO_MILESTONES, ENEMY_BY_ID, WORLD_HEIGHT, WORLD_WIDTH } from '../shared/catalog'
import type { BossEntity, EnemyEntity, PickupEntity, PickupKind, TelegraphZone } from '../shared/types'
import { direct, encore, spawnEnemy } from './director'
import { draft, openChest } from './rewards'
import { angle, clamp, contain, dist2, offset, Run, TAU, type Point, type Target } from './state'
import { reflect, shoot, syncBuddies, weapons } from './weapons'

const PARRY_RANGE = 115
const magnetic = (kind: PickupKind) => kind === 'coin' || kind === 'xp_small' || kind === 'xp_big'

export function finish(r: Run, victory: boolean) {
  const s = r.s, save = r.save
  const isNewRecord = s.score > save.bestScore
  save.bestScore = Math.max(save.bestScore, s.score)
  if (victory && !save.clearedStages.includes(s.stageId)) save.clearedStages.push(s.stageId)
  save.coins += s.runCoins - r.bankedCoins
  r.bankedCoins = s.runCoins
  s.runSummary = {
    victory, stageId: s.stageId, endlessMode: s.endlessMode, score: s.score, bestScore: save.bestScore, isNewRecord,
    elapsedSec: s.elapsedSec, levelReached: s.player.level, koCount: s.koCount, maxCombo: s.maxCombo,
    parryCount: s.parryCount, bossBreakCount: s.bossBreakCount, runCoins: s.runCoins, totalCoins: save.coins,
    evolutionsUnlocked: s.player.equippedWeapons.flatMap(w => w.evolutionId ? [w.evolutionId] : []),
  }
  s.player.expression = victory ? 'bliss' : 'dizzy'
  r.phase(victory ? 'victory' : 'gameover')
  r.persist()
}

function magnetize(r: Run) {
  for (const item of r.s.pickups) if (magnetic(item.kind)) item.magnetized = true
}

export function addFever(r: Run, amount: number) {
  const f = r.s.fever
  if (f.active) return 0
  const before = f.gauge
  f.gauge = Math.min(f.maxGauge, before + amount *
    (1 + 0.1 * r.save.atelierLevels.parfait_fever + 0.35 * r.bonus.star_pierce))
  if (f.gauge >= f.maxGauge) {
    f.active = true
    f.remainingSec = f.durationSec
    r.events.push({ type: 'fever_start' })
    r.save.achievementProgress.fever_dancer++
    r.dirty = true
    r.s.uiRevision++
    magnetize(r)
  }
  return f.gauge - before
}

function combo(r: Run) {
  const s = r.s
  s.combo++
  s.comboTimer = s.comboWindowSec
  s.maxCombo = Math.max(s.maxCombo, s.combo)
  if (s.combo > r.save.achievementProgress.combo_100) {
    r.save.achievementProgress.combo_100 = s.combo
    r.dirty = true
  }
  const milestone = COMBO_MILESTONES.find(m => m.combo === s.combo)
  if (milestone) r.events.push({ type: 'combo_milestone', ...milestone })
}

function score(r: Run, base: number) {
  const value = Math.round(base * (1 + Math.min(r.s.combo, 200) * 0.01 + r.bonus.rainbow_spoon)
    * (r.s.fever.active ? 2 : 1) * r.stage.scoreMult)
  r.s.score += value
  return value
}

function drop(r: Run, at: Point, kind: PickupKind, value: number, bossChest = false) {
  const item: PickupEntity = {
    id: r.nextId++, kind, x: at.x, y: at.y, value, bossChest,
    magnetized: r.s.fever.active && magnetic(kind), bobPhase: r.rng.range(0, TAU),
  }
  contain(item, 12)
  r.s.pickups.push(item)
}

function compact(s: Run['s']) {
  const items = s.pickups
  while (items.length > 140) {
    const first = new Map<string, PickupEntity>()
    for (let i = 0; i < items.length; i++) {
      const a = items[i], key = a.bossChest ? 'bossChest' : a.kind, b = first.get(key)
      if (!b) { first.set(key, a); continue }
      b.value += a.value
      b.magnetized ||= a.magnetized
      items.splice(i, 1)
      break
    }
  }
}

export function breakGuard(r: Run, b: BossEntity) {
  if (b.brokenSec > 0) return
  b.guard = 0
  b.brokenSec = 5
  b.attackState = 'dizzy'
  b.expression = 'dizzy'
  b.vx = b.vy = 0
  r.s.telegraphs.length = 0
  r.s.bossBreakCount++
  r.s.camera.shake = 9
  r.save.achievementProgress.boss_breaker++
  for (let i = 0; i < 8; i++) drop(r, offset(b, i * TAU / 8, b.radius + 12), 'xp_small', 2)
  r.events.push({ type: 'boss_break', bossKind: b.kind, x: b.x, y: b.y })
  r.persist()
}

export function hit(r: Run, target: Target, power: number, counter = false) {
  if (target.hp <= 0) return
  const isBoss = 'guard' in target
  const crit = r.rng.chance(r.crit)
  let damage = Math.max(1, Math.round(power * r.atk * (crit ? 1.8 : 1) * (r.s.fever.active ? 1.45 : 1)))
  if (isBoss) {
    // A barrage can land many overlapping blasts in one frame. Limit the burst
    // before applying BREAK, while dash counters always deliver their full hit.
    if (!counter) {
      if (r.bossBurst < Math.min(18, damage)) return
      damage = Math.min(damage, Math.floor(r.bossBurst))
      r.bossBurst -= damage
    }
    if (target.brokenSec > 0) damage *= 2
    else {
      target.guard = Math.max(0, target.guard - (counter ? 90 : damage * 0.16))
      if (target.guard <= 0) breakGuard(r, target)
    }
  } else if (target.shieldHp > 0) {
    const absorbed = Math.min(target.shieldHp, damage)
    target.shieldHp -= absorbed
    damage -= absorbed
  }
  target.hp = Math.max(0, target.hp - damage)
  target.hitFlash = 0.13
  r.events.push({ type: 'hit', x: target.x, y: target.y, damage, crit, isBoss })
}

function kill(r: Run, e: EnemyEntity) {
  const def = ENEMY_BY_ID[e.kind]
  combo(r)
  r.s.koCount++
  const scoreGained = score(r, def.score * (e.isElite ? 3 : 1))
  addFever(r, e.isElite ? 9 : 2.6)
  r.events.push({ type: 'ko', x: e.x, y: e.y, enemyKind: e.kind, isElite: e.isElite, scoreGained, combo: r.s.combo })
  const treasure = e.kind === 'pinata_cake'
  drop(r, e, treasure || e.isElite ? 'xp_big' : 'xp_small', def.xp * (e.isElite ? 2 : 1))
  if (r.rng.chance(def.coinChance + r.save.atelierLevels.kirakira_luck * 0.025)) {
    drop(r, offset(e, 0, 15), 'coin', treasure ? 12 : e.isElite ? 5 : 1)
  }
  if (treasure || e.isElite || r.rng.chance(0.018 + r.save.atelierLevels.kirakira_luck * 0.004)) {
    drop(r, offset(e, Math.PI, 15), 'chest', 1)
  } else if (r.rng.chance(0.025)) drop(r, e, 'heart', 14)
  else if (r.rng.chance(0.014)) drop(r, e, 'magnet_star', 1)
}

function defeatBoss(r: Run, b: BossEntity) {
  const s = r.s, def = BOSS_BY_ID[b.kind]
  s.boss = null
  s.telegraphs.length = 0
  s.koCount++
  combo(r)
  score(r, def.score)
  const coins = r.stageCoins(def.rewardCoins)
  s.runCoins += coins
  for (const dir of [0, Math.PI]) drop(r, offset(b, dir, 22), 'chest', 1, true)
  for (let i = 0; i < 6; i++) {
    drop(r, offset(b, i * TAU / 6, 70), 'coin', 2)
    drop(r, offset(b, (i + 0.5) * TAU / 6, 70), 'xp_big', 6)
  }
  r.events.push({ type: 'boss_ko', bossKind: b.kind, x: b.x, y: b.y, coins })
  if (!r.save.discoveredBosses.includes(b.kind)) r.save.discoveredBosses.push(b.kind)
  const queen = b.kind === 'macaron_queen'
  r.save.achievementProgress[queen ? 'macaron_queen_clear' : 'king_pudding_clear'] = 1
  if (queen && !s.endlessMode) finish(r, true)
  else r.persist()
}

function hurt(r: Run, damage: number) {
  const p = r.s.player
  if (p.invulnSec > 0 || p.hp <= 0) return
  p.hp = Math.max(0, p.hp - damage)
  p.invulnSec = 0.68
  p.hitFlash = 0.28
  p.expression = 'surprised'
  r.s.camera.shake = 6
  r.events.push({ type: 'player_hit', x: p.x, y: p.y, damage, hpAfter: p.hp })
}

function parry(r: Run) {
  const s = r.s, p = s.player
  let reflectedCount = 0
  for (const q of s.projectiles) {
    if (q.life <= 0 || q.owner !== 'enemy' || !q.parryable || dist2(q, p) > PARRY_RANGE ** 2) continue
    reflect(r, q)
    reflectedCount++
    combo(r)
  }
  p.parryHintNearby = false
  if (!reflectedCount) return
  s.parryCount += reflectedCount
  r.save.achievementProgress.parry_sparkle += reflectedCount
  r.dirty = true
  s.hitStopSec = 0.045
  s.camera.shake = 7
  const feverGain = addFever(r, 22 * reflectedCount)
  r.events.push({ type: 'parry', x: p.x, y: p.y, reflectedCount, feverGain })
}

export function dash(r: Run) {
  const s = r.s, p = s.player
  if (s.phase !== 'playing' || p.dashCooldown > 0 || p.dashActiveSec > 0) return
  r.dashAngle = s.stick.dx || s.stick.dy ? Math.atan2(s.stick.dy, s.stick.dx) : p.facingAngle
  p.facingAngle = r.dashAngle
  p.dashActiveSec = 0.22
  p.invulnSec = Math.max(p.invulnSec, 0.38)
  p.dashCooldown = p.dashMaxCooldown
  p.expression = 'excited'
  r.creamTimer = 0
  r.events.push({ type: 'dash', x: p.x, y: p.y, angle: r.dashAngle, characterId: p.characterId })
  parry(r)
}

export function camera(r: Run, factor: number) {
  const { camera: c, player: p, viewportWidth, viewportHeight } = r.s
  const w = Math.min(viewportWidth, WORLD_WIDTH) / 2, h = Math.min(viewportHeight, WORLD_HEIGHT) / 2
  c.x = clamp(c.x + (p.x - c.x) * factor, w, WORLD_WIDTH - w)
  c.y = clamp(c.y + (p.y - c.y) * factor, h, WORLD_HEIGHT - h)
}

function move(r: Run, dt: number) {
  const { player: p, stick, fever, camera: c } = r.s
  p.invulnSec = Math.max(0, p.invulnSec - dt)
  p.hitFlash = Math.max(0, p.hitFlash - dt)
  p.dashCooldown = Math.max(0, p.dashCooldown - dt)
  const dashing = p.dashActiveSec > 0
  if (dashing) {
    p.vx = 755 * Math.cos(r.dashAngle)
    p.vy = 755 * Math.sin(r.dashAngle)
    r.creamTimer -= dt
    if (p.characterId === 'milfy' && r.creamTimer <= 0) {
      shoot(r, p, 'dash_cream', r.dashAngle + Math.PI, 35, 18, 0.8, 13)
      r.creamTimer += 0.055
    }
  } else {
    const acc = 1 - Math.exp(-16 * dt)
    p.vx += (stick.dx * r.speed - p.vx) * acc
    p.vy += (stick.dy * r.speed - p.vy) * acc
    if (stick.dx || stick.dy) p.facingAngle = Math.atan2(stick.dy, stick.dx)
  }
  p.x += p.vx * dt
  p.y += p.vy * dt
  contain(p, p.radius)
  p.walkPhase += Math.hypot(p.vx, p.vy) * dt / 16
  p.expression = p.hitFlash > 0 ? 'surprised' : dashing ? 'excited' : fever.active ? 'bliss' :
    p.hp <= p.maxHp * 0.25 ? 'nervous' : r.s.combo >= 15 ? 'excited' : 'happy'
  r.regen += dt * r.bonus.caramel_crown / 40
  if (r.regen >= 1) { r.heal(1); r.regen-- }
  c.shake *= Math.exp(-10 * dt)
  camera(r, 1 - Math.exp(-12 * dt))
  syncBuddies(r, dt)
}

function bulletDamage(r: Run, parryable: boolean) {
  return Math.round((parryable ? 14 : 16) * r.stage.enemyDmgMult)
}

function enemyStep(r: Run, e: EnemyEntity, dt: number) {
  if (e.hp <= 0) return
  const s = r.s, p = s.player, def = ENEMY_BY_ID[e.kind]
  e.hitFlash = Math.max(0, e.hitFlash - dt)
  e.slowSec = Math.max(0, e.slowSec - dt)
  e.bouncePhase += dt * 5
  const lead = r.links.get(e)
  const target = lead && lead.hp > 0 ? lead : p
  const direction = angle(e, target)
  const distance = Math.sqrt(dist2(e, target))
  let speed = def.baseSpeed * r.stage.enemySpeedMult * (1 + 0.1 * s.actId + Math.min(1, encore(s) * 0.14))
    * (e.isElite ? 1.12 : 1) * (e.slowSec ? 0.42 : 1)
  if (target === lead) speed = clamp((distance - 40) * 6, 0, speed * 1.35)
  if (e.kind === 'teacup_sprite') {
    if (distance < 175) speed *= 0.08
    if (distance < 600 && s.elapsedSec >= (r.shots.get(e) ?? 0)) {
      const count = Math.min(3, Math.max(s.actId + 1, r.stage.difficulty))
      for (let i = 0; i < count; i++) {
        const dir = direction + (i - (count - 1) / 2) * 0.24
        shoot(r, e, 'pink_candy', dir, 160 + s.actId * 18, 10, 4.6, bulletDamage(r, true))
      }
      r.shots.set(e, s.elapsedSec + r.rng.range(1.65, 2.35) / Math.sqrt(r.stage.spawnRateMult))
    }
  }
  let roll = r.knocked.get(e)
  if (p.dashActiveSec > 0 && touchesPlayer(e, p, 9) && (!roll || roll.until < s.elapsedSec)) {
    const push = e.kind === 'gummy_bear' ? 390 : 660
    e.vx = Math.cos(r.dashAngle) * push
    e.vy = Math.sin(r.dashAngle) * push
    roll = { until: s.elapsedSec + 0.36, hits: new Set() }
    r.knocked.set(e, roll)
    hit(r, e, 20)
    r.events.push({ type: 'bowling_hit', x: e.x, y: e.y, damage: 20 })
  }
  if (roll && roll.until > s.elapsedSec) {
    e.expression = 'dizzy'
    e.vx *= Math.exp(-2.2 * dt)
    e.vy *= Math.exp(-2.2 * dt)
    for (const other of s.enemies) {
      if (other === e || other.hp <= 0 || roll.hits.has(other.id) || dist2(e, other) > (e.radius + other.radius + 6) ** 2) continue
      roll.hits.add(other.id)
      hit(r, other, 38)
      r.events.push({ type: 'bowling_hit', x: other.x, y: other.y, damage: 38 })
    }
  } else {
    e.expression = e.hitFlash ? 'surprised' : 'happy'
    e.facingAngle = direction
    e.vx = Math.cos(direction) * speed
    e.vy = Math.sin(direction) * speed
  }
  e.x += e.vx * dt
  e.y += e.vy * dt
  contain(e, e.radius)
  if (e.hp > 0 && touchesPlayer(e, p, -3)) {
    hurt(r, Math.round(def.damage * r.stage.enemyDmgMult * (1 + 0.16 * s.actId) * (e.isElite ? 1.45 : 1)))
  }
}

function touchesPlayer(e: Target, p: Run['s']['player'], padding: number) {
  return dist2(e, p) <= (e.radius + p.radius + padding) ** 2
}

function telegraph(r: Run, b: BossEntity) {
  const s = r.s, p = s.player
  b.attackState = 'windup'
  b.expression = 'excited'
  b.vx = b.vy = 0
  r.bossTimer = b.phaseIndex === 1 ? 1.2 : 0.88
  if (b.kind === 'king_pudding') {
    const dest = { x: p.x, y: p.y }
    contain(dest, b.radius)
    s.telegraphs.push({ id: r.nextId++, shape: 'circle', kind: 'slam', ...dest, radius: 103, progress: 0 })
  } else {
    const dir = r.bossAction * Math.PI / 4
    for (let i = 0; i < 2; i++) {
      const a = dir + i * Math.PI / 2
      const end = offset(p, a, 560)
      s.telegraphs.push({
        id: r.nextId++, shape: 'beam', kind: 'beam', ...offset(p, a, -560),
        endX: end.x, endY: end.y, width: 46, radius: 23, progress: 0,
      })
    }
  }
}

function insideBeam(z: TelegraphZone, p: Point) {
  const dx = (z.endX ?? z.x) - z.x, dy = (z.endY ?? z.y) - z.y
  const t = clamp(((p.x - z.x) * dx + (p.y - z.y) * dy) / Math.max(1, dx * dx + dy * dy), 0, 1)
  return dist2(p, { x: z.x + dx * t, y: z.y + dy * t }) < (z.radius + 10) ** 2
}

function bossStep(r: Run, b: BossEntity, dt: number) {
  if (b.hp <= 0) return
  const s = r.s, p = s.player, queen = b.kind === 'macaron_queen'
  r.bossBurst = Math.min(180, r.bossBurst + (queen ? 116 : 92) * dt)
  b.hitFlash = Math.max(0, b.hitFlash - dt)
  b.bouncePhase += dt * 3
  if (queen && b.hp <= b.maxHp / 2) b.phaseIndex = 2
  if (b.brokenSec > 0) {
    b.brokenSec = Math.max(0, b.brokenSec - dt)
    if (b.brokenSec <= 1e-8) {
      b.brokenSec = 0
      b.guard = b.maxGuard
      b.attackState = 'idle'
      b.expression = 'happy'
      r.bossTimer = 1.4
    }
    return
  }
  if (b.guard <= 0) { breakGuard(r, b); return }
  r.bossTimer -= dt
  r.volleyTimer -= dt
  if (r.volleyTimer <= 0) {
    const count = queen ? 8 + 4 * b.phaseIndex : 6
    const start = s.elapsedSec * 1.9
    for (let i = 0; i < count; i++) {
      const dir = start + i * TAU / count
      const speed = queen ? 168 + Math.sin(dir * 5) * 48 : 158
      shoot(r, offset(b, dir, b.radius), 'pink_candy', dir, speed, 10, 4, bulletDamage(r, true))
    }
    r.volleyTimer += queen ? (b.phaseIndex === 2 ? 0.44 : 0.62) : 0.85
  }
  if (b.attackState === 'windup') {
    for (const z of s.telegraphs) {
      z.progress = clamp(1 - r.bossTimer / (b.phaseIndex === 1 ? 1.2 : 0.88), 0, 1)
      if (z.kind === 'slam' && z.progress > 0.64) {
        const t = Math.min(1, dt / Math.max(dt, r.bossTimer + dt))
        b.x += (z.x - b.x) * t
        b.y += (z.y - b.y) * t
      }
      if (r.bossTimer > 0) continue
      if (z.kind === 'slam') {
        if (dist2(z, p) < (z.radius + 10) ** 2) hurt(r, Math.round(30 * r.stage.enemyDmgMult))
        s.camera.shake = 8
        for (const dir of [0, Math.PI]) spawnEnemy(r, 'gummy_bear', dir)
        for (let i = 0; i < 14; i++) {
          const dir = TAU * i / 14
          shoot(r, offset(b, dir, b.radius), 'custard_drop', dir, 150, 9, 3.5, bulletDamage(r, false))
        }
      } else if (insideBeam(z, p)) hurt(r, Math.round(28 * r.stage.enemyDmgMult))
    }
    if (r.bossTimer <= 0) {
      b.attackState = 'attack'
      r.bossTimer = 0.25
      r.bossAction++
      if (queen) {
        const count = 3 + b.phaseIndex
        for (let i = 0; i < count; i++) spawnEnemy(r, i ? 'donut' : 'teacup_sprite', TAU * i / count)
      }
    }
  } else if (b.attackState === 'attack') {
    if (r.bossTimer <= 0) {
      s.telegraphs.length = 0
      b.attackState = 'idle'
      b.expression = 'happy'
      r.bossTimer = b.phaseIndex === 1 ? 2.9 : 1.85
    }
  } else if (r.bossTimer <= 0) telegraph(r, b)
  else {
    const dir = angle(b, p), speed = queen ? clamp((Math.sqrt(dist2(b, p)) - 175) * 2, -50, 122) : 76
    b.vx = Math.cos(dir) * speed
    b.vy = Math.sin(dir) * speed
    b.x += b.vx * dt
    b.y += b.vy * dt
    contain(b, b.radius)
    if (touchesPlayer(b, p, -8)) hurt(r, Math.round(24 * r.stage.enemyDmgMult))
  }
}

function bullets(r: Run, dt: number) {
  const s = r.s, p = s.player
  p.parryHintNearby = false
  for (const q of s.projectiles) {
    if (q.owner !== 'enemy' || q.life <= 0) continue
    q.x += q.vx * dt
    q.y += q.vy * dt
    q.life -= dt
    if (q.life <= 0) continue
    const d = dist2(q, p)
    if (q.parryable && d <= PARRY_RANGE ** 2) p.parryHintNearby = true
    if (d <= (p.radius + q.radius) ** 2 && !(q.parryable && p.dashActiveSec > 0)) {
      q.life = 0
      hurt(r, bulletDamage(r, q.parryable))
    }
  }
  if (p.dashActiveSec > 0 && p.parryHintNearby) parry(r)
  p.dashActiveSec = Math.max(0, p.dashActiveSec - dt)
  s.projectiles = s.projectiles.filter(q => q.life > 0)
}

function collect(r: Run, dt: number) {
  const s = r.s, p = s.player
  for (let i = s.pickups.length - 1; i >= 0; i--) {
    const item = s.pickups[i]
    item.bobPhase += dt * 4
    let distance = Math.sqrt(dist2(item, p))
    if (magnetic(item.kind) && (s.fever.active || distance < r.magnet)) item.magnetized = true
    if (item.magnetized && distance > 0) {
      const travel = Math.min(distance, dt * (s.fever.active ? 920 : 555))
      item.x += (p.x - item.x) * travel / distance
      item.y += (p.y - item.y) * travel / distance
      distance -= travel
    }
    if (distance > p.radius + 13) continue
    if (item.kind === 'chest' && item.value > 1) item.value--
    else s.pickups.splice(i, 1)
    const value = item.kind === 'coin' ? r.stageCoins(item.value) : item.value
    r.events.push({ type: 'pickup', x: item.x, y: item.y, kind: item.kind, value, comboChain: s.combo })
    switch (item.kind) {
      case 'coin': s.runCoins += value; break
      case 'heart': r.heal(item.value); break
      case 'magnet_star': magnetize(r); break
      case 'chest': openChest(r, item.bossChest); return
      default: p.xp += item.value
    }
  }
  if (p.xp >= p.xpToNext) {
    p.xp -= p.xpToNext
    draft(r)
  }
}

export function tick(r: Run, dt: number) {
  const s = r.s, f = s.fever
  s.elapsedSec += dt
  s.comboTimer = Math.max(0, s.comboTimer - dt)
  if (s.comboTimer <= 0) s.combo = 0
  if (f.active) {
    f.remainingSec = Math.max(0, f.remainingSec - dt)
    f.gauge = f.maxGauge * f.remainingSec / f.durationSec
    if (f.remainingSec < 1e-8) {
      f.active = false
      f.gauge = f.remainingSec = 0
      r.events.push({ type: 'fever_end' })
      s.uiRevision++
    }
  } else if (f.gauge >= f.maxGauge) addFever(r, 0)
  move(r, dt)
  direct(r)
  if (s.boss) bossStep(r, s.boss, dt)
  for (const e of s.enemies) enemyStep(r, e, dt)
  r.targets.length = 0
  if (s.boss) r.targets.push(s.boss)
  for (const e of s.enemies) if (e.hp > 0) r.targets.push(e)
  weapons(r, dt, hit)
  bullets(r, dt)
  for (const e of s.enemies) if (e.hp <= 0) kill(r, e)
  s.enemies = s.enemies.filter(e => e.hp > 0)
  if (s.boss && s.boss.hp <= 0) defeatBoss(r, s.boss)
  compact(s)
  if (s.phase !== 'playing') return
  if (s.player.hp <= 0) finish(r, false)
  else collect(r, dt)
  if (r.dirty && (s.elapsedSec >= r.nextSave || s.phase !== 'playing')) {
    r.persist()
    r.nextSave = s.elapsedSec + 1
  }
}
