import { PROVISIONAL_CONFIG, ROLE_LABELS, GROWTH_FOCUS_DEFS } from '../shared/config';
import type {
  ActionResult,
  CareerStage,
  GameState,
  GrowthFocus,
  StaffAssignment,
  StaffCandidate,
  StaffMember,
  StaffRole,
  StaffStats,
} from '../shared/types';
import { requireCash, spend } from './ledger';
import { getTile, isWalkable } from './pathfinding';
import { chance, makeId, pick, randomInt } from './rng';
import { clamp, fail, highlight, notify, ok } from './util';

export const MAX_STAFF = 12;
const CANDIDATE_POOL_SIZE = 4;
const STAT_KEYS: ReadonlyArray<keyof StaffStats> = [
  'combat',
  'craft',
  'appraise',
  'logistics',
  'commerce',
  'agronomy',
];

const ROLE_STAT: Record<StaffRole, keyof StaffStats> = {
  defender: 'combat',
  artisan: 'craft',
  manager: 'logistics',
  hauler: 'logistics',
  farmer: 'agronomy',
  clerk: 'commerce',
};

const FOCUS_STAT: Record<GrowthFocus, keyof StaffStats> = {
  ace_combat: 'combat',
  tactician: 'combat',
  master_smith: 'craft',
  appraiser: 'appraise',
  logistics_lead: 'logistics',
  merchant: 'commerce',
};

const DEFAULT_FOCUS: Record<StaffRole, GrowthFocus> = {
  defender: 'ace_combat',
  artisan: 'master_smith',
  manager: 'appraiser',
  hauler: 'logistics_lead',
  farmer: 'merchant',
  clerk: 'merchant',
};

const CANDIDATE_NAMES = [
  'ミレナ', 'ガルド', 'セツ', 'オルガ', 'ティオ', 'ルドヴィカ', 'ハルト', 'ネリ',
  'バスク', 'イングリト', 'ソウマ', 'ペトラ', 'クラウ', 'ヴィオ', 'ドルカ', 'アサギ',
  'レンカ', 'モルテン', 'ユスティ', 'カヤ',
];

const CANDIDATE_TITLES: Record<StaffRole, readonly string[]> = {
  defender: ['元国境警備兵', '流れの盾持ち', '坑道の番人'],
  artisan: ['炉番くずれの鍛冶', '細工物の徒弟', '旅の研ぎ師'],
  manager: ['元補給係', '帳場の古株', '倉庫番頭'],
  hauler: ['健脚の荷運び', '坑夫あがり', '回収屋'],
  farmer: ['地下菜園の研究生', '土読みの農夫', '苔守り'],
  clerk: ['露店の看板娘役', '口達者な行商', '相場好きの店番'],
};

export function xpForLevel(level: number): number {
  return 50 + (level - 1) * 35;
}

/** Morale and career stage scale how much of a member's skill is realised. */
export function effectiveness(staff: StaffMember): number {
  const career: Record<CareerStage, number> = {
    rookie: 0.96,
    prime: 1.05,
    veteran: 1.02,
    retiring: 0.88,
  };
  return (0.8 + staff.morale / 350) * career[staff.careerStage];
}

export function findStaff(state: GameState, staffId: string | null | undefined): StaffMember | null {
  return state.staff.find((member) => member.id === staffId) ?? null;
}

function bestWithFocus(
  staff: readonly StaffMember[],
  focus: GrowthFocus,
  stat: keyof StaffStats,
): StaffMember | null {
  let best: StaffMember | null = null;
  for (const member of staff) {
    if (member.growthFocus === focus && (!best || member.stats[stat] > best.stats[stat])) best = member;
  }
  return best;
}

/** Only the best specialist of each support focus applies; they do not stack. */
export function appraiserSaleMultiplier(state: GameState): number {
  const lead = bestWithFocus(state.staff, 'appraiser', 'appraise');
  return lead ? 1 + clamp(0.02 + lead.stats.appraise * 0.0009, 0, 0.11) : 1;
}

export function merchantMultiplier(state: GameState): number {
  const lead = bestWithFocus(state.staff, 'merchant', 'commerce');
  return lead ? 1 + clamp(0.03 + lead.stats.commerce * 0.001, 0, 0.13) : 1;
}

export function logisticsRepairMultiplier(state: GameState): number {
  const lead = bestWithFocus(state.staff, 'logistics_lead', 'logistics');
  return lead ? 1 - clamp(0.06 + lead.stats.logistics * 0.0015, 0, 0.2) : 1;
}

export function tacticianAura(team: readonly StaffMember[]): number {
  const lead = bestWithFocus(team, 'tactician', 'combat');
  return lead ? 1 + clamp(0.07 + lead.level * 0.015, 0, 0.2) : 1;
}

function barracksXpMultiplier(state: GameState): number {
  const level = state.facilities.reduce(
    (max, facility) => (facility.type === 'barracks' ? Math.max(max, facility.level) : max),
    0,
  );
  return 1 + level * 0.15;
}

export function grantXp(state: GameState, member: StaffMember, amount: number): void {
  member.xp += Math.max(0, Math.round(amount * barracksXpMultiplier(state)));
  while (member.xp >= member.xpToNext) {
    member.xp -= member.xpToNext;
    levelUp(state, member);
  }
}

function levelUp(state: GameState, member: StaffMember): void {
  member.level += 1;
  member.xpToNext = xpForLevel(member.level);
  const raise = (stat: keyof StaffStats, amount: number): void => {
    member.stats[stat] = clamp(member.stats[stat] + amount, 0, 100);
  };
  raise(ROLE_STAT[member.aptitude], 3);
  raise(FOCUS_STAT[member.growthFocus], member.growthFocus === 'tactician' ? 2 : 3);
  if (member.growthFocus === 'tactician') raise('logistics', 1);
  if (member.role !== member.aptitude) raise(ROLE_STAT[member.role], 1);
  raise(pick(state, STAT_KEYS), 1);
  // Better people cost more: growth feeds back into fixed expenses.
  if (!member.isFamily) member.dailyWage += 1;
  notify(state, `${member.name} が Lv${member.level} に成長しました。`);
  highlight(state, `${member.name} が Lv${member.level} に成長`);
}

function careerStageFor(member: StaffMember): CareerStage {
  const ratio = member.ageDays / Math.max(1, member.careerMaxDays);
  if (ratio < 0.25) return 'rookie';
  if (ratio < 0.7) return 'prime';
  // The family head is the household anchor and never retires in v1.
  if (ratio < 0.9 || member.isFamily) return 'veteran';
  return 'retiring';
}

export function ageStaff(state: GameState): void {
  const retirees: StaffMember[] = [];
  for (const member of state.staff) {
    member.ageDays += 1;
    member.careerStage = careerStageFor(member);
    if (!member.isFamily && member.ageDays >= member.careerMaxDays) retirees.push(member);
  }
  for (const retiree of retirees) {
    removeStaff(state, retiree.id);
    state.lifetimeStats.retirements += 1;
    const legacy = 25 + retiree.level * 12;
    notify(state, `${retiree.name} が引退し、教えを後進へ託しました（全員に経験値 +${legacy}〜）。`);
    highlight(state, `${retiree.name} が引退（世代交代）`);
    for (const member of state.staff) {
      grantXp(state, member, member.aptitude === retiree.aptitude ? legacy * 1.8 : legacy);
    }
  }
}

export function removeStaff(state: GameState, staffId: string): void {
  state.staff = state.staff.filter((member) => member.id !== staffId);
  for (const item of state.inventory) {
    if (item.equippedByStaffId === staffId) delete item.equippedByStaffId;
  }
  for (const job of state.workshopJobs) {
    if (job.assignedStaffId === staffId) job.assignedStaffId = null;
  }
}

/** Unpaid households lose people: called once per settlement. */
export function updateMorale(state: GameState, inDebt: boolean): void {
  for (const member of [...state.staff]) {
    if (inDebt) member.morale -= member.isFamily ? 3 : 9;
    else member.morale += member.morale < 70 ? 2 : 0;
    member.morale = clamp(member.morale, 0, 100);
    if (!member.isFamily && member.morale <= 5) {
      removeStaff(state, member.id);
      notify(state, `${member.name} は未払い続きに見切りをつけ、砦を去りました。`);
      highlight(state, `${member.name} が離職`);
    }
  }
}

export function createCandidate(state: GameState, aptitude: StaffRole): StaffCandidate {
  const main = ROLE_STAT[aptitude];
  const stats = {} as StaffStats;
  for (const key of STAT_KEYS) stats[key] = randomInt(state, 8, 22);
  stats[main] = randomInt(state, 28, 48);
  if (chance(state, 0.35)) stats[pick(state, STAT_KEYS)] += 8;
  const taken = new Set([
    ...state.staff.map((member) => member.name),
    ...state.candidates.map((candidate) => candidate.name),
  ]);
  const free = CANDIDATE_NAMES.filter((name) => !taken.has(name));
  return {
    id: makeId(state, 'cand'),
    name: pick(state, free.length > 0 ? free : CANDIDATE_NAMES),
    title: pick(state, CANDIDATE_TITLES[aptitude]),
    aptitude,
    hireCost: Math.round(32 + stats[main] * 1.5),
    dailyWage: Math.round(8 + stats[main] * 0.24),
    stats,
    careerMaxDays: randomInt(state, 30, 45),
  };
}

export function refillCandidates(state: GameState): void {
  const roles: StaffRole[] = ['defender', 'artisan', 'hauler', 'manager', 'farmer', 'clerk'];
  state.candidates = [];
  while (state.candidates.length < CANDIDATE_POOL_SIZE) {
    const index = randomInt(state, 0, roles.length - 1);
    const [role] = roles.splice(index, 1);
    state.candidates.push(createCandidate(state, role));
  }
}

export function hireStaff(state: GameState, candidateId: string): ActionResult {
  const candidate = state.candidates.find((entry) => entry.id === candidateId);
  if (!candidate) return fail('その候補者は見つかりません。');
  if (state.staff.length >= MAX_STAFF) return fail(`雇用枠が上限（${MAX_STAFF}人）です。`);
  const shortage = requireCash(state, candidate.hireCost);
  if (shortage) return shortage;
  spend(state, 'investments', candidate.hireCost);
  state.candidates = state.candidates.filter((entry) => entry.id !== candidateId);
  state.staff.push({
    id: makeId(state, 'staff'),
    name: candidate.name,
    title: candidate.title,
    isFamily: false,
    role: candidate.aptitude,
    aptitude: candidate.aptitude,
    growthFocus: DEFAULT_FOCUS[candidate.aptitude],
    level: 1,
    xp: 0,
    xpToNext: xpForLevel(1),
    dailyWage: candidate.dailyWage,
    morale: 70,
    stats: { ...candidate.stats },
    ageDays: 0,
    careerMaxDays: candidate.careerMaxDays,
    careerStage: 'rookie',
    equippedWeaponId: null,
    equippedArmorId: null,
    assignment: { kind: 'idle' },
  });
  return ok(`${candidate.name} を雇用しました（日給 ${candidate.dailyWage} G）。`);
}

export function refreshCandidates(state: GameState): ActionResult {
  const cost = PROVISIONAL_CONFIG.candidateRefreshCost;
  const shortage = requireCash(state, cost);
  if (shortage) return shortage;
  spend(state, 'investments', cost);
  refillCandidates(state);
  return ok('新しい候補者を募集しました。');
}

export function dismissStaff(state: GameState, staffId: string): ActionResult {
  const member = findStaff(state, staffId);
  if (!member) return fail('対象の人員が見つかりません。');
  if (member.isFamily) return fail('家族を解雇することはできません。');
  removeStaff(state, staffId);
  return ok(`${member.name} との契約を終了しました。`);
}

export function setStaffRole(state: GameState, staffId: string, role: StaffRole): ActionResult {
  const member = findStaff(state, staffId);
  if (!member) return fail('対象の人員が見つかりません。');
  if (!(role in ROLE_LABELS)) return fail('不明な役割です。');
  member.role = role;
  return ok(`${member.name} の役割を「${ROLE_LABELS[role]}」に変更しました。`);
}

export function setGrowthFocus(state: GameState, staffId: string, focus: GrowthFocus): ActionResult {
  const member = findStaff(state, staffId);
  if (!member) return fail('対象の人員が見つかりません。');
  if (!(focus in GROWTH_FOCUS_DEFS)) return fail('不明な成長方針です。');
  member.growthFocus = focus;
  return ok(`${member.name} の成長方針を「${GROWTH_FOCUS_DEFS[focus].name}」にしました。`);
}

export function assignStaff(
  state: GameState,
  staffId: string,
  assignment: StaffAssignment,
): ActionResult {
  const member = findStaff(state, staffId);
  if (!member) return fail('対象の人員が見つかりません。');
  switch (assignment.kind) {
    case 'idle':
      member.assignment = { kind: 'idle' };
      return ok(`${member.name} を待機にしました。`);
    case 'tile': {
      const tile = getTile(state.dungeon, assignment.x, assignment.y);
      if (!isWalkable(tile) || tile.kind === 'core') return fail('そのマスには配置できません。');
      member.assignment = { kind: 'tile', x: tile.x, y: tile.y };
      return ok(`${member.name} を (${tile.x}, ${tile.y}) に配置しました。`);
    }
    case 'facility': {
      const facility = state.facilities.find((entry) => entry.id === assignment.facilityId);
      if (!facility) return fail('その施設は見つかりません。');
      member.assignment = { kind: 'facility', facilityId: facility.id };
      return ok(`${member.name} を施設へ配属しました。`);
    }
    case 'farm':
      if (state.farm.plots.length === 0) return fail('農園区画がまだありません。');
      member.assignment = { kind: 'farm' };
      return ok(`${member.name} を農園へ配属しました。`);
    case 'shop':
      if (!state.shop.isOpen) return fail('店舗がまだ開業していません。');
      member.assignment = { kind: 'shop' };
      return ok(`${member.name} を店舗へ配属しました。`);
    default:
      return fail('不明な配属先です。');
  }
}

export function trainStaff(state: GameState, staffId: string): ActionResult {
  const member = findStaff(state, staffId);
  if (!member) return fail('対象の人員が見つかりません。');
  const cost = PROVISIONAL_CONFIG.trainStaffCost;
  const shortage = requireCash(state, cost);
  if (shortage) return shortage;
  spend(state, 'investments', cost);
  const levelBefore = member.level;
  grantXp(state, member, 45);
  return ok(
    member.level > levelBefore
      ? `${member.name} は訓練で Lv${member.level} になりました。`
      : `${member.name} が訓練で経験を積みました。`,
  );
}

export function equipItem(
  state: GameState,
  staffId: string,
  itemId: string,
  slot: 'weapon' | 'armor',
): ActionResult {
  const member = findStaff(state, staffId);
  const item = state.inventory.find((entry) => entry.id === itemId);
  if (!member || !item) return fail('対象の人員または品が見つかりません。');
  if (item.category !== slot) return fail('その装備枠には対応していない品です。');
  if (item.lockedByJobId || item.listedInShopId) return fail('加工中・出品中の品は装備できません。');
  if (item.equippedByStaffId) {
    const holder = findStaff(state, item.equippedByStaffId);
    if (holder) unequipItem(state, holder.id, slot);
  }
  unequipItem(state, member.id, slot);
  if (slot === 'weapon') member.equippedWeaponId = item.id;
  else member.equippedArmorId = item.id;
  item.equippedByStaffId = member.id;
  return ok(`${member.name} が「${item.name}」を装備しました。`);
}

export function unequipItem(
  state: GameState,
  staffId: string,
  slot: 'weapon' | 'armor',
): ActionResult {
  const member = findStaff(state, staffId);
  if (!member) return fail('対象の人員が見つかりません。');
  const itemId = slot === 'weapon' ? member.equippedWeaponId : member.equippedArmorId;
  if (!itemId) return fail('外す装備がありません。');
  if (slot === 'weapon') member.equippedWeaponId = null;
  else member.equippedArmorId = null;
  const item = state.inventory.find((entry) => entry.id === itemId);
  if (item) delete item.equippedByStaffId;
  return ok(`${member.name} の装備を外しました。`);
}
