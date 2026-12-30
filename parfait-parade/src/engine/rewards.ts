import {
  CHARMS, CHARM_BY_ID, EVOLUTION_BY_ID, EVOLUTION_REQUIRED_CHARM_LEVEL,
  EVOLUTION_REQUIRED_WEAPON_LEVEL, MAX_CHARM_SLOTS, MAX_ITEM_LEVEL, MAX_WEAPON_SLOTS,
  SLOT_SYMBOLS, SLOT_WIN_ODDS, WEAPONS, WEAPON_BY_ID,
} from '../shared/catalog'
import type { ChestRewardItem, ChestRouletteState, DraftCard, PlayerSnapshot } from '../shared/types'
import { Run } from './state'
import { syncBuddies } from './weapons'

type Gear = Pick<PlayerSnapshot, 'equippedWeapons' | 'equippedCharms'>
type Upgrade = Pick<ChestRewardItem, 'weaponId' | 'charmId' | 'evolutionId'>

function options(gear: Gear) {
  const { equippedWeapons: weapons, equippedCharms: charms } = gear
  const cards: DraftCard[] = []
  for (const w of WEAPONS) {
    const item = weapons.find(i => i.id === w.id)
    const level = item?.level ?? 0
    const paired = charms.find(i => i.id === w.pairedCharm)
    if (!item?.evolved && level >= EVOLUTION_REQUIRED_WEAPON_LEVEL &&
        (paired?.level ?? 0) >= EVOLUTION_REQUIRED_CHARM_LEVEL) {
      const evo = EVOLUTION_BY_ID[w.evolutionId]
      cards.push({
        id: evo.id, kind: 'evolution', rarity: 'ssr', title: evo.name, description: evo.description,
        color: evo.color, icon: evo.icon, weaponId: w.id, evolutionId: evo.id,
        currentLevel: level, nextLevel: level, isNew: true,
        synergyLabel: w.name + ' × ' + CHARM_BY_ID[w.pairedCharm].name,
      })
    } else if (level < MAX_ITEM_LEVEL && (item || weapons.length < MAX_WEAPON_SLOTS)) {
      const def = item?.evolutionId ? EVOLUTION_BY_ID[item.evolutionId] : w
      cards.push({
        id: w.id, kind: 'weapon', rarity: level === 4 ? 'ssr' : paired || level >= 2 ? 'rare' : 'common',
        title: def.name, description: def.description, color: def.color, icon: def.icon, weaponId: w.id,
        currentLevel: level, nextLevel: level + 1, isNew: !item,
        synergyLabel: item?.evolved ? undefined : '進化ペア：' + CHARM_BY_ID[w.pairedCharm].name,
      })
    }
  }
  for (const c of CHARMS) {
    const item = charms.find(i => i.id === c.id)
    const level = item?.level ?? 0
    if (level >= MAX_ITEM_LEVEL || (!item && charms.length >= MAX_CHARM_SLOTS)) continue
    const paired = weapons.find(i => i.id === c.pairedWeapon)
    cards.push({
      id: c.id, kind: 'charm', rarity: level === 4 ? 'ssr' : paired ? 'rare' : 'common',
      title: c.name, description: c.description, icon: c.icon, color: c.color, charmId: c.id,
      currentLevel: level, nextLevel: level + 1, isNew: !item,
      synergyLabel: '進化ペア：' + WEAPON_BY_ID[c.pairedWeapon].name,
    })
  }
  return cards
}

function ranked(r: Run, gear: Gear) {
  const choices = options(gear).map(card => {
    if (card.kind === 'evolution') return { card, rank: 2 }
    let weight = 1
    if (!card.isNew) weight = card.kind === 'weapon' ? 2 : 1.3
    else if (card.rarity === 'rare') weight = 2.4
    else if (card.kind === 'weapon') weight = 1.6
    return { card, rank: r.rng.next() ** (1 / weight) }
  })
  return choices.sort((a, b) => b.rank - a.rank).map(x => x.card)
}

function upgrade(gear: Gear, item: Upgrade) {
  const { weaponId, charmId, evolutionId } = item
  if (weaponId) {
    const w = gear.equippedWeapons.find(i => i.id === weaponId)
    if (!w) gear.equippedWeapons.push({ id: weaponId, level: 1, evolved: false })
    else if (evolutionId) { w.evolved = true; w.evolutionId = evolutionId }
    else w.level = Math.min(MAX_ITEM_LEVEL, w.level + 1)
  } else if (charmId) {
    const c = gear.equippedCharms.find(i => i.id === charmId)
    if (!c) gear.equippedCharms.push({ id: charmId, level: 1 })
    else c.level = Math.min(MAX_ITEM_LEVEL, c.level + 1)
  }
}

function apply(r: Run, item: Upgrade) {
  const p = r.s.player
  upgrade(p, item)
  if (item.weaponId) r.cooldowns[item.weaponId] = 0
  if (item.evolutionId) {
    const { discoveredEvolutions: known, achievementProgress: progress } = r.save
    if (!known.includes(item.evolutionId)) known.push(item.evolutionId)
    progress.first_evolution = 1
    progress.evo_collector = known.length
    r.events.push({ type: 'evolution', evolutionId: item.evolutionId,
      name: EVOLUTION_BY_ID[item.evolutionId].name, x: p.x, y: p.y })
    r.persist()
  }
  r.refreshStats()
  syncBuddies(r, 0)
}

export function draft(r: Run, reroll = false) {
  const p = r.s.player
  if (!reroll) {
    p.level++
    p.xpToNext = 6 + (p.level - 1) * 4
    r.events.push({ type: 'levelup', level: p.level })
  }
  const choices = ranked(r, p)
  const cards = choices.slice(0, 3)
  if (reroll && choices.length > 3 && cards.every(c => r.s.activeDraft?.cards.some(old => c.id === old.id))) {
    if (cards[2].kind !== 'evolution') cards[2] = choices[3]
  }
  if (!cards.length) cards.push({
    id: 'treat', kind: 'treat', rarity: 'ssr', title: 'ごほうびパフェ',
    description: 'HPを30回復して、こんぺいとうコインを20枚ゲット！',
    color: '#ff9ec7', icon: '🍨', currentLevel: 0, nextLevel: 0, isNew: false,
  })
  if (choices.length > 0 && cards.length < 3) {
    cards.push({
      id: 'coin_treat', kind: 'treat', rarity: 'rare', title: 'こんぺいとうの小瓶',
      description: 'こんぺいとうコインを30枚ゲット！', color: '#ffca4b',
      icon: '🪙', currentLevel: 0, nextLevel: 0, isNew: false,
    })
    if (cards.length < 3) cards.push({
      id: 'heart_treat', kind: 'treat', rarity: 'rare', title: 'ハートのケーキ',
      description: 'HPを50回復して、こんぺいとうコインを10枚ゲット！', color: '#ff8fab',
      icon: '💖', currentLevel: 0, nextLevel: 0, isNew: false,
    })
  }
  r.s.activeDraft = { cards, rerollsLeft: choices.length > 3 ? r.rerolls : 0, levelReached: p.level }
  r.phase('levelup')
}

export function pick(r: Run, index: number) {
  const card = r.s.activeDraft?.cards[index]
  if (r.s.phase !== 'levelup' || !Number.isInteger(index) || !card) return
  if (card.kind !== 'treat') apply(r, card)
  else if (card.id === 'coin_treat') r.s.runCoins += 30
  else if (card.id === 'heart_treat') { r.heal(50); r.s.runCoins += 10 }
  else { r.heal(30); r.s.runCoins += 20 }
  r.phase('playing')
}

function jackpotRewards(r: Run, slotCount: 3 | 5) {
  const p = r.s.player
  const rewards: ChestRewardItem[] = []
  // Plan each slot against the preceding slots without granting anything before confirmation.
  const gear = {
    equippedWeapons: p.equippedWeapons.map(w => ({ ...w })),
    equippedCharms: p.equippedCharms.map(c => ({ ...c })),
  }
  let healed = false
  for (let i = 0; i < slotCount; i++) {
    const id = 'reward-' + r.nextId++
    const card = ranked(r, gear)[0]
    if (card && card.kind !== 'treat' && (i < 2 || card.kind === 'evolution' || r.rng.chance(0.75))) {
      const { kind, title, icon, color, weaponId, charmId, evolutionId } = card
      rewards.push({ id, kind, title, icon, color, weaponId, charmId, evolutionId,
        subtitle: evolutionId ? 'ミラクル進化！' : (card.isNew ? 'NEW ' : '') + 'Lv.' + card.nextLevel })
      upgrade(gear, card)
    } else if (!healed && p.hp < p.maxHp && r.rng.chance(0.55)) {
      rewards.push({ id, kind: 'heal', title: 'ふわふわハート', subtitle: 'HP +60',
        icon: '💖', color: '#ff8fab', amount: 60 })
      healed = true
    } else {
      const amount = r.rng.int(30, 60)
      rewards.push({ id, kind: 'coins', title: 'こんぺいとう', subtitle: '+' + amount + ' 枚',
        icon: '🪙', color: '#ffca4b', amount })
    }
  }
  return rewards
}

export function openChest(r: Run, boss = false, forced?: 'miss' | 3 | 5) {
  // Only this draw decides the outcome. Boss status affects the payout after a win.
  const won = forced === undefined ? r.rng.int(1, SLOT_WIN_ODDS) === 1 : forced !== 'miss'
  const isReach = won || r.rng.chance(0.35)
  const a = r.rng.pick(SLOT_SYMBOLS).id
  let reels: ChestRouletteState['reels']
  let slotCount: 0 | 3 | 5 = 0
  let rewards: ChestRewardItem[] = []
  let bonusCoins = 0
  if (won) {
    reels = [a, a, a]
    slotCount = forced === 5 ? 5 : forced === 3 ? 3 : (boss || r.rng.chance(0.45)) ? 5 : 3
    rewards = jackpotRewards(r, slotCount)
    bonusCoins = r.stageCoins((slotCount === 5 ? 280 : 150) + (boss ? 70 : 0))
    r.save.achievementProgress.jackpot_lucky = 1
    r.persist()
  } else {
    const b = r.rng.pick(SLOT_SYMBOLS.filter(symbol => symbol.id !== a)).id
    reels = isReach ? [a, a, b] : [a, b, r.rng.pick(SLOT_SYMBOLS).id]
  }
  r.s.activeChest = {
    won, isReach, reels, oddsDenominator: SLOT_WIN_ODDS, slotCount, rewards, bonusCoins, isJackpot: won,
  }
  r.events.push({ type: 'chest_open', won, slotCount, isJackpot: won })
  r.phase('chest')
}

export function confirm(r: Run) {
  const chest = r.s.activeChest
  if (r.s.phase !== 'chest' || !chest) return
  if (!chest.won) {
    r.phase('playing')
    return
  }
  for (const reward of chest.rewards) {
    if (reward.kind === 'coins') r.s.runCoins += reward.amount ?? 0
    else if (reward.kind === 'heal') r.heal(reward.amount ?? 0)
    else apply(r, reward)
  }
  r.s.runCoins += chest.bonusCoins
  r.phase('playing')
}
