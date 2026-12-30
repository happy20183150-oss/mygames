import type { AABB, EnterableBuildingId, GameEvent, GameSnapshot, HeistNodeSpec, HeistNodeState,
  InputState, MapId, NpcState, PlayerState, ToastTone, WeaponRuntimeState } from '../types/contracts';
import { CITY_LAYOUT, HOME_LAYOUT } from '../world/cityLayout';
import { distance, elevated, forward, hasClearPath, hasLineOfSight, inCone, offset, raycastAABB } from '../engine/physics';
import { eye } from '../engine/cameraRig';
import type { PoliceAI } from './policeAI';

export const nodeSpecs = new Map([...HOME_LAYOUT.heistNodes, ...CITY_LAYOUT.heistNodes].map(n => [n.id, n]));

export function makeNode(spec: HeistNodeSpec): HeistNodeState {
  const { id, pos, type, buildingId, value, label, requiresMask, requiresTool, itemCategory, feeRate } = spec;
  return { id, pos: { ...pos }, type, buildingId, value, label, requiresTool, requiresMask, status: 'ready',
    progress: 0, itemCategory, feeRate };
}

const cameraSpecs = new Map(CITY_LAYOUT.securityCameras.map(c => [c.id, c]));
const EXCHANGE_CHUNK = 10000;
const premiumCategories = new Set(['jewelry', 'art', 'electronics', 'bullion']);
const isFence = (type: HeistNodeSpec['type']) => type === 'fence' || type === 'fence_premium';
const isLaundry = (type: HeistNodeSpec['type']) => type === 'launder_fast' || type === 'launder_risky';
const dollars = (amount: number) => '$' + amount.toLocaleString('en-US');
const breakers: Record<string, EnterableBuildingId> = {
  breaker_bank: 'bank', breaker_jewelry: 'jewelry_store', breaker_gallery: 'art_gallery'
};

export function updateRank(stats: GameSnapshot['stats']) {
  const ranks = [
    [15000, '新人泥棒'], [60000, '街の強盗'], [180000, 'プロ・ハイスター'],
    [500000, '伝説の怪盗'], [Infinity, 'キング・オブ・ルーティベイ']
  ] as const;
  const [next, title] = ranks.find(([goal]) => stats.totalCleanEarned < goal)!;
  stats.rankTitle = title;
  stats.nextRankCash = next === Infinity ? null : next;
}

function sellBatch(p: PlayerState, premium: boolean, stats: GameSnapshot['stats']) {
  let count = 0, earned = 0;
  while (p.lootBag.length && earned < EXCHANGE_CHUNK) {
    const item = p.lootBag[0];
    const mult = premium && premiumCategories.has(item.category) ? 1.15 : 1;
    const sale = Math.round(item.value * mult);
    const remaining = EXCHANGE_CHUNK - earned;
    count++;
    if (sale <= remaining || item.value <= 1) {
      earned += sale;
      p.lootBag.shift();
      stats.itemsFenced++;
    } else {
      const deduct = Math.min(item.value - 1, Math.round(item.value * (remaining / sale)));
      item.weight = Math.max(1, Math.round(item.weight * (item.value - deduct) / item.value));
      item.value -= deduct;
      earned += remaining;
      break;
    }
  }
  p.lootValue = p.lootBag.reduce((sum, item) => sum + item.value, 0);
  p.lootWeight = p.lootBag.reduce((sum, item) => sum + item.weight, 0);
  p.dirtyCash += earned;
  return { count, earned };
}

export function toast(events: GameEvent[], message: string, tone: ToastTone = 'info') {
  events.push({ type: 'toast', tone, message });
}

export class HeistSystems {
  private wasHeld = false;
  private damagedStores = new Set<string>();
  constructor(private s: GameSnapshot, private boxes: readonly AABB[], private open: Set<string>,
              private police: PoliceAI, private events: GameEvent[]) {
    for (const b of boxes) {
      if (b.tag === 'glass' && b.dynamicId && open.has(b.dynamicId) && b.buildingId)
        this.damagedStores.add(b.buildingId);
    }
  }

  alertStore(buildingId: string) {
    this.damagedStores.add(buildingId);
    for (const n of this.s.npcs) {
      if (n.role === 'clerk' && n.alive && !n.tied && n.buildingId === buildingId) n.alerted = true;
    }
  }

  toggleMask() {
    const { player: p, npcs } = this.s;
    p.isMasked = !p.isMasked;
    this.events.push({ type: 'mask_toggle', isMasked: p.isMasked });
    toast(this.events, p.isMasked ? 'マスク装着！ 目撃者に注意' : 'マスクを外した');
    if (!p.isMasked) return;
    p.isCriminal = true;
    let witnessed = false;
    for (const n of npcs) {
      if (!n.alive || n.tied || n.suppressedRemaining > 0 || n.role === 'clerk' || !inCone(n.pos, n.yaw, p.pos, 22, 1.35) ||
          !hasLineOfSight(elevated(n.pos, 1.5), eye(p), this.boxes, this.open, 0, this.s.smokeClouds)) continue;
      n.alerted = witnessed = true;
    }
    if (witnessed) this.police.alert(1, 8);
  }

  private alarm(buildingId: EnterableBuildingId, reason: string) {
    if (this.s.alarms[buildingId]) return;
    this.s.alarms[buildingId] = true;
    this.events.push({ type: 'alarm_triggered', buildingId, reason });
    this.police.alert(buildingId === 'bank' ? 2 : 1, 18);
    toast(this.events, '警報発令！ ' + reason, 'danger');
  }

  tools(input: InputState, dt: number) {
    const { player: p, npcs, cameras, smokeClouds } = this.s;
    for (const c of cameras) c.powerOffRemaining = Math.max(0, c.powerOffRemaining - dt);
    for (const cloud of smokeClouds) cloud.remainingSec -= dt;
    this.s.smokeClouds = smokeClouds.filter(c => c.remainingSec > 1e-8);
    p.shoutCooldown = Math.max(0, p.shoutCooldown - dt);
    p.subduePrompt = null;
    if (input.suppressorTogglePressed && p.ownedTools.includes('suppressor'))
      p.suppressorAttached = !p.suppressorAttached;
    if (!p.inVehicleId && input.smokePressed && p.smokeCount > 0) {
      const dir = forward(p.yaw);
      const wall = raycastAABB(eye(p), dir, 4, this.boxes, this.open);
      const pos = offset(p.pos, dir, wall ? Math.max(0, wall.t - 0.1) : 4);
      p.smokeCount--;
      this.s.smokeClouds.push({ id: 'smoke_' + this.s.elapsedSec, pos, radius: 5.5, maxSec: 12, remainingSec: 12 });
      this.events.push({ type: 'smoke_deployed', pos });
    }
    const shout = !p.inVehicleId && input.shoutPressed && p.shoutCooldown <= 1e-8;
    let affectedCount = 0;
    const head = eye(p);
    for (const n of npcs) {
      if (!n.alive || n.tied || n.role === 'police') continue;
      n.suppressedRemaining = Math.max(0, n.suppressedRemaining - dt);
      const aimed = p.isAiming && p.equippedWeapon !== 'none' && inCone(p.pos, p.yaw, n.pos, 22, 0.35);
      if ((aimed || shout) && distance(p.pos, n.pos) <= 22 &&
          hasLineOfSight(head, elevated(n.pos, 1.52), this.boxes, this.open, 0, this.s.smokeClouds)) {
        n.suppressedRemaining = Math.max(n.suppressedRemaining, shout ? 14 : 6.5);
        if (shout) affectedCount++;
      }
      if (n.suppressedRemaining > 1e-8) {
        n.animState = 'hands_up';
        n.moveSpeedRatio = n.alarmProgress = 0;
        n.alerted = true;
      } else if (n.animState === 'hands_up') n.animState = 'idle';
    }
    if (shout) {
      p.shoutCooldown = 1.5;
      this.events.push({ type: 'shout', pos: { ...p.pos }, affectedCount });
    }
    if (p.inVehicleId) return;
    let tie: NpcState | undefined, behind: NpcState | undefined;
    for (const n of npcs) {
      if (!n.alive || n.tied || n.seatedInVehicleId) continue;
      const d = distance(p.pos, n.pos);
      if (d >= 2.6 || !hasClearPath(head, elevated(n.pos, 1.5), this.boxes, this.open)) continue;
      if (n.role !== 'police' && n.animState === 'hands_up' && p.zipTieCount > 0) {
        if (!tie || d < distance(p.pos, tie.pos)) tie = n;
      } else if (p.isCrouching && d < 2.2 && !n.alerted && !inCone(n.pos, n.yaw, p.pos, 3, Math.PI / 2)) {
        if (n.role === 'police' && (p.wantedLevel || npcs.some(other => other !== n && other.alive &&
          other.role === 'police' && distance(other.pos, n.pos) < 6))) continue;
        if (!behind || d < distance(p.pos, behind.pos)) behind = n;
      }
    }
    const target = tie ?? behind;
    if (!target) return;
    p.subduePrompt = tie ? '[T] 結束バンドで無音拘束' : '[T] 背後から無音制圧';
    if (!input.subduePressed) return;
    p.subduePrompt = null;
    target.moveSpeedRatio = target.alarmProgress = target.suppressedRemaining = 0;
    if (tie) {
      p.zipTieCount--;
      target.tied = true;
      target.animState = 'tied';
    } else {
      target.subdued = true;
      target.alive = false;
      target.hp = 0;
      target.animState = 'subdued';
      if (target.role === 'police') this.s.stats.copsDowned++;
    }
    this.events.push({ type: 'npc_subdued', pos: { ...target.pos }, method: tie ? 'zip_tie' : 'takedown' });
  }

  surveillance(dt: number) {
    const { player: p, cameras, npcs, nodes, elapsedSec } = this.s;
    let cameraSees = false;
    const head = eye(p);
    for (const c of cameras) {
      if (c.disabled || c.powerOffRemaining > 1e-8) { c.alertLevel = 0; continue; }
      const spec = cameraSpecs.get(c.id)!;
      c.currentYaw = spec.baseYaw + Math.sin(elapsedSec * spec.sweepSpeed) * spec.sweepHalfAngle;
      const visible = inCone(c.pos, c.currentYaw, p.pos, c.range, c.fovHalfAngle) &&
        hasLineOfSight(c.pos, head, this.boxes, this.open, 0, this.s.smokeClouds);
      cameraSees ||= visible;
      c.alertLevel = visible && p.isMasked ? Math.min(1, c.alertLevel + dt / 1.2) : 0;
      if (c.alertLevel >= 1 - 1e-8) this.alarm(c.buildingId, '監視カメラに発見された');
    }
    p.totalClerkCountInBuilding = p.suppressedClerkCount = 0;
    for (const n of npcs) {
      if (!n.alive || n.role !== 'clerk' || !n.buildingId) continue;
      const local = n.buildingId === p.activeBuildingId;
      if (local) p.totalClerkCountInBuilding++;
      if (n.tied || n.suppressedRemaining > 1e-8) {
        if (local) p.suppressedClerkCount++;
        n.animState = n.tied ? 'tied' : 'hands_up';
        n.alarmProgress = 0;
        continue;
      }
      const robbed = nodes.some(node => node.buildingId === n.buildingId && node.status === 'looted');
      n.alerted = robbed || this.damagedStores.has(n.buildingId) || (local && p.isMasked &&
        hasLineOfSight(elevated(n.pos, 1.52), head, this.boxes, this.open, 0, this.s.smokeClouds));
      if (n.alerted && !this.s.alarms[n.buildingId]) {
        n.animState = 'alarm_call';
        n.alarmProgress = Math.min(1, n.alarmProgress + dt / 5);
        if (n.alarmProgress >= 1 - 1e-8) this.alarm(n.buildingId, '店員が通報した');
      } else {
        n.animState = 'idle';
        n.alarmProgress = Math.max(0, n.alarmProgress - dt);
      }
    }
    return cameraSees;
  }

  private drill(node: HeistNodeState, dt: number) {
    const before = node.progress;
    const quiet = this.s.player.ownedTools.includes('quiet_drill');
    const duration = quiet ? 7 : nodeSpecs.get(node.id)!.durationSec;
    node.progress = Math.min(1, before + dt / duration);
    const pos = { ...node.pos };
    this.events.push({ type: 'drill_sparks', pos });
    if (before === 0 || Math.floor(before * duration) !== Math.floor(node.progress * duration))
      this.police.noise(pos, quiet ? 14 : 45, 5);
    if (!quiet && before < 0.55 && node.progress >= 0.55 - 1e-8) {
      node.progress = 0.55;
      node.status = 'jammed';
      this.events.push({ type: 'drill_jam', pos, nodeId: node.id });
      toast(this.events, 'ドリル停止！ [E] で詰まりを解消', 'warning');
    } else if (node.progress >= 1 - 1e-8) {
      node.status = 'looted';
      node.progress = 1;
      this.open.add(node.id);
      this.s.stats.buildingsHit.bank = true;
      this.events.push({ type: 'vault_open', pos, nodeId: node.id });
      toast(this.events, '大金庫が開いた！', 'success');
    }
  }

  private collect(node: HeistNodeState, spec: HeistNodeSpec) {
    const { player: p, stats } = this.s;
    const pos = { ...node.pos };
    node.progress = 0;
    node.status = 'ready';
    switch (spec.type) {
      case 'back_door':
        node.status = 'looted';
        node.progress = 1;
        this.open.add(node.id);
        this.events.push({ type: 'back_door_open', pos, nodeId: node.id });
        toast(this.events, '裏口の解錠に成功！', 'success');
        return;
      case 'laptop':
      case 'garage_bench':
        this.s.shopMode = spec.type === 'laptop' ? 'laptop' : 'garage';
        this.s.phase = 'shop';
        return;
      case 'breaker_box': {
        const buildingId = breakers[spec.id];
        for (const c of this.s.cameras) if (c.buildingId === buildingId) {
          c.powerOffRemaining = 45;
          c.alertLevel = 0;
        }
        this.events.push({ type: 'breaker_tripped', buildingId, pos, durationSec: 45 });
        return;
      }
      case 'launder_fast':
      case 'launder_risky': {
        const dirtySpent = Math.min(EXCHANGE_CHUNK, p.dirtyCash), feeRate = spec.feeRate ?? 0.15;
        const cleanGained = Math.floor(dirtySpent * (1 - feeRate));
        p.dirtyCash -= dirtySpent;
        p.cleanCash += cleanGained;
        stats.totalCleanEarned += cleanGained;
        updateRank(stats);
        this.events.push({ type: 'laundered', pos, dirtySpent, cleanGained, feeRate });
        toast(this.events, p.dirtyCash > 0
          ? '資金洗浄 +' + dollars(cleanGained) + ' (残り闇資金 ' + dollars(p.dirtyCash) + ')'
          : '全額洗浄完了！ +' + dollars(cleanGained), 'success');
        return;
      }
      case 'fence':
      case 'fence_premium': {
        const { count, earned } = sellBatch(p, spec.type === 'fence_premium', stats);
        this.events.push({ type: 'fence_sold', count, earned, pos });
        toast(this.events, p.lootValue > 0
          ? '故買屋に売却 +' + dollars(earned) + ' (残り盗品 ' + dollars(p.lootValue) + ')'
          : 'すべて売却完了！ 闇資金 +' + dollars(earned), 'success');
        return;
      }
    }
    const { id, itemName: name, value, weight, buildingId } = spec;
    if (spec.type === 'jewelry_case') this.events.push({ type: 'glass_shatter', pos });
    if (spec.type === 'safe' && !p.ownedTools.includes('lockpick')) this.police.noise(pos, 26, 10);
    p.lootBag.push({ nodeId: id, name, value, weight, category: spec.itemCategory! });
    p.lootValue += value;
    p.lootWeight += weight;
    p.isCriminal = true;
    if (buildingId) stats.buildingsHit[buildingId] = true;
    node.status = 'looted';
    node.progress = 1;
    this.events.push({ type: 'loot_grabbed', name, value, pos });
    toast(this.events, name + ' +$' + value.toLocaleString('en-US'), 'success');
  }

  private blocked(spec: HeistNodeSpec) {
    const p = this.s.player;
    if (spec.type === 'vault_door' && !p.ownedTools.includes('mini_drill') && !p.ownedTools.includes('quiet_drill'))
      return 'ミニドリルが必要 (隠れ家の闇市場PCで $2,800)';
    if (spec.requiresMask && !p.isMasked) return isFence(spec.type) || isLaundry(spec.type)
      ? '[M] マスクを装着しないと換金できない' : '[M] でマスクを装着';
    if (spec.weight + p.lootWeight > p.maxLootWeight) return 'バッグの容量不足！ 埠頭で売却しよう';
    if (isFence(spec.type) && !p.lootBag.length) return '売却できる戦利品がない';
    if (isLaundry(spec.type) && !p.dirtyCash) return '洗浄する資金がない';
  }

  interact(input: InputState, dt: number): MapId | null {
    const { player: p, nodes } = this.s;
    const pressed = input.interactPressed || (input.interactHeld && !this.wasHeld);
    this.wasHeld = input.interactHeld;
    let justJammed = false;
    this.s.activeInteraction = null;
    if (this.s.currentMap === 'home' && p.inVehicleId && p.pos.z > 6) return 'city';
    let best: HeistNodeState | undefined, nearest = Infinity;
    for (const node of nodes) {
      if (node.status === 'drilling') {
        this.drill(node, dt);
        justJammed = node.progress === 0.55;
      }
      if (node.status === 'looted') continue;
      const spec = nodeSpecs.get(node.id)!;
      const d = distance(node.pos, p.pos);
      if (d > spec.radius || (spec.buildingId && spec.buildingId !== p.activeBuildingId)) continue;
      if (node.type === 'extract_gate') {
        this.s.stats.heistsCompleted++;
        this.events.push({ type: 'extracted', pos: { ...p.pos }, laundered: 0, lootSold: 0 });
        return 'home';
      }
      if (d >= nearest || (p.inVehicleId && node.type !== 'depart_city')) continue;
      if (node.type === 'breaker_box' && p.activeBuildingId) continue;
      best = node;
      nearest = d;
    }
    for (const node of nodes) {
      if (node.status === 'active' && node !== best) {
        node.status = 'ready';
        node.progress = 0;
      }
    }
    if (!best) return null;
    const node = best, spec = nodeSpecs.get(node.id)!;
    const prompt = { nodeId: node.id, label: spec.label, progress: node.progress };
    const blockedReason = node.status === 'drilling' || node.status === 'jammed' ? undefined : this.blocked(spec);
    if (blockedReason) {
      if (node.status === 'active') { node.status = 'ready'; node.progress = 0; }
      this.s.activeInteraction = { ...prompt, progress: 0, hint: blockedReason, status: 'blocked', blockedReason };
      if (pressed) toast(this.events, blockedReason, 'warning');
      return null;
    }
    if (node.type === 'vault_door') {
      const jam = node.status === 'jammed';
      if ((pressed && !justJammed) || (input.interactHeld && node.status === 'ready')) {
        node.status = 'drilling';
      }
      const drilling = node.status === 'drilling';
      this.s.activeInteraction = { ...prompt, status: drilling ? 'progress' : jam ? 'jammed' : 'prompt',
        hint: drilling ? 'ドリル稼働中' : jam ? '[E] 詰まりを解消' : '[E] ドリル設置' };
      return null;
    }
    const hasLockpick = p.ownedTools.includes('lockpick');
    let duration = spec.durationSec;
    if (hasLockpick && spec.type === 'safe') duration = 3;
    if (hasLockpick && spec.type === 'back_door') duration = 3.8;
    if (pressed || (input.interactHeld && duration > 0)) {
      node.status = 'active';
      node.progress = duration ? node.progress + dt / duration : 1;
      if (node.progress >= 1 - 1e-8) {
        if (node.type === 'depart_city') return 'city';
        this.collect(node, spec);
        return null;
      }
    } else {
      node.status = 'ready';
      node.progress = 0;
    }
    let hint = duration ? '[E] 長押し ' + duration.toFixed(1) + '秒' : '[E] 使う';
    if (node.type === 'back_door') hint += hasLockpick ? ' (ロックピック)' : ' (素手でピッキング)';
    if (isFence(node.type) || isLaundry(node.type)) {
      hint += ' ' + dollars(EXCHANGE_CHUNK) + 'ずつ (残り ' + dollars(isFence(node.type) ? p.lootValue : p.dirtyCash) + ')';
    }
    this.s.activeInteraction = { ...prompt, progress: node.progress, status: node.progress ? 'progress' : 'prompt', hint };
    return null;
  }
}

const saveKey = 'rob-run.looty-bay.v2';
export interface SaveData { world: GameSnapshot; weapons: Record<'pistol' | 'smg', WeaponRuntimeState> }

export function saveGame(data: SaveData | null) {
  try {
    if (typeof localStorage === 'undefined') return false;
    if (data) localStorage.setItem(saveKey, JSON.stringify(data));
    else localStorage.removeItem(saveKey);
    return true;
  } catch { return false; }
}

export function readSave(): SaveData | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const data = JSON.parse(localStorage.getItem(saveKey) ?? 'null') as SaveData | null;
    if (!data) return null;
    const { world: s, weapons } = data;
    if (s.currentMap !== 'home' && s.currentMap !== 'city') return null;
    const layout = s.currentMap === 'home' ? HOME_LAYOUT : CITY_LAYOUT;
    // v2 saves predate storefront damage, rear doors and timed exchanges.
    if (s.brokenGlassIds === undefined) {
      s.brokenGlassIds = [];
      for (const spec of layout.heistNodes) {
        if (spec.type === 'back_door') s.nodes.push(makeNode(spec));
        if (isFence(spec.type) || isLaundry(spec.type)) {
          const node = s.nodes.find(n => n.id === spec.id);
          if (node) Object.assign(node, makeNode(spec));
        }
      }
    }
    if (!Array.isArray(s.brokenGlassIds) || s.brokenGlassIds.some(id =>
      !layout.enterableBuildings.some(b => b.walls.some(w => w.isGlass && w.glassId === id)))) return null;
    if (!Number.isFinite(s.player.pos.x) || !Number.isFinite(s.player.pos.z) || !Number.isFinite(s.player.cleanCash) ||
        !s.stats.buildingsHit || !Number.isFinite(s.stats.totalCleanEarned) ||
        ![0, 1, 2].includes(s.player.carTuning.engineTier) ||
        !weapons.smg || !weapons.pistol || !s.vehicles.some(v => v.kind === 'getaway') ||
        !Array.isArray(s.npcs) || !Array.isArray(s.smokeClouds) || !s.alarms || !s.camera || !Array.isArray(s.player.lootBag) ||
        s.npcs.some(n => n.seatedInVehicleId && !s.vehicles.some(v =>
          v.id === n.seatedInVehicleId && v.occupantDriverId === n.id)) ||
        !s.nodes.every(n => nodeSpecs.has(n.id)) || !s.cameras.every(c => cameraSpecs.has(c.id)) ||
        s.nodes.length !== layout.heistNodes.length || !layout.heistNodes.every(spec => s.nodes.some(n => n.id === spec.id)) ||
        s.cameras.length !== (s.currentMap === 'home' ? 0 : cameraSpecs.size)) return null;
    return data;
  } catch { return null; }
}
