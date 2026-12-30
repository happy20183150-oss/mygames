import { WEAPON_BY_ID } from '../shared/catalog'
import type { EquippedWeaponState, FieldZone, ProjectileEntity, ProjectileVisual, ZoneKind } from '../shared/types'
import { angle, contain, dist2, offset, Run, TAU, type Point, type Target } from './state'

type Hit = (r: Run, target: Target, power: number, counter?: boolean) => void
interface Flight {
  power: number
  hits?: WeakMap<Target, number>
  interval?: number
}
const flights = new WeakMap<ProjectileEntity, Flight>()
const fields = new WeakMap<FieldZone, { power: number; tick: number }>()

export function syncBuddies(r: Run, dt: number) {
  const { player: p, buddies } = r.s
  buddies.length = p.equippedWeapons.length
  for (let i = 0; i < buddies.length; i++) {
    const w = p.equippedWeapons[i], lead = i ? buddies[i - 1] : p
    const b = buddies[i] ??= {
      id: w.id, weaponId: w.id, evolved: w.evolved, x: lead.x, y: lead.y,
      facingAngle: lead.facingAngle, bouncePhase: i, expression: 'happy',
    }
    b.evolved = w.evolved
    b.expression = p.expression
    b.bouncePhase += dt * 6
    let v = r.springs.get(w.id)
    if (!v) { v = { vx: 0, vy: 0 }; r.springs.set(w.id, v) }
    const spacing = i ? 33 : 43
    const dir = dist2(b, lead) >= spacing ** 2 ? angle(b, lead) : lead.facingAngle
    const dest = offset(lead, dir, -spacing)
    const decay = Math.exp(-14 * dt)
    v.vx = v.vx * decay + (dest.x - b.x) * 18 * (1 - decay)
    v.vy = v.vy * decay + (dest.y - b.y) * 18 * (1 - decay)
    b.x += v.vx * dt
    b.y += v.vy * dt
    b.facingAngle = dir
    contain(b, 10)
  }
}

export function shoot(r: Run, from: Point, visual: ProjectileVisual, dir: number, speed: number,
  radius: number, life: number, power: number, evolved = false) {
  const enemy = visual === 'pink_candy' || visual === 'custard_drop'
  const q: ProjectileEntity = {
    id: r.nextId++, owner: enemy ? 'enemy' : 'player', visual, x: from.x, y: from.y,
    vx: Math.cos(dir) * speed, vy: Math.sin(dir) * speed, radius, angle: dir,
    life, maxLife: life, parryable: visual === 'pink_candy', evolved,
  }
  flights.set(q, { power })
  r.s.projectiles.push(q)
  return q
}

export function reflect(r: Run, q: ProjectileEntity) {
  const target = r.s.boss ?? r.nearest(q, 2000)
  q.angle = target ? angle(q, target) : q.angle + Math.PI
  q.vx = Math.cos(q.angle) * 570
  q.vy = Math.sin(q.angle) * 570
  q.owner = 'player'
  q.visual = 'counter_star'
  q.life = q.maxLife = 2.8
  q.parryable = false
  q.radius = 15
  q.evolved = true
  const incoming = flights.get(q)?.power ?? 10
  flights.set(q, { power: 3.5 * incoming })
}

function zone(r: Run, at: Point, kind: ZoneKind, radius: number, life: number, power: number, evolved: boolean) {
  const z = { id: r.nextId++, kind, x: at.x, y: at.y, radius, life, maxLife: life, evolved, spinAngle: 0 }
  fields.set(z, { power, tick: 0 })
  r.s.zones.push(z)
}

function chain(r: Run, count: number, power: number, evolved: boolean, hit: Hit) {
  const used = new Set<number>()
  let from: Point = r.s.player
  for (let i = 0; i < count; i++) {
    const target = r.nearest(from, evolved ? 490 : 310, used)
    if (!target) break
    const points = [{ x: from.x, y: from.y }]
    const dir = angle(from, target), len = Math.sqrt(dist2(from, target))
    for (let j = 1; j < 6; j++) {
      points.push(offset(offset(from, dir, len * j / 6), dir + Math.PI / 2, r.rng.range(-14, 14)))
    }
    points.push({ x: target.x, y: target.y })
    r.s.lightningArcs.push({ id: r.nextId++, points, life: 0.21, maxLife: 0.21, evolved })
    used.add(target.id)
    hit(r, target, power)
    from = target
  }
}

function orbit(r: Run, w: EquippedWeaponState, power: number, count: number, cooldown: number) {
  const s = r.s, p = s.player
  const orbs = s.projectiles.filter(q => q.visual === 'cream_orb' || q.visual === 'angel_wing')
  for (let i = 0; i < count; i++) {
    const dir = s.elapsedSec * (w.evolved ? 4.5 : 3.3) + i * TAU / count
    const visual = w.evolved ? 'angel_wing' : 'cream_orb'
    const q = orbs[i] ?? shoot(r, p, visual, dir, 0, 15, 1, power, w.evolved)
    q.life = 1
    q.angle = dir
    q.visual = visual
    q.evolved = w.evolved
    q.radius = w.evolved ? 23 : 15
    Object.assign(q, offset(p, dir, w.evolved ? 94 : 79))
    const f = flights.get(q)!
    f.power = power
    f.interval = cooldown
    if (w.evolved) {
      for (const b of s.projectiles) {
        if (b.owner === 'enemy' && dist2(q, b) <= (q.radius + b.radius) ** 2) b.life = 0
      }
    }
  }
}

function fire(r: Run, w: EquippedWeaponState, dt: number, hit: Hit) {
  const p = r.s.player, def = WEAPON_BY_ID[w.id], i = w.level - 1, evo = w.evolved
  const power = def.damage[i] * (evo ? 1.35 : 1)
  const count = def.count[i], cooldown = def.cooldown[i] * (1 - r.bonus.sugar_bell)
  if (w.id === 'whip_orbit') return orbit(r, w, power, count + (evo ? 2 : 0), cooldown)
  const wait = (r.cooldowns[w.id] ?? 0) - dt
  r.cooldowns[w.id] = wait
  if (wait > 0) return
  const nearest = r.nearest(p, evo ? 490 : 310)
  if (!nearest) return
  r.cooldowns[w.id] = cooldown
  if (w.id === 'ramune_beam') return chain(r, count + (evo ? 5 : 0), power, evo, hit)
  const used = new Set<number>()
  const n = w.id === 'macaron_boomerang' && evo ? count + 6 : count
  for (let j = 0; j < n; j++) {
    const t = r.nearest(p, evo ? 490 : 310, used) ?? nearest
    used.add(t.id)
    const dir = angle(p, t)
    switch (w.id) {
      case 'strawberry_wand':
        if (evo) shoot(r, offset(t, -Math.PI / 2, 185), 'strawberry_meteor', Math.PI / 2, 740, 24, 0.25, power, true)
        else shoot(r, p, 'strawberry', dir, 520, 10, 1.15, power)
        break
      case 'pudding_bomb': {
        const travel = Math.sqrt(dist2(p, t)) / 0.42
        shoot(r, p, evo ? 'royal_pudding' : 'pudding', dir, travel, evo ? 22 : 16, 0.42, power, evo)
        break
      }
      case 'macaron_boomerang':
        shoot(r, p, evo ? 'rainbow_macaron' : 'macaron', evo ? angle(p, nearest) + j * TAU / n : dir,
          495, evo ? 19 : 14, 1.65, power, evo)
        break
      case 'cotton_vortex':
        zone(r, t, evo ? 'dream_blackhole' : 'cotton_vortex', evo ? 165 : 110, 2.1, power, evo)
        break
    }
  }
}

function explode(r: Run, q: ProjectileEntity, power: number, hit: Hit) {
  const meteor = q.visual === 'strawberry_meteor'
  const radius = meteor ? 90 : q.evolved ? 124 : 84
  for (const e of r.targets) {
    if (dist2(q, e) <= (radius + e.radius) ** 2) hit(r, e, power)
  }
  if (meteor) {
    zone(r, q, 'meteor_impact', radius, 0.35, 0, true)
    for (let j = 0; j < 5; j++) shoot(r, q, 'strawberry', TAU * j / 5, 340, 8, 0.42, power * 0.2, true)
  } else {
    zone(r, q, 'caramel_puddle', radius, 2.4, power * 0.12, q.evolved)
    if (q.evolved) {
      zone(r, q, 'heal_nova', 145, 0.6, 0, true)
      if (dist2(q, r.s.player) < 145 ** 2) r.heal(3)
    }
  }
}

function advance(r: Run, q: ProjectileEntity, dt: number, hit: Hit) {
  const f = flights.get(q)
  if (!f || q.life <= 0) return
  const p = r.s.player
  const counter = q.visual === 'counter_star'
  const boomerang = q.visual === 'macaron' || q.visual === 'rainbow_macaron'
  const returning = boomerang && q.maxLife - q.life > 0.53
  if (returning || counter) {
    if (returning && dist2(p, q) <= 22 ** 2) { q.life = 0; return }
    const aim = returning ? p : r.s.boss ?? r.nearest(q, 2300)
    if (aim) {
      q.angle = angle(q, aim)
      q.vx = Math.cos(q.angle) * 570
      q.vy = Math.sin(q.angle) * 570
    }
  }
  q.x += q.vx * Math.min(dt, q.life)
  q.y += q.vy * Math.min(dt, q.life)
  q.life -= dt
  if (q.visual === 'pudding' || q.visual === 'royal_pudding' || q.visual === 'strawberry_meteor') {
    if (q.life <= 0) explode(r, q, f.power, hit)
    return
  }
  for (const e of r.targets) {
    if (e.hp <= 0 || dist2(q, e) > (q.radius + e.radius) ** 2) continue
    if (boomerang || f.interval || q.visual === 'dash_cream') {
      const hits = f.hits ??= new WeakMap()
      if ((hits.get(e) ?? 0) > r.s.elapsedSec) continue
      hits.set(e, r.s.elapsedSec + (f.interval ?? 0.23))
    } else q.life = 0
    hit(r, e, f.power, counter)
    if (q.life <= 0) break
  }
}

function updateFields(r: Run, dt: number, hit: Hit) {
  for (const z of r.s.zones) {
    z.life -= dt
    z.spinAngle += dt * 4
    const f = fields.get(z)
    if (!f?.power) continue
    f.tick -= dt
    for (const e of r.targets) {
      if (e.hp <= 0 || dist2(z, e) > (z.radius + e.radius) ** 2) continue
      if ('slowSec' in e) {
        e.slowSec = 0.42
        if (z.kind !== 'caramel_puddle') {
          const pull = 1 - Math.exp(-dt * (z.evolved ? 3.5 : 1.85))
          e.x += (z.x - e.x) * pull
          e.y += (z.y - e.y) * pull
          contain(e, e.radius)
        }
      }
      if (f.tick <= 0) hit(r, e, f.power)
    }
    if (f.tick <= 0) f.tick += 0.38
    if (z.kind === 'dream_blackhole') {
      for (const item of r.s.pickups) {
        if (item.kind !== 'chest' && dist2(item, z) <= z.radius ** 2) item.magnetized = true
      }
    }
  }
}

export function weapons(r: Run, dt: number, hit: Hit) {
  const s = r.s
  for (const arc of s.lightningArcs) arc.life -= dt
  for (const w of s.player.equippedWeapons) fire(r, w, dt, hit)
  const length = s.projectiles.length
  for (let i = 0; i < length; i++) {
    const q = s.projectiles[i]
    if (q.owner === 'player') advance(r, q, dt, hit)
  }
  updateFields(r, dt, hit)
  s.lightningArcs = s.lightningArcs.filter(a => a.life > 0)
  s.zones = s.zones.filter(z => z.life > 0)
}
