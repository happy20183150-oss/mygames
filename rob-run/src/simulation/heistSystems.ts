import { newPoker } from './pokerEngine';
import { newBaccarat } from './baccaratEngine';
import { newGirlsBar } from './girlsBarEngine';
import { addCivilianTraffic, makeNpc, recordNotoriety } from './policeAI';
import { createInitialJuggler, lamps, type SpinClock } from './jugglerEngine';
import { CASINO_STATIONS, SHOP_CATALOG, type CasinoGameKind, type CasinoState, type JugglerState, type PlayingCard } from '../types/contracts';
import type { AABB, ContainerSlot, LootCategory, LootRarity, WeaponId, LootItem, EnterableBuildingId, GameEvent, GameSnapshot, HeistNodeSpec, HeistNodeState,
  InputState, MapId, NpcState, PlayerState, ToastTone, WeaponRuntimeState } from '../types/contracts';
import { CASINO_LAYOUT, CITY_LAYOUT, HOME_LAYOUT } from '../world/cityLayout';
import { distance, elevated, forward, hasClearPath, hasLineOfSight, inCone, offset, raycastAABB } from '../engine/physics';
import { eye } from '../engine/cameraRig';
import type { PoliceAI } from './policeAI';

export function newCasino(): CasinoState {
  return {
    jugglerMachines: CASINO_LAYOUT.jugglerMachines.map(createInitialJuggler), activeJugglerId: null,
    poker: newPoker(), baccarat: newBaccarat(),
    activeGame: 'slots', busy: false, playerAction: 'idle', playerActionTimer: 0, lastMessage: '', lastDelta: 0,
    slotsPhase: 'idle', slotsElapsedSec: 0, slotsBet: 0, slotsLeverPull: 0, slotsWinGlow: 0,
    slotsReelAngles: [0, 0, 0], slotsReelLocked: [true, true, true], slotsReels: ['🍒', '🍋', '🔔'], slotsSpinId: 0,
    roulettePhase: 'idle', rouletteElapsedSec: 0, rouletteBet: 0, rouletteBetType: null,
    rouletteWheelAngle: 0, rouletteBallAngle: 0, rouletteBallRadius: 1, rouletteBallHeight: 0.14,
    rouletteNumber: null, rouletteColor: null, rouletteSpinId: 0,
    bjPhase: 'idle', bjActive: false, bjBet: 0, bjDoubled: false, bjStatus: 'idle',
    bjDealerHoleHidden: true, bjHoleFlipProgress: 0, bjDealerReach: 0, bjDealerVisibleTotal: 0,
    bjPlayerHand: [], bjDealerHand: [], bjPlayerCardAnim: [], bjDealerCardAnim: [], bjPlayerTotal: 0, bjDealerTotal: 0
  };
}

export function enterCasinoStation(s: GameSnapshot, game: CasinoGameKind, machineId = s.casino.activeJugglerId) {
  const machine = game === 'juggler' ? s.casino.jugglerMachines.find(j => j.id === machineId) : undefined;
  if (game === 'juggler' && (!machine || machine.occupantNpcId)) return;
  s.player.activeJugglerId = s.casino.activeJugglerId = machine?.id ?? null;
  s.player.nearbyDolubakoMachineId = machine?.id ?? null;
  s.player.nearbyConfrontNpcId = null;
  const station = CASINO_STATIONS[game];
  s.phase = 'casino';
  if (s.casino.activeGame !== game) {
    s.casino.lastDelta = 0;
    s.casino.lastMessage = '';
    s.casino.playerAction = 'idle';
    s.casino.playerActionTimer = 0;
  }
  s.casino.activeGame = game;
  s.activeInteraction = null;
  Object.assign(s.player, {
    pos: { ...(machine?.seatPos ?? station.playerPos) }, yaw: machine?.seatYaw ?? station.playerYaw, pitch: -0.18, vel: { x: 0, y: 0, z: 0 }, grounded: true,
    isCrouching: false, isAiming: false, isFirstPersonAds: false, moveSpeedRatio: 0
  });
}

export const nodeSpecs = new Map([...CASINO_LAYOUT.heistNodes, ...HOME_LAYOUT.heistNodes, ...CITY_LAYOUT.heistNodes].map(n => [n.id, n]));

export function makeNode(spec: HeistNodeSpec): HeistNodeState {
  const { id, pos, type, buildingId, value, label, requiresMask, requiresTool, itemCategory, feeRate } = spec;
  return { id, pos: { ...pos }, type, buildingId, value, label, requiresTool, requiresMask, status: 'ready',
    progress: 0, itemCategory, feeRate };
}

const cameraSpecs = new Map(CITY_LAYOUT.securityCameras.map(c => [c.id, c]));
const EXCHANGE_CHUNK = 10000;
const premiumCategories = new Set(['jewelry', 'art', 'electronics', 'bullion']);
const isFence = (type: HeistNodeSpec['type']) => type === 'fence' || type === 'fence_premium';
const dollars = (amount: number) => '$' + amount.toLocaleString('en-US');
const breakers: Record<string, EnterableBuildingId> = {
  breaker_bank: 'bank', breaker_jewelry: 'jewelry_store', breaker_gallery: 'art_gallery'
};

export function updateRank(stats: GameSnapshot['stats']) {
  const ranks = [
    [15000, '新人泥棒'], [60000, '街の強盗'], [180000, 'プロ・ハイスター'],
    [500000, '伝説の怪盗'], [Infinity, 'キング・オブ・パームベイ']
  ] as const;
  const [next, title] = ranks.find(([goal]) => stats.totalCashEarned < goal)!;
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
  weighBag(p);
  p.cash += earned;
  stats.totalCashEarned += earned;
  updateRank(stats);
  return { count, earned };
}

export function weighBag(p: PlayerState) {
  p.lootValue = p.lootBag.reduce((sum, item) => sum + item.value, 0);
  p.lootWeight = p.lootBag.reduce((sum, item) => sum + item.weight, 0);
}

const revealSeconds: Record<LootRarity, number> = {
  common: 0.55, uncommon: 0.75, rare: 0.95, epic: 1.15, legendary: 1.35
};
const extras: Record<LootCategory, string[]> = {
  consumables: ['商品券', '限定コイン', '高級葉巻'],
  medical: ['消毒液', '栄養剤', '医療器具'],
  electronics: ['メモリカード', '小型SSD', '限定チップ'],
  jewelry: ['銀のピアス', '真珠のブローチ', 'ルビーの指輪'],
  art: ['図録', '署名入り素描', '限定リトグラフ'],
  bullion: ['銀貨ロール', '記念金貨', 'プラチナバー']
};
const rarities = Object.keys(revealSeconds) as LootRarity[];

function buildSlots(spec: HeistNodeSpec, visit: number): ContainerSlot[] {
  const category = spec.itemCategory!;
  const tier = CITY_LAYOUT.enterableBuildings.find(b => b.id === spec.buildingId)!.tier;
  const rank = Math.min(4, tier - 1 + (spec.type === 'safe' || spec.value >= 12000 ? 2 : spec.value >= 2600 ? 1 : 0));
  const count = spec.type === 'safe' ? 4 : tier === 1 ? 2 : 3;
  return Array.from({ length: count }, (_, i) => {
    const id = spec.id + ':' + visit + ':' + i;
    const share = i === 0 ? 1 : [0, 0.12, 0.18, 0.24][i];
    const item = { id, nodeId: spec.id, category, name: i ? extras[category][i-1] : spec.itemName,
      rarity: rarities[i === 0 ? rank : Math.max(0, rank - count + i)],
      weight: Math.max(1, Math.round(spec.weight * share)), value: Math.round(spec.value * share) };
    return { item, slotId: id, revealed: false, taken: false, revealProgress: 0 };
  });
}

export function toast(events: GameEvent[], message: string, tone: ToastTone = 'info') {
  events.push({ type: 'toast', tone, message });
}

export class HeistSystems {
  private wasHeld = false;
  private damagedStores = new Set<string>();
  constructor(private s: GameSnapshot, private boxes: readonly AABB[], private open: Set<string>,
              private police: PoliceAI, private events: GameEvent[],
              readonly containers = new Map<string, ContainerSlot[]>()) {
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
    if (!p.isMasked || this.s.currentMap !== 'city') return;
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
    if (this.s.phase === 'looting') return;
    if (!p.inVehicleId && input.smokePressed && p.smokeCount > 0) {
      const dir = forward(p.yaw);
      const wall = raycastAABB(eye(p), dir, 4, this.boxes, this.open);
      const pos = offset(p.pos, dir, wall ? Math.max(0, wall.t - 0.1) : 4);
      p.smokeCount--;
      this.s.smokeClouds.push({ id: 'smoke_' + this.s.elapsedSec, pos, radius: 5.5, maxSec: 12, remainingSec: 12 });
      this.events.push({ type: 'smoke_deployed', pos });
    }
    if (this.s.currentMap !== 'city') return;
    const shout = !p.inVehicleId && input.shoutPressed && p.shoutCooldown <= 1e-8;
    let affectedCount = 0;
    const head = eye(p);
    for (const n of npcs) {
      if (!n.alive || n.tied || n.seatedInVehicleId || n.role === 'police') continue;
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
      if (target.role === 'police') {
        this.s.stats.copsDowned++;
        recordNotoriety(p, 20);
      }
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
      const robbed = nodes.some(node => node.buildingId === n.buildingId && (node.status === 'looted' || this.containers.has(node.id)));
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
      case 'girls_bar_seat':
        this.s.girlsBar = newGirlsBar(this.s.girlsBar, this.s.time.dayCount);
        this.s.phase = 'girls_bar';
        return;
      case 'wanted_board': {
        const listed = p.isWantedCriminal;
        this.s.wantedBoard = {
          visible: true, playerListed: listed,
          bountyAmount: listed ? 25000 + p.notorietyScore * 450 + stats.copsDowned * 5000 : 0,
          charges: listed ? ['公務執行妨害', '警察の追跡からの逃走', ...(stats.copsDowned ? ['警察官傷害'] : []),
            ...(Object.values(stats.buildingsHit).some(Boolean) ? ['建造物侵入・窃盗'] : [])] : [],
          sightingsCount: listed ? p.policeSightings : 0,
          otherFugitives: [
            { name: 'ビクター・リオス', bounty: 48000, crime: 'パーム湾埠頭の貨物強奪' },
            { name: 'エレナ・クルーズ', bounty: 32000, crime: '宝飾店連続窃盗・盗品売買' },
            { name: 'マーカス・リード', bounty: 75000, crime: 'パームベイ銀行武装強盗' }
          ]
        };
        this.s.phase = 'wanted_board';
        return;
      }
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
      case 'home_stash':
      case 'home_safe':
      case 'home_bed':
        this.s.inventoryHomeAccess = true;
        this.s.phase = 'inventory';
        return;
      case 'home_jukebox':
        p.jukeboxPlaying = !p.jukeboxPlaying;
        toast(this.events, p.jukeboxPlaying ? 'ジュークボックス再生中' : '再生停止');
        return;
      case 'home_bar':
        p.barBuffRemainingSec = 300;
        p.stamina = p.maxStamina = 125;
        toast(this.events, 'スタミナ +25%（5分間）', 'success');
        return;
      case 'casino_juggler':
        enterCasinoStation(this.s, 'juggler', node.id);
        return;
      case 'casino_slots':
      case 'casino_blackjack':
      case 'casino_poker':
      case 'casino_baccarat':
      case 'casino_roulette':
        enterCasinoStation(this.s, spec.type.slice(7) as CasinoGameKind);
        return;
      case 'casino_medal_counter':
      case 'casino_prize_exchange':
      case 'tuc_exchange':
      case 'casino_settlement':
        this.s.exchangeMode = spec.type === 'casino_settlement' ? 'ic_settlement' :
          spec.type === 'casino_medal_counter' ? 'casino_medal_counter' :
          spec.type === 'casino_prize_exchange' ? 'casino_prize' : 'tuc_cash';
        this.s.phase = spec.type === 'casino_settlement' ? 'settlement' : 'exchange';
        return;
      case 'fence':
      case 'fence_premium': {
        const { count, earned } = sellBatch(p, spec.type === 'fence_premium', stats);
        this.events.push({ type: 'fence_sold', count, earned, pos });
        toast(this.events, p.lootValue > 0
          ? '故買屋に売却 +' + dollars(earned) + ' (残り盗品 ' + dollars(p.lootValue) + ')'
          : 'すべて売却完了！ +' + dollars(earned), 'success');
        return;
      }
    }
    if (!spec.itemCategory) return;
    let slots = this.containers.get(node.id);
    if (!slots) {
      slots = buildSlots(spec, this.s.elapsedSec);
      this.containers.set(node.id, slots);
      if (spec.type === 'jewelry_case') this.events.push({ type: 'glass_shatter', pos });
      if (spec.type === 'safe' && !p.ownedTools.includes('lockpick')) this.police.noise(pos, 26, 10);
    }
    p.isCriminal = true;
    p.moveSpeedRatio = 0;
    const activeSlotIndex = slots.findIndex(slot => !slot.revealed);
    this.s.activeContainer = { nodeId: node.id, label: spec.label, slots, activeSlotIndex, allRevealed: activeSlotIndex < 0 };
    this.s.phase = 'looting';
  }

  search(dt: number) {
    for (const node of this.s.nodes) if (node.status === 'drilling') this.drill(node, dt);
    const c = this.s.activeContainer;
    if (!c || c.allRevealed) return;
    const slot = c.slots[c.activeSlotIndex];
    slot.revealProgress += dt / revealSeconds[slot.item.rarity];
    if (slot.revealProgress < 1 - 1e-8) return;
    slot.revealProgress = 1;
    slot.revealed = true;
    this.events.push({ type: 'loot_revealed', pos: { ...nodeSpecs.get(c.nodeId)!.pos }, item: { ...slot.item } });
    c.activeSlotIndex = c.slots.findIndex(s => !s.revealed);
    c.allRevealed = c.activeSlotIndex < 0;
  }

  take(slotId?: string) {
    const { activeContainer: c, player: p, stats } = this.s;
    if (!c || this.s.phase !== 'looting') return;
    const node = this.s.nodes.find(n => n.id === c.nodeId)!;
    let full = false;
    for (const slot of c.slots) {
      if (slot.taken || !slot.revealed || (slotId !== undefined && slot.slotId !== slotId)) continue;
      const { name, weight, value } = slot.item;
      if (p.lootWeight + weight > p.maxLootWeight) { full = true; continue; }
      slot.taken = true;
      p.lootBag.push({ ...slot.item });
      weighBag(p);
      if (this.s.currentMap === 'city') recordNotoriety(p, 2);
      if (node.buildingId) stats.buildingsHit[node.buildingId] = true;
      this.events.push({ type: 'loot_grabbed', name, value, pos: { ...node.pos } });
    }
    if (full) toast(this.events, 'バッグの容量不足！', 'warning');
    if (c.slots.every(s => s.taken)) {
      node.status = 'looted';
      node.progress = 1;
      this.close();
    }
  }

  close() {
    if (this.s.phase !== 'looting') return;
    this.s.activeContainer = null;
    this.s.phase = 'playing';
    this.wasHeld = false;
  }

  private blocked(spec: HeistNodeSpec) {
    const p = this.s.player;
    if (spec.type === 'vault_door' && !p.ownedTools.includes('mini_drill') && !p.ownedTools.includes('quiet_drill'))
      return 'ミニドリルが必要 (隠れ家の闇市場PCで $2,800)';
    if (spec.requiresMask && !p.isMasked) return isFence(spec.type)
      ? '[M] マスクを装着しないと換金できない' : '[M] でマスクを装着';
    if (this.s.raid.active && !spec.itemCategory) return '襲撃中は使用できません';
    if (spec.type === 'home_safe' && !p.hasHomeSafe) return 'おうち金庫を購入しよう';
    if ((spec.type === 'home_bar' || spec.type === 'home_jukebox') && !p.upgrades.includes(spec.type))
      return '闇市場PCで購入しよう';
    if (isFence(spec.type) && !p.lootBag.length) return '売却できる戦利品がない';
  }

  interact(input: InputState, dt: number): MapId | null {
    const { player: p, nodes } = this.s;
    const pressed = input.interactPressed || (input.interactHeld && !this.wasHeld);
    this.wasHeld = input.interactHeld;
    let justJammed = false;
    this.s.activeInteraction = null;
    if (this.s.currentMap === 'home' && p.inVehicleId && !this.s.raid.active && p.pos.z > 6) return 'city';
    if (this.s.currentMap === 'casino' && !p.activeBrawlNpcId && p.pos.z >= 23.4 && Math.abs(p.pos.x) <= 4.5) return 'city';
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
        this.events.push({ type: 'extracted', pos: { ...p.pos }, cashCarried: p.cash, lootCount: p.lootBag.length });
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
    if (this.s.currentMap === 'city') {
      p.nearbyConfrontNpcId = null;
      if (p.activeBrawlNpcId) return null;
      const npc = !p.inVehicleId && this.s.npcs.filter(n => n.role === 'civilian' && n.alive &&
        !n.seatedInVehicleId && !n.tied && !n.brawlActive && n.suppressedRemaining <= 0 && n.animState !== 'seated' &&
        distance(n.pos, p.pos) < Math.min(2.3, nearest) &&
        hasClearPath(eye(p), elevated(n.pos, 1.4), this.boxes, this.open))
        .sort((a, b) => distance(a.pos, p.pos) - distance(b.pos, p.pos))[0];
      if (npc) {
        p.nearbyConfrontNpcId = npc.id;
        if (pressed) {
          this.s.phase = 'confront';
          this.s.activeConfrontation = { npcId: npc.id, npcName: npc.displayName, archetype: npc.archetype,
            context: 'street', machineId: null, message: '「何か用ですか？」', persuasionDebuffed: false,
            bribeAvailable: false, persuadeAvailable: false };
        } else this.s.activeInteraction = { nodeId: npc.id, label: npc.displayName, hint: '[E] 絡む', progress: 0, status: 'prompt' };
        return null;
      }
    }
    if (this.s.currentMap === 'casino') {
      p.nearbyDolubakoMachineId = best?.type === 'casino_juggler' ? best.id : null;
      const seatedId = this.s.casino.jugglerMachines.find(j => j.id === best?.id)?.occupantNpcId;
      const npc = this.s.npcs.filter(n => n.alive && !n.brawlActive &&
        (n.id === seatedId || ((n.stolenMedals || n.occupiedJugglerId) && distance(n.pos, p.pos) <= Math.min(2.1, nearest))))
        .sort((a,b) => distance(a.pos,p.pos) - distance(b.pos,p.pos))[0];
      p.nearbyConfrontNpcId = npc?.id ?? null;
      if (p.activeBrawlNpcId) return null;
      if (npc) {
        const thief = !!npc.stolenMedals;
        if (pressed) {
          this.s.phase = 'confront';
          this.s.activeConfrontation = { npcId: npc.id, npcName: npc.displayName, archetype: npc.archetype,
            machineId: npc.occupiedJugglerId, context: thief ? 'casino_thief' : 'casino_seat',
            message: thief ? 'メダルを取り返すか？' : 'この台を譲ってもらうか？',
            persuasionDebuffed: this.s.time.dayCount <= p.persuasionDebuffUntilDay,
            bribeAvailable: !thief, persuadeAvailable: !thief };
        } else this.s.activeInteraction = { nodeId: npc.id, label: npc.displayName,
          hint: thief ? '[E] メダルを取り返す' : '[E] 話しかける', progress: 0, status: 'prompt' };
        return null;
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
    if (spec.type === 'safe') duration = this.containers.has(spec.id) ? 0 : hasLockpick ? 3 : 8;
    if (hasLockpick && spec.type === 'back_door') duration = 3.8;
    if (pressed || (input.interactHeld && duration > 0)) {
      node.status = 'active';
      node.progress = duration ? node.progress + dt / duration : 1;
      if (node.progress >= 1 - 1e-8) {
        if (node.type === 'depart_city' || node.type === 'exit_casino_city') return 'city';
        if (node.type === 'home_to_casino' || node.type === 'enter_casino') return 'casino';
        if (node.type === 'exit_casino_home') return 'home';
        this.collect(node, spec);
        return null;
      }
    } else {
      node.status = 'ready';
      node.progress = 0;
    }
    let hint = duration ? '[E] 長押し ' + duration.toFixed(1) + '秒' : '[E] 使う';
    if (node.type === 'back_door') hint += hasLockpick ? ' (ロックピック)' : ' (素手でピッキング)';
    if (isFence(node.type)) {
      hint += ' ' + dollars(EXCHANGE_CHUNK) + 'ずつ (残り ' + dollars(p.lootValue) + ')';
    }
    this.s.activeInteraction = { ...prompt, progress: node.progress, status: node.progress ? 'progress' : 'prompt', hint };
    return null;
  }
}

const saveKey = 'rob-run.looty-bay.v4';
export interface RaidRuntime {
  paths: Record<string, { stage: number; cooldown: number }>;
  carrier: string | null;
  stolenItem: LootItem | null;
  escapedCash: number;
  escaped: boolean;
  turretDelay: number;
  wakeHour: number | null;
}
export interface SaveData {
  world: GameSnapshot;
  drinkCounts?: Record<keyof GameSnapshot['girlsBar']['girls'], number>;
  heliRespawnAt?: number;
  nextSighting?: number;
  bjDealDelay?: number;
  spinClocks?: [string, SpinClock][];
  pokerDeck?: PlayingCard[];
  baccaratShoe?: PlayingCard[];
  casinoGuests?: NpcState[];
  weapons: Record<Exclude<WeaponId, 'none'>, WeaponRuntimeState>;
  containers: [string, ContainerSlot[]][];
  raidRuntime: RaidRuntime;
}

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
    const p = s.player;
    const layout = s.currentMap === 'home' ? HOME_LAYOUT : s.currentMap === 'city' ? CITY_LAYOUT :
      s.currentMap === 'casino' ? CASINO_LAYOUT : null;
    if (!layout || !s.time || !s.raid || !s.casino || !data.raidRuntime?.paths ||
        !Number.isFinite(s.time.hour) || s.time.hour < 0 || s.time.hour >= 24 ||
        !Number.isInteger(s.time.dayCount) || s.time.dayCount < 1 ||
        !Number.isFinite(s.elapsedSec) || !Number.isFinite(s.stats.totalCashEarned) ||
        !s.stats.buildingsHit || !s.alarms || !s.camera || !p.vel ||
        (s.raid.active && s.currentMap !== 'home') || (s.casino.bjActive && s.currentMap !== 'casino') ||
        !Array.isArray(s.casino.bjDealerHand) || !Array.isArray(s.casino.bjPlayerHand) ||
        !Array.isArray(s.casino.slotsReels) || s.casino.slotsReels.length !== 3 ||
        ![p.pos.x,p.pos.y,p.pos.z,p.cash,p.vaultCash,p.hp,s.raid.barricadeHp].every(Number.isFinite) ||
        p.cash < 0 || p.vaultCash < 0 || ![0,1,2].includes(p.carTuning.engineTier) ||
        ![p.ownedTools,p.ownedWeapons,p.ownedBusinesses,p.upgrades,p.lootBag,p.homeStash,
          s.smokeClouds,s.vehicles,s.npcs,s.nodes,s.cameras,s.brokenGlassIds,data.containers].every(Array.isArray))
      return null;
    const oldCity = s.currentMap === 'city' && !s.girlsBar;
    const bar = newGirlsBar(s.girlsBar, s.time.dayCount);
    if (s.girlsBar?.endingMessage) {
      bar.lastEnding = s.girlsBar.lastEnding;
      bar.endingMessage = s.girlsBar.endingMessage;
    }
    s.girlsBar = bar;
    s.wantedBoard = null;
    s.helicopter ??= null;
    s.alarms.girls_bar ??= false;
    s.stats.buildingsHit.girls_bar ??= false;
    p.garageTier ??= p.upgrades.includes('garage_expand_2') ? 2 : p.upgrades.includes('garage_expand_1') ? 1 : 0;
    p.storedVehicles ??= [];
    p.policeSightings ??= 0;
    p.notorietyScore ??= 0;
    p.isWantedCriminal ??= false;
    if (![p.policeSightings, p.notorietyScore].every(n => Number.isSafeInteger(n) && n >= 0) ||
        typeof p.isWantedCriminal !== 'boolean') return null;
    recordNotoriety(p, 0);
    if (![0,1,2].includes(p.garageTier) || !Array.isArray(p.storedVehicles) ||
        p.storedVehicles.some((v,i,all) => !['civilian','motorcycle'].includes(v.kind) || !Number.isInteger(v.colorHex) ||
          !HOME_LAYOUT.garageBays.some(b => b.bayIndex === v.bayIndex && b.bayIndex > 0 && b.minTier <= p.garageTier) ||
          all.findIndex(other => other.bayIndex === v.bayIndex) !== i)) return null;
    if (oldCity) {
      for (const spec of CITY_LAYOUT.heistNodes) {
        if ((spec.type === 'girls_bar_seat' || spec.type === 'wanted_board') && !s.nodes.some(n => n.id === spec.id))
          s.nodes.push(makeNode(spec));
      }
      for (const spec of CITY_LAYOUT.npcSpawns) if (spec.role === 'cast' && !s.npcs.some(n => n.id === spec.id))
        s.npcs.push(makeNpc(spec, s.npcs.length));
      addCivilianTraffic(s.vehicles, s.npcs);
    }
    // The old hall used one cabinet and different station and exit coordinates.
    const legacy = !Array.isArray(s.casino.jugglerMachines);
    if (legacy && s.currentMap === 'casino') {
      s.nodes = CASINO_LAYOUT.heistNodes.map(makeNode);
      s.npcs = CASINO_LAYOUT.npcSpawns.map(makeNpc);
    }
    if (s.currentMap === 'casino' && !s.nodes.some(n => n.id === 'casino_medal_counter')) {
      s.nodes.push(makeNode(nodeSpecs.get('casino_medal_counter')!));
      const prize = s.nodes.find(n => n.id === 'casino_prize_exchange');
      if (prize) prize.label = nodeSpecs.get(prize.id)!.label;
    }
    if (legacy && s.currentMap === 'city' && !s.nodes.some(n => n.id === 'tuc_exchange'))
      s.nodes.push(makeNode(nodeSpecs.get('tuc_exchange')!));
    s.npcs = s.npcs.filter(n => s.currentMap !== 'casino' || n.role !== 'police').map((n,i) => {
      if (n.archetype) return n;
      const base = makeNpc(n, i);
      if (n.role === 'civilian') {
        n.hp = Math.round(n.hp / n.maxHp * base.maxHp);
        n.maxHp = base.maxHp;
      }
      return { ...base, ...n };
    });
    Object.assign(p, { medals: { 20: p.medals?.[20] ?? 0, 100: p.medals?.[100] ?? 0, 500: p.medals?.[500] ?? 0 },
      dolubakoItems: p.dolubakoItems ?? [], jugglerReceipts: p.jugglerReceipts ?? [],
      goldPrizesLarge: p.goldPrizesLarge ?? 0, goldPrizesMedium: p.goldPrizesMedium ?? 0, goldPrizesSmall: p.goldPrizesSmall ?? 0,
      icCardBalance: p.icCardBalance ?? 0, persuasionDebuffUntilDay: p.persuasionDebuffUntilDay ?? 0,
      meleeAnim: p.meleeAnim ?? 'none', meleeAnimTimer: p.meleeAnimTimer ?? 0,
      activeBrawlNpcId: p.activeBrawlNpcId ?? null, activeBrawlOrigin: p.activeBrawlOrigin ?? 'none',
      activeBrawlBribeAmount: p.activeBrawlBribeAmount ?? 0, activeJugglerId: p.activeJugglerId ?? null,
      nearbyDolubakoMachineId: null, nearbyConfrontNpcId: null });
    s.exchangeMode = s.activeConfrontation = null;
    const validItem = (item: LootItem) => typeof item.id === 'string' && Object.hasOwn(revealSeconds, item.rarity) &&
      Number.isFinite(item.value) && item.value > 0 && Number.isFinite(item.weight) && item.weight > 0;
    const validMedals = (item: PlayerState['dolubakoItems'][number]) =>
      typeof item.id === 'string' && item.id.length > 0 && [20,100,500].includes(item.denom) &&
      Number.isSafeInteger(item.medals) && item.medals > 0 && Number.isSafeInteger(item.medals * item.denom);
    if (!Array.isArray(p.dolubakoItems) || !p.dolubakoItems.every(validMedals) ||
        !Array.isArray(p.jugglerReceipts) || !p.jugglerReceipts.every(r => validMedals(r) &&
          r.value === r.medals * r.denom && Number.isSafeInteger(r.issuedDay) && r.issuedDay > 0) ||
        ![p.goldPrizesLarge, p.goldPrizesMedium, p.goldPrizesSmall, ...Object.values(p.medals)]
          .every(n => Number.isSafeInteger(n) && n >= 0) ||
        p.ownedWeapons.some(id => !Object.hasOwn(weapons, id)) ||
        (p.equippedWeapon !== 'none' && !p.ownedWeapons.includes(p.equippedWeapon)) ||
        p.ownedBusinesses.some(id => !SHOP_CATALOG.some(item => item.category === 'business' && item.id === id)) ||
        (p.inVehicleId && !s.vehicles.some(v => ['getaway','motorcycle','civilian'].includes(v.kind) && v.id === p.inVehicleId && v.driver === 'player')) ||
        s.smokeClouds.some(cloud => !cloud.pos || !Number.isFinite(cloud.remainingSec)) ||
        s.npcs.some(n => {
          if (n.role !== 'raider') return false;
          const path = data.raidRuntime.paths[n.id];
          return !s.raid.active || !path || !Number.isInteger(path.stage) || path.stage < 0 || path.stage > 7 ||
            !Number.isFinite(path.cooldown);
        }) ||
        ![...p.lootBag, ...p.homeStash].every(validItem) ||
        data.containers.some(([id, slots]) => !nodeSpecs.get(id)?.itemCategory || !Array.isArray(slots) ||
          slots.length < 2 || slots.length > 4 || slots.some(slot => !validItem(slot.item) ||
            slot.item.nodeId !== id || !Number.isFinite(slot.revealProgress))) ||
        !(['pistol','smg','shotgun','rifle'] as const).every(id => weapons[id]?.id === id &&
          Number.isFinite(weapons[id].magAmmo) && Number.isFinite(weapons[id].reserveAmmo)) ||
        s.brokenGlassIds.some(id => !layout.enterableBuildings.some(b => b.walls.some(w => w.isGlass && w.glassId === id))) ||
        (s.currentMap !== 'casino' && !s.vehicles.some(v => v.kind === 'getaway')) ||
        s.vehicles.some(v => !v.pos || !v.tuning) ||
        s.npcs.some(n => !n.pos || (n.seatedInVehicleId && !s.vehicles.some(v =>
          v.id === n.seatedInVehicleId && v.occupantDriverId === n.id))) ||
        s.nodes.length !== layout.heistNodes.length || !layout.heistNodes.every(spec =>
          s.nodes.some(n => n.id === spec.id && n.type === spec.type && n.pos)) ||
        !s.cameras.every(c => cameraSpecs.has(c.id) && c.pos) ||
        s.cameras.length !== (s.currentMap === 'city' ? cameraSpecs.size : 0)) return null;
    // Original v4 hands were already dealt. Keep the wager and resume at the player's decision.
    const { juggler: prior, ...old } = s.casino as CasinoState & { juggler?: JugglerState };
    const c = s.casino = { ...newCasino(), ...old };
    if (legacy && prior) {
      const j = c.jugglerMachines.find(m => m.denom === prior.coinValue) ?? c.jugglerMachines[3];
      Object.assign(j.dataLamp, { totalGames: prior.totalGames, currentGames: prior.gamesSinceBonus,
        bbCount: prior.bigCount, rbCount: prior.regCount, pekaCount: prior.bigCount + prior.regCount });
      Object.assign(j, { pendingBonus: prior.pendingBonus, activeBonus: prior.activeBonus, gogoLit: prior.gogoLit,
        bonusMedalsRemaining: prior.bonusMedalsRemaining, bonusMedalsWon: prior.bonusMedalsWon,
        bonusCountDisplay: prior.bonusMedalsWon });
      if (c.activeGame === 'juggler') {
        // Return the old prepaid cash wager once. A free replay carries no cash value.
        if (!prior.isReplayBet && (prior.phase === 'ready' || prior.phase === 'spinning'))
          p.cash += (prior.activeBonus ? 2 : prior.betMedals) * j.denom;
        if (prior.isReplayBet) { j.isReplayBet = true; j.betMedals = prior.betMedals || 3; }
        c.busy = false;
        if (s.currentMap === 'casino' && s.phase === 'casino') c.activeJugglerId = p.activeJugglerId = j.id;
      }
    }
    if (c.jugglerMachines.length !== CASINO_LAYOUT.jugglerMachines.length) return null;
    for (const spec of CASINO_LAYOUT.jugglerMachines) {
      const j = c.jugglerMachines.find(m => m.id === spec.id);
      if (!j || j.denom !== spec.denom || !j.dataLamp || !j.statusLamps ||
          ![j.reelAngles,j.reelSpinning,j.reelStoppedIndex,j.reelSlipFrames,j.buttonPress].every(a => Array.isArray(a) && a.length === 3) ||
          !j.reelAngles.every(Number.isFinite) || j.credit > 50 ||
          ![j.credit,j.trayMedals,j.dolubakoMedals,j.icCardBalance,j.payoutRemaining].every(v => Number.isSafeInteger(v) && v >= 0)) return null;
      Reflect.deleteProperty(j, 'setting');
      lamps(j);
    }
    if (!old.bjPhase && c.bjActive) {
      c.activeGame = 'blackjack';
      c.bjPhase = 'player_turn';
    }
    if (!old.bjPlayerCardAnim) c.bjPlayerCardAnim = c.bjPlayerHand.map(() => 1);
    if (!old.bjDealerCardAnim) c.bjDealerCardAnim = c.bjDealerHand.map(() => 1);
    if (!old.bjPhase && c.bjDealerHand.length) {
      c.bjDealerHoleHidden = c.bjActive;
      c.bjHoleFlipProgress = c.bjActive ? 0 : 1;
      c.bjDealerVisibleTotal = c.bjActive ? c.bjDealerHand[0].value : c.bjDealerTotal;
    }
    weighBag(p);
    return data;
  } catch { return null; }
}
