import './styles.css';
import {
  SHOP_CATALOG,
  type ActiveInteraction,
  type CasinoGameKind,
  type EnterableBuildingId,
  type GameEvent,
  type GamePhase,
  type GameSettings,
  type GameSnapshot,
  type GraphicsQuality,
  type HudCallbacks,
  type IHudController,
  type LootCategory,
  type LootItem,
  type LootRarity,
  type MapId,
  type PlayerState,
  type PlayingCard,
  type RouletteBetType,
  type ShopCategory,
  type ShopItemSpec,
  type ToastTone,
  type ToolId,
  type WeaponId
} from '../types/contracts';
import { Minimap } from './minimap';

/* ------------------------------------------------------------------ */
/* DOM helpers – every write is diffed so per-frame updates stay cheap  */
/* ------------------------------------------------------------------ */

type Child = Node | string | null;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  for (const c of children) if (c !== null) el.append(c);
  return el;
}

const textCache = new WeakMap<Element, string>();
function setText(el: Element, value: string): void {
  if (textCache.get(el) === value) return;
  textCache.set(el, value);
  el.textContent = value;
}

/** Renders "[E] 長押し" with real key caps. */
function setKeyed(el: Element, value: string): void {
  if (textCache.get(el) === value) return;
  textCache.set(el, value);
  el.replaceChildren(...value.split(/(\[[^\s\]]{1,5}\])/).filter(Boolean).map((part) => (/^\[.+\]$/.test(part) ? h('kbd', '', part.slice(1, -1)) : part)));
}

function toggle(el: Element, cls: string, on: boolean): void {
  if (el.classList.contains(cls) !== on) el.classList.toggle(cls, on);
}

function show(el: HTMLElement, on: boolean): void {
  if (el.hidden === on) el.hidden = !on;
}

const varCache = new WeakMap<HTMLElement, Map<string, string>>();
function setVar(el: HTMLElement, name: string, value: string): void {
  let m = varCache.get(el);
  if (!m) varCache.set(el, (m = new Map()));
  if (m.get(name) === value) return;
  m.set(name, value);
  el.style.setProperty(name, value);
}

const pct = (v: number, max: number): string => `${max > 0 ? (Math.max(0, Math.min(1, v / max)) * 100).toFixed(1) : '0'}%`;
const money = (v: number): string => `$${Math.round(v).toLocaleString('en-US')}`;

/** Clock time today, date and time otherwise. */
function savedLabel(at: number): string {
  const d = new Date(at);
  const time = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  return d.toDateString() === new Date().toDateString() ? time : `${d.getMonth() + 1}/${d.getDate()} ${time}`;
}

function button(label: string, cls: string, onClick: () => void): HTMLButtonElement {
  const b = h('button', `rr-btn ${cls}`, label);
  b.type = 'button';
  b.addEventListener('click', () => {
    // Drop focus so Space / E during play cannot re-trigger the last button
    b.blur();
    onClick();
  });
  return b;
}

interface Meter {
  root: HTMLElement;
  value: HTMLElement;
  bar: HTMLElement;
}

function meter(label: string, cls: string): Meter {
  const value = h('span', 'rr-meter-value');
  const bar = h('div', 'rr-bar', h('i'));
  return { root: h('div', `rr-meter ${cls}`, h('span', 'rr-meter-label', label), bar, value), value, bar };
}

/* ------------------------------------------------------------------ */
/* Copy                                                                */
/* ------------------------------------------------------------------ */

const CONTROLS: Array<[string, string]> = [
  ['[W] [A] [S] [D]', '移動・運転'],
  ['[マウス]', '視点／左クリックで射撃・右クリックで構え'],
  ['[M]', 'マスクの着脱'],
  ['[E]', '盗む・調べる（長押し）'],
  ['[Q]', '大声で威嚇（店員を制圧）'],
  ['[T]', '結束バンドで拘束／背後から制圧'],
  ['[X]', 'サプレッサーの着脱'],
  ['[G]', 'スモークグレネード'],
  ['[F]', '車の乗り降り'],
  ['[Shift]', 'ダッシュ・ブースト'],
  ['[Space]', 'ジャンプ・ハンドブレーキ'],
  ['[C]', 'しゃがむ'],
  ['[1]〜[4] [R]', '武器の切替・リロード'],
  ['[V]', '一人称ADS（SMG・小銃）'],
  ['[Tab]', 'インベントリ'],
  ['[H]', '救急キットで回復'],
  ['[Esc]', 'ポーズ・設定']
];

/** Break-in routes worth knowing, shown under the controls in the pause menu. */
const TIPS: Array<{ icon: string; title: string; body: string }> = [
  { icon: '割', title: 'ガラス破壊（銃・車突入）', body: '銃撃や車の突入で割って侵入。轟音で気づかれる' },
  { icon: '鍵', title: '裏口ピッキング侵入', body: '赤ランプの扉で [E] 長押し9秒（ロックピック3.8秒）' },
  { icon: '守', title: '深夜0時の襲撃', body: '防壁・タレットで備え、現金は金庫へ。寝ずに迎え撃つこともできる' }
];

/** One hold at a fence counts out at most this much; mirrors the simulation. */
const EXCHANGE_BATCH = 10000;
const EXCHANGE_NOTES = 10;
/** Goods the back-alley dealer pays extra for, so the badge can show the real payout. */
const PREMIUM_RATE = 1.15;
const PREMIUM_GOODS: ReadonlySet<LootCategory> = new Set(['jewelry', 'art', 'electronics', 'bullion']);
const COP_NEAR = 45;

const CATEGORY_LABEL: Record<ShopCategory, string> = {
  tool: 'ツール', weapon: '武器', stealth: '消耗品', upgrade: '装備', vehicle: '車両', home: 'おうち', defense: '防衛', lifestyle: '贅沢', business: '投資'
};
const WEAPON_LABEL: Record<WeaponId, string> = { none: '素手', pistol: '9mm ピストル', smg: 'コンパクト SMG', shotgun: 'ポンプ式ショットガン', rifle: 'アサルトライフル' };
const BUILDING_LABEL: Record<EnterableBuildingId, string> = {
  home_house: 'おうち',
  casino_hall: 'カジノ',
  corner_store: 'コンビニ',
  pharmacy: '薬局',
  pawn_shop: '質屋',
  jewelry_store: '宝石店',
  art_gallery: '美術館',
  bank: '中央銀行',
  laundromat: 'コインランドリー',
  shell_office: 'ハーバー社'
};
const TARGETS: EnterableBuildingId[] = ['corner_store', 'pharmacy', 'pawn_shop', 'jewelry_store', 'art_gallery', 'shell_office', 'bank'];
const LOOT_LABEL: Record<LootCategory, string> = { consumables: '商品', medical: '医薬品', electronics: '電子機器', jewelry: '宝飾品', art: '美術品', bullion: '金塊' };

type ShopTab = 'all' | 'combat' | 'gear' | 'garage' | 'home' | 'luxury';
const SHOP_TABS: Array<{ id: ShopTab; label: string; holds: ShopCategory[] }> = [
  { id: 'all', label: 'すべて', holds: ['weapon', 'stealth', 'tool', 'upgrade', 'vehicle', 'home', 'defense', 'lifestyle', 'business'] },
  { id: 'combat', label: '武器・ステルス', holds: ['weapon', 'stealth'] },
  { id: 'gear', label: 'ツール・装備', holds: ['tool', 'upgrade'] },
  { id: 'garage', label: '車両ガレージ', holds: ['vehicle'] },
  { id: 'home', label: 'おうち・金庫・防衛', holds: ['home', 'defense'] },
  { id: 'luxury', label: '投資・贅沢', holds: ['business', 'lifestyle'] }
];
/** Short names for "XX が必要" hints. */
const REQUIRE_LABEL: Partial<Record<ShopItemSpec['id'], string>> = {
  mini_drill: 'ミニドリル', car_engine_1: 'スポーツエンジン', car_engine_2: 'V8ツインターボ', home_safe: '小型金庫', house_tier_1: '中級ハウス', barricade_wood: '木製バリケード'
};
/** The two sleeps offered at the bed. Keys work while the pointer is captured, clicks once it is free. */
const BED_OPTIONS: Array<{ code: string; key: string; hour: number; label: string }> = [
  { code: 'KeyZ', key: 'Z', hour: 7, label: '朝07:00まで寝る' },
  { code: 'KeyN', key: 'N', hour: 23.5, label: '23:30まで待つ(襲撃準備)' }
];
/** Evening hour from which the clock starts warning about the midnight raid. */
const RAID_WARNING_HOUR = 21;

function controlsList(): HTMLElement {
  const dl = h('dl', 'rr-controls');
  for (const [keys, label] of CONTROLS) {
    const dt = h('dt');
    setKeyed(dt, keys.replaceAll('] [', ']['));
    dl.append(h('div', '', dt, h('dd', '', label)));
  }
  return dl;
}

function tipsList(): HTMLElement {
  const ul = h('ul', 'rr-tips');
  for (const t of TIPS) {
    const body = h('p');
    setKeyed(body, t.body);
    ul.append(h('li', '', h('span', 'rr-tip-icon', t.icon), h('div', '', h('strong', '', t.title), body)));
  }
  return ul;
}

/** Events the simulation already narrates with its own toast; described only when that toast is missing. */
const NARRATED: ReadonlySet<GameEvent['type']> = new Set([
  'alarm_triggered', 'vault_open', 'drill_jam', 'loot_grabbed', 'fence_sold', 'purchase', 'mask_toggle', 'player_busted', 'back_door_open', 'raid_started', 'raid_ended', 'income_paid'
]);

function describeEvent(e: GameEvent): { message: string; tone: ToastTone } | null {
  switch (e.type) {
    case 'alarm_triggered':
      return { message: `警報発令！ ${BUILDING_LABEL[e.buildingId]}：${e.reason}`, tone: 'danger' };
    case 'back_door_open':
      return { message: '裏口の解錠に成功！', tone: 'success' };
    case 'vault_open':
      return { message: '大金庫突破！', tone: 'success' };
    case 'drill_jam':
      return { message: 'ドリルが詰まった！ [E] で解消', tone: 'warning' };
    case 'loot_grabbed':
      return { message: `${e.name} +${money(e.value)}`, tone: 'success' };
    case 'fence_sold':
      return { message: `故買屋に売却！ +${money(e.earned)}`, tone: 'success' };
    case 'extracted':
      return { message: e.lootCount > 0 ? `無事に帰宅！ 盗品 ${e.lootCount}点を持ち帰った` : '無事に帰宅！ 次の計画を立てよう', tone: 'success' };
    case 'map_changed':
      return { message: { city: 'LOOTY BAY に到着', home: 'おうちに戻った', casino: 'ゴールデンパームへようこそ' }[e.map], tone: 'info' };
    case 'medkit_used':
      return { message: `救急キット使用　HP +${Math.round(e.healed)}`, tone: 'success' };
    case 'income_paid':
      return { message: `朝の事業収入 +${money(e.amount)}`, tone: 'success' };
    case 'raid_started':
      return { message: `深夜襲撃！ ${e.raiderCount}人が迫っている`, tone: 'danger' };
    case 'raid_ended':
      return e.victory ? { message: `防衛成功！ +${money(e.reward)}`, tone: 'success' } : { message: `襲撃被害 ${money(e.stolenCash)}`, tone: 'danger' };
    case 'shout':
      return e.affectedCount > 0
        ? { message: `威嚇成功！ ${e.affectedCount}人が手を上げた`, tone: 'success' }
        : { message: '「動くな！」…誰にも届かなかった', tone: 'info' };
    case 'npc_subdued':
      return { message: e.method === 'zip_tie' ? '結束バンドで無音拘束' : '背後から無音制圧', tone: 'success' };
    case 'smoke_deployed':
      return { message: '煙幕展開！ 視線を遮断', tone: 'info' };
    case 'breaker_tripped':
      return { message: `${BUILDING_LABEL[e.buildingId]}の停電成功！ カメラ停止 ${Math.round(e.durationSec)}秒`, tone: 'success' };
    case 'purchase':
      return { message: `購入完了！ ${e.name}`, tone: 'success' };
    case 'mask_toggle':
      return { message: e.isMasked ? 'マスク装着' : 'マスクを外した', tone: 'info' };
    case 'player_busted':
      return e.method === 'bribe' ? { message: '買収成功！', tone: 'success' } : { message: '逮捕された！', tone: 'danger' };
    default:
      return null;
  }
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

type SliderKey = 'mouseSensitivity' | 'masterVolume' | 'fov';
type SwitchKey = 'cameraShake' | 'reduceMotion';

const SLIDERS: Array<{ key: SliderKey; label: string; min: number; max: number; step: number; read: (v: number) => string }> = [
  { key: 'mouseSensitivity', label: 'マウス感度', min: 0.2, max: 2.5, step: 0.05, read: (v) => `${v.toFixed(2)}x` },
  { key: 'masterVolume', label: 'サウンド音量', min: 0, max: 1, step: 0.01, read: (v) => `${Math.round(v * 100)}%` },
  { key: 'fov', label: '視野角 (FOV)', min: 55, max: 80, step: 1, read: (v) => `${Math.round(v)}°` }
];
const SWITCHES: Array<{ key: SwitchKey; label: string; note: string }> = [
  { key: 'cameraShake', label: 'カメラ揺れ', note: '発砲や衝突の振動' },
  { key: 'reduceMotion', label: '酔い軽減モード', note: '揺れと画角変化を抑える' }
];
const QUALITIES: Array<{ id: GraphicsQuality; label: string; note: string }> = [
  { id: 'high', label: '高画質', note: 'GTA風' },
  { id: 'standard', label: '標準', note: '軽量' }
];
/** Keys a focused slider needs; the game swallows them globally otherwise. */
const SLIDER_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

/** Live settings form. Used by both the title dialog and the pause menu, always reflecting the snapshot. */
class SettingsPanel {
  readonly root = h('div', 'rr-settings');
  private readonly sliders = new Map<SliderKey, { input: HTMLInputElement; out: HTMLElement }>();
  private readonly switches = new Map<SwitchKey, HTMLButtonElement>();
  private readonly qualities = new Map<GraphicsQuality, HTMLButtonElement>();
  private readonly mute: HTMLButtonElement;
  private dragging: SliderKey | null = null;
  private readonly release = (): void => {
    this.dragging = null;
  };

  constructor(private readonly cb: HudCallbacks) {
    this.mute = this.switchButton('ミュート', () => cb.onToggleMute());
    const seg = h('div', 'rr-seg');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', 'グラフィック品質');
    for (const q of QUALITIES) {
      const b = h('button', '', h('b', '', q.label), h('span', '', `(${q.note})`));
      b.type = 'button';
      b.addEventListener('click', () => {
        if (b.getAttribute('aria-pressed') !== 'true') cb.onUpdateSettings({ graphicsQuality: q.id });
      });
      this.qualities.set(q.id, b);
      seg.append(b);
    }
    this.root.append(h('div', 'rr-setting is-quality', h('span', '', 'グラフィック品質'), seg));
    for (const def of SLIDERS) {
      const input = h('input');
      input.type = 'range';
      input.min = String(def.min);
      input.max = String(def.max);
      input.step = String(def.step);
      input.setAttribute('aria-label', def.label);
      const out = h('output');
      input.addEventListener('pointerdown', () => (this.dragging = def.key));
      input.addEventListener('input', () => {
        const value = Number(input.value);
        this.paint(def.key, value);
        cb.onUpdateSettings({ [def.key]: value });
      });
      input.addEventListener('keydown', (e) => {
        if (SLIDER_KEYS.has(e.code)) e.stopPropagation();
      });
      this.sliders.set(def.key, { input, out });
      const row = h('label', 'rr-setting', h('span', '', def.label), input, out);
      this.root.append(row);
      if (def.key === 'masterVolume') this.root.append(h('div', 'rr-setting is-switch', h('span', '', 'サウンドを消す'), this.mute));
    }
    for (const def of SWITCHES) {
      const b = this.switchButton(def.label, () => cb.onUpdateSettings({ [def.key]: b.getAttribute('aria-checked') !== 'true' }));
      this.switches.set(def.key, b);
      this.root.append(h('div', 'rr-setting is-switch', h('span', '', def.label, h('small', '', def.note)), b));
    }
    window.addEventListener('pointerup', this.release);
    window.addEventListener('pointercancel', this.release);
  }

  private switchButton(label: string, onClick: () => void): HTMLButtonElement {
    const b = h('button', 'rr-switch', h('i'), h('b'));
    b.type = 'button';
    b.setAttribute('role', 'switch');
    b.setAttribute('aria-label', label);
    b.addEventListener('click', onClick);
    return b;
  }

  private paint(key: SliderKey, value: number): void {
    const def = SLIDERS.find((d) => d.key === key);
    const row = this.sliders.get(key);
    if (!def || !row) return;
    setText(row.out, def.read(value));
    setVar(row.input, '--v', pct(value - def.min, def.max - def.min));
  }

  sync(settings: GameSettings, muted: boolean): void {
    for (const [key, row] of this.sliders) {
      // The thumb belongs to the pointer until it is let go
      if (this.dragging === key) continue;
      const value = settings[key];
      if (Math.abs(Number(row.input.value) - value) > 1e-6) row.input.value = String(value);
      this.paint(key, value);
    }
    for (const [key, b] of this.switches) this.flip(b, settings[key]);
    this.flip(this.mute, muted);
    for (const [id, b] of this.qualities) {
      const on = String(settings.graphicsQuality === id);
      if (b.getAttribute('aria-pressed') !== on) b.setAttribute('aria-pressed', on);
    }
  }

  private flip(b: HTMLButtonElement, on: boolean): void {
    if (b.getAttribute('aria-checked') !== String(on)) b.setAttribute('aria-checked', String(on));
    setText(b.lastElementChild as HTMLElement, on ? 'ON' : 'OFF');
  }

  dispose(): void {
    window.removeEventListener('pointerup', this.release);
    window.removeEventListener('pointercancel', this.release);
  }
}

/* ------------------------------------------------------------------ */
/* Loot cards                                                          */
/* ------------------------------------------------------------------ */

const RARITY_LABEL: Record<LootRarity, string> = { common: 'コモン', uncommon: 'アンコモン', rare: 'レア', epic: 'エピック', legendary: 'レジェンド' };
const RARITY_RANK: Record<LootRarity, number> = { common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4 };

/** One stolen item: rarity stripe, name, category, weight and price, plus whatever actions apply. */
function lootCard(item: LootItem, ...actions: HTMLButtonElement[]): HTMLElement {
  return h(
    'li',
    `rr-loot is-${item.rarity}`,
    h('div', 'rr-loot-main', h('strong', '', item.name), h('span', '', h('em', '', RARITY_LABEL[item.rarity]), `${LOOT_LABEL[item.category]}・${item.weight} kg`)),
    h('b', 'rr-loot-value', money(item.value)),
    actions.length > 0 ? h('div', 'rr-loot-actions', ...actions) : null
  );
}

const byWorth = (a: LootItem, b: LootItem): number => RARITY_RANK[b.rarity] - RARITY_RANK[a.rarity] || b.value - a.value;

/** Rebuilds a list only when its contents change, so a button is never replaced under the cursor. */
function syncList(list: HTMLElement, items: readonly LootItem[], extra: string, make: (i: LootItem) => HTMLElement, empty: string): void {
  const key = `${extra}#${items.map((i) => i.id).join('|')}`;
  if (list.dataset.key === key) return;
  list.dataset.key = key;
  list.replaceChildren(...(items.length > 0 ? [...items].sort(byWorth).map(make) : [h('li', 'rr-empty', empty)]));
}

function enable(b: HTMLButtonElement, on: boolean): void {
  if (b.disabled === on) b.disabled = !on;
}

function dialog(el: HTMLElement, label: string): void {
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', label);
  el.tabIndex = -1;
}

/* ------------------------------------------------------------------ */
/* Inventory: gear, backpack, home vault                               */
/* ------------------------------------------------------------------ */

const WEAPONS: Array<{ id: Exclude<WeaponId, 'none'>; key: string; short: string }> = [
  { id: 'pistol', key: '1', short: '拳銃' },
  { id: 'smg', key: '2', short: 'SMG' },
  { id: 'shotgun', key: '3', short: '散弾銃' },
  { id: 'rifle', key: '4', short: '小銃' }
];
const TOOL_LABEL: Partial<Record<ToolId, string>> = { lockpick: 'ロックピック', mini_drill: 'ミニドリル', quiet_drill: '静音ドリル' };
/** Mirrors the simulation's repair price per barricade tier. */
const REPAIR_COST: Record<0 | 1 | 2, number> = { 0: 0, 1: 500, 2: 1500 };

class InventoryPanel {
  readonly root = h('section', 'rr-modal rr-inventory');
  private readonly cash = h('strong');
  private readonly body = h('div', 'rr-inv-body');
  private readonly guns = new Map<WeaponId, { btn: HTMLButtonElement; note: HTMLElement }>();
  private readonly silencer: HTMLButtonElement;
  private readonly silencerNote = h('small');
  private readonly medkit: HTMLButtonElement;
  private readonly medkitNote = h('small');
  private readonly hp = meter('HP', 'is-hp');
  private readonly armor = meter('アーマー', 'is-armor');
  private readonly tools = h('div', 'rr-tools');
  private readonly bagSum = h('span');
  private readonly bagBar = h('div', 'rr-bar', h('i'));
  private readonly bagList = h('ul', 'rr-loot-list');
  private readonly home = h('section', 'rr-inv-col is-home');
  private readonly vault = h('strong');
  private readonly vaultOpen = h('div', 'rr-vault-actions');
  private readonly vaultLocked = h('p', 'rr-locked', '闇市場PCで金庫($2,000)を購入すると利用可能');
  private readonly transfers: Array<{ btn: HTMLButtonElement; amount: number; deposit: boolean }> = [];
  private readonly stashSum = h('span');
  private readonly stashList = h('ul', 'rr-loot-list');
  private readonly repair = h('div', 'rr-repair');
  private readonly repairText = h('span');
  private readonly repairBar = h('div', 'rr-bar', h('i'));
  private readonly repairBtn: HTMLButtonElement;
  private wallet = { cash: 0, vault: 0 };

  constructor(private readonly cb: HudCallbacks) {
    dialog(this.root, 'インベントリ');
    const guns = h('div', 'rr-guns');
    for (const w of WEAPONS) {
      const note = h('small');
      const btn = button('', 'rr-gun', () => cb.onEquipWeapon(w.id));
      btn.append(h('kbd', '', w.key), h('span', '', WEAPON_LABEL[w.id], note));
      this.guns.set(w.id, { btn, note });
      guns.append(btn);
    }
    this.silencer = button('', 'rr-gun', cb.onToggleSuppressor);
    this.silencer.append(h('kbd', '', 'X'), h('span', '', 'サプレッサー', this.silencerNote));
    this.medkit = button('', 'rr-gun is-medkit', cb.onUseMedkit);
    this.medkit.append(h('kbd', '', 'H'), h('span', '', '救急キット', this.medkitNote));

    const transferRow = (label: string, deposit: boolean): HTMLElement => {
      const row = h('div', 'rr-transfer', h('span', '', label));
      for (const amount of [1000, 10000, 0]) {
        const btn = button(amount > 0 ? money(amount) : deposit ? '全額預ける' : '全額引き出す', 'is-small', () => {
          const all = Math.floor(deposit ? this.wallet.cash : this.wallet.vault);
          (deposit ? cb.onDepositVault : cb.onWithdrawVault)(amount > 0 ? amount : all);
        });
        this.transfers.push({ btn, amount, deposit });
        row.append(btn);
      }
      return row;
    };
    this.vaultOpen.append(transferRow('預ける', true), transferRow('引き出す', false));
    this.repairBtn = button('防壁を修理', 'is-small is-gold', cb.onRepairBarricade);
    this.repair.append(h('div', 'rr-row', this.repairText, this.repairBtn), this.repairBar);

    this.home.append(
      h('h3', '', 'おうち金庫・保管庫'),
      h('div', 'rr-vault', h('div', 'rr-row', h('span', '', '金庫'), this.vault), this.vaultOpen, this.vaultLocked),
      this.repair,
      h('div', 'rr-row', h('h4', '', '保管庫'), this.stashSum),
      this.stashList
    );
    this.body.append(
      h('section', 'rr-inv-col', h('h3', '', '装備・ツール'), guns, this.silencer, this.medkit, this.hp.root, this.armor.root, this.tools),
      h('section', 'rr-inv-col is-bag', h('div', 'rr-row', h('h3', '', 'バックパック（盗品）'), this.bagSum), this.bagBar, this.bagList),
      this.home
    );
    const close = button('', 'is-ghost', cb.onCloseInventory);
    close.append('閉じる ', h('kbd', '', 'Tab'));
    this.root.append(h('div', 'rr-sheet rr-inv-sheet', h('header', 'rr-sheet-head', h('h2', '', 'インベントリ'), h('div', 'rr-wallet', h('span', '', '所持金'), this.cash), close), this.body));
  }

  update(s: GameSnapshot): void {
    const p = s.player;
    this.wallet = { cash: p.cash, vault: p.vaultCash };
    setText(this.cash, money(p.cash));
    for (const [id, { btn, note }] of this.guns) {
      const owned = p.ownedWeapons.includes(id);
      const on = p.equippedWeapon === id;
      toggle(btn, 'is-on', on);
      enable(btn, owned);
      btn.setAttribute('aria-pressed', String(on));
      setText(note, !owned ? '未所持' : on ? `装備中　${p.weaponState.magAmmo} / ${p.weaponState.reserveAmmo}` : 'クリックで装備');
    }
    const can = p.ownedTools.includes('suppressor');
    enable(this.silencer, can);
    toggle(this.silencer, 'is-on', can && p.suppressorAttached);
    setText(this.silencerNote, !can ? '未所持' : p.suppressorAttached ? '装着中' : '取り外し中');
    const hurt = p.hp < p.maxHp;
    enable(this.medkit, p.medkitCount > 0 && hurt);
    setText(this.medkitNote, `${p.medkitCount} / ${p.maxMedkits} 個　${p.medkitCount === 0 ? '闇市場PCで補充' : hurt ? 'クリックで回復' : 'HPは満タン'}`);
    for (const [m, v, max] of [[this.hp, p.hp, p.maxHp], [this.armor, p.armor, p.maxArmor]] as const) {
      setText(m.value, String(Math.max(0, Math.ceil(v))));
      setVar(m.bar, '--v', pct(v, max));
    }
    const kit = [...p.ownedTools.flatMap((t) => TOOL_LABEL[t] ?? []), `結束バンド ×${p.zipTieCount}`, `スモーク ×${p.smokeCount}`];
    if (this.tools.dataset.key !== kit.join('|')) {
      this.tools.dataset.key = kit.join('|');
      this.tools.replaceChildren(...kit.map((k) => h('span', '', k)));
    }

    const home = s.inventoryHomeAccess;
    setText(this.bagSum, `${money(p.lootValue)}　${Math.round(p.lootWeight)} / ${p.maxLootWeight} kg`);
    setVar(this.bagBar, '--v', pct(p.lootWeight, p.maxLootWeight));
    toggle(this.bagBar, 'is-heavy', p.lootWeight >= p.maxLootWeight * 0.7);
    syncList(
      this.bagList, p.lootBag, String(home),
      (i) => lootCard(i, ...(home ? [button('保管庫へ', 'is-small', () => this.cb.onStashLootItem(i.id))] : []), button('捨てる', 'is-small is-ghost is-danger', () => this.cb.onDropLootItem(i.id))),
      'バッグは空。街の店で盗んだ品がここに入る'
    );

    toggle(this.body, 'is-home', home);
    show(this.home, home);
    if (!home) return;
    setText(this.vault, p.hasHomeSafe ? money(p.vaultCash) : '未設置');
    show(this.vaultOpen, p.hasHomeSafe);
    show(this.vaultLocked, !p.hasHomeSafe);
    for (const { btn, amount, deposit } of this.transfers) {
      const pool = deposit ? p.cash : p.vaultCash;
      enable(btn, pool >= Math.max(1, amount));
    }
    const r = s.raid;
    const damaged = r.barricadeTier > 0 && r.barricadeHp < r.barricadeMaxHp;
    show(this.repair, damaged);
    if (damaged) {
      setText(this.repairText, `防壁 ${Math.ceil(r.barricadeHp)} / ${r.barricadeMaxHp}`);
      setVar(this.repairBar, '--v', pct(r.barricadeHp, r.barricadeMaxHp));
      const cost = REPAIR_COST[r.barricadeTier];
      setText(this.repairBtn, r.active ? '襲撃中は修理不可' : `防壁を修理 ${money(cost)}`);
      enable(this.repairBtn, !r.active && p.cash + (p.hasHomeSafe ? p.vaultCash : 0) >= cost);
    }
    const worth = p.homeStash.reduce((sum, i) => sum + i.value, 0);
    setText(this.stashSum, p.homeStash.length > 0 ? `${p.homeStash.length}点　${money(worth)}` : '');
    syncList(this.stashList, p.homeStash, '', (i) => lootCard(i, button('バッグへ戻す', 'is-small', () => this.cb.onTakeStashItem(i.id))), '売り時を待つ品をここに置ける');
  }
}

/* ------------------------------------------------------------------ */
/* Container search                                                    */
/* ------------------------------------------------------------------ */

interface SearchRow {
  root: HTMLButtonElement;
  bar: HTMLElement;
  state: 'hidden' | 'open' | 'taken' | '';
}

/** Side panel over the live world: slots scan one by one while the street keeps moving. */
class SearchPanel {
  readonly root = h('aside', 'rr-search');
  private readonly title = h('h2');
  private readonly sub = h('p');
  private readonly list = h('div', 'rr-search-list');
  private readonly bag = h('span');
  private readonly bagBar = h('div', 'rr-bar', h('i'));
  private readonly takeAll: HTMLButtonElement;
  private readonly rows = new Map<string, SearchRow>();
  private key = '';

  constructor(private readonly cb: HudCallbacks) {
    dialog(this.root, '中身を探る');
    // The world stays live behind this one
    this.root.setAttribute('aria-modal', 'false');
    this.takeAll = button('すべて回収', 'is-primary', cb.onTakeAllRevealed);
    const close = button('', 'is-ghost', cb.onCloseContainer);
    close.append('閉じる ', h('kbd', '', 'Esc'));
    this.root.append(h('header', '', this.title, this.sub), this.list, h('div', 'rr-row', h('span', '', 'バッグ'), this.bag), this.bagBar, h('footer', '', this.takeAll, close));
  }

  update(s: GameSnapshot): void {
    const c = s.activeContainer;
    if (!c) return;
    const p = s.player;
    const key = `${c.nodeId}:${c.slots.map((x) => x.slotId).join('|')}`;
    if (key !== this.key) {
      this.key = key;
      this.rows.clear();
      this.list.replaceChildren(...c.slots.map((slot) => {
        const root = h('button', 'rr-slotcard');
        root.type = 'button';
        root.addEventListener('click', () => {
          root.blur();
          this.cb.onTakeContainerSlot(slot.slotId);
        });
        const bar = h('div', 'rr-bar', h('i'));
        this.rows.set(slot.slotId, { root, bar, state: '' });
        return root;
      }));
    }
    setText(this.title, c.label);
    const found = c.slots.filter((x) => x.revealed).length;
    setText(this.sub, c.allRevealed ? '探索完了。移動すると閉じる' : `探索中 ${found} / ${c.slots.length}　移動すると中断`);
    c.slots.forEach((slot, i) => {
      const row = this.rows.get(slot.slotId);
      if (!row) return;
      const state = slot.taken ? 'taken' : slot.revealed ? 'open' : 'hidden';
      if (state !== row.state) {
        row.state = state;
        row.root.className = `rr-slotcard is-${state}${state === 'hidden' ? '' : ` is-${slot.item.rarity}`}`;
        if (state === 'hidden') row.root.replaceChildren(h('span', 'rr-scan', '[ ? 探索中... ]'), row.bar);
        else {
          row.root.replaceChildren(
            h('span', 'rr-loot-main', h('strong', '', slot.item.name), h('span', '', h('em', '', RARITY_LABEL[slot.item.rarity]), `${LOOT_LABEL[slot.item.category]}・${slot.item.weight} kg`)),
            h('b', 'rr-loot-value', state === 'taken' ? '回収済み' : money(slot.item.value))
          );
        }
        enable(row.root, state === 'open');
      }
      if (state === 'hidden') {
        const scanning = i === c.activeSlotIndex;
        toggle(row.root, 'is-scanning', scanning);
        setText(row.root.firstElementChild as HTMLElement, scanning ? '[ ? 探索中... ]' : '[ ? 未探索 ]');
        setVar(row.bar, '--v', pct(slot.revealProgress, 1));
      } else if (state === 'open') toggle(row.root, 'is-toobig', p.lootWeight + slot.item.weight > p.maxLootWeight);
    });
    enable(this.takeAll, c.slots.some((x) => x.revealed && !x.taken));
    setText(this.bag, `${Math.round(p.lootWeight)} / ${p.maxLootWeight} kg`);
    setVar(this.bagBar, '--v', pct(p.lootWeight, p.maxLootWeight));
    toggle(this.bagBar, 'is-heavy', p.lootWeight >= p.maxLootWeight * 0.7);
  }
}

/* ------------------------------------------------------------------ */
/* Golden Palm casino                                                  */
/* ------------------------------------------------------------------ */

const CHIPS = [100, 500, 2000, 10000, 50000];
const GAMES: Array<{ id: CasinoGameKind; label: string }> = [
  { id: 'slots', label: 'スロット' },
  { id: 'blackjack', label: 'ブラックジャック' },
  { id: 'roulette', label: 'ルーレット' }
];
/** Reel faces and returns as the simulation pays them. */
const REEL_FACES = ['🍒', '🍋', '🔔', '💎', '7️⃣'];
const PAYTABLE: Array<[string, string]> = [['7️⃣ 7️⃣ 7️⃣', '25x'], ['💎 💎 💎', '12x'], ['🔔 / 🍋 / 🍒 が3つ', '5x'], ['同じ絵柄が2つ', '2x']];
const ROULETTE_BETS: Array<{ type: RouletteBetType; label: string; pays: string }> = [
  { type: 'red', label: '赤', pays: '2x' },
  { type: 'black', label: '黒', pays: '2x' },
  { type: 'even', label: '偶数', pays: '2x' },
  { type: 'odd', label: '奇数', pays: '2x' },
  { type: 'low12', label: '1-12', pays: '3x' },
  { type: 'mid12', label: '13-24', pays: '3x' },
  { type: 'high12', label: '25-36', pays: '3x' },
  { type: 'green', label: '緑(0)', pays: '14x' }
];
const WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
const REDS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const WHEEL_SIZE = 230;
const COLOR_LABEL = { red: '赤', black: '黒', green: '緑' } as const;

/** Vegas gold on emerald. Outcomes arrive at once, so results wait for the reels and the ball to settle. */
class CasinoPanel {
  readonly root = h('section', 'rr-modal rr-casino');
  private readonly cash = h('strong');
  private readonly tabs = new Map<CasinoGameKind, HTMLButtonElement>();
  private readonly pages: Record<CasinoGameKind, HTMLElement> = { slots: h('div', 'rr-table is-slots'), blackjack: h('div', 'rr-table is-bj'), roulette: h('div', 'rr-table is-roulette') };
  private readonly chips = new Map<number, HTMLButtonElement>();
  private readonly result = h('p', 'rr-result');
  private bet = CHIPS[0];
  private readonly actions: HTMLButtonElement[] = [];
  /* slots */
  private readonly reels = [h('span'), h('span'), h('span')];
  private readonly reelBox = h('div', 'rr-reels');
  private readonly spinBtn: HTMLButtonElement;
  private slotsSeen: number | null = null;
  /* blackjack */
  private readonly dealer = h('div', 'rr-hand');
  private readonly mine = h('div', 'rr-hand');
  private readonly dealerTotal = h('b');
  private readonly myTotal = h('b');
  private readonly dealBtn: HTMLButtonElement;
  private readonly hitBtn: HTMLButtonElement;
  private readonly standBtn: HTMLButtonElement;
  private readonly doubleBtn: HTMLButtonElement;
  /* roulette */
  private readonly wheel = h('canvas', 'rr-wheel');
  private readonly badge = h('div', 'rr-number');
  private readonly past = h('div', 'rr-past');
  private wheelSeen: number | null = null;
  private wheelFrom = 0;
  private wheelTo = 0;
  private wheelDrawn = NaN;
  /** Result stays hidden until this moment. */
  private revealAt = 0;
  private spinStart = 0;
  private shownCash = 0;

  constructor(private readonly cb: HudCallbacks) {
    dialog(this.root, 'ゴールデンパームカジノ');
    const nav = h('div', 'rr-tabs');
    nav.setAttribute('role', 'tablist');
    for (const g of GAMES) {
      const b = h('button', 'rr-tab', g.label);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.addEventListener('click', () => {
        b.blur();
        cb.onSelectCasinoGame(g.id);
      });
      this.tabs.set(g.id, b);
      nav.append(b);
    }
    const tray = h('div', 'rr-chiptray', h('span', '', 'ベット'));
    CHIPS.forEach((v, i) => {
      const b = h('button', `rr-chip is-c${i}`, money(v));
      b.type = 'button';
      b.addEventListener('click', () => {
        b.blur();
        this.bet = v;
      });
      this.chips.set(v, b);
      tray.append(b);
    });

    this.spinBtn = button('スピン', 'is-gold is-large', () => cb.onPlaySlots(this.bet));
    this.reelBox.append(...this.reels.map((r) => h('div', 'rr-reel', r)));
    const pay = h('dl', 'rr-paytable');
    for (const [faces, x] of PAYTABLE) pay.append(h('div', '', h('dt', '', faces), h('dd', '', x)));
    this.pages.slots.append(h('div', 'rr-slots-main', this.reelBox, this.spinBtn), pay);

    this.dealBtn = button('ディール', 'is-gold', () => cb.onBjStart(this.bet));
    this.hitBtn = button('ヒット', '', cb.onBjHit);
    this.standBtn = button('スタンド', '', cb.onBjStand);
    this.doubleBtn = button('ダブル', '', cb.onBjDouble);
    this.pages.blackjack.append(
      h('div', 'rr-seat', h('div', 'rr-seat-head', 'ディーラー', this.dealerTotal), this.dealer),
      h('div', 'rr-seat', h('div', 'rr-seat-head', 'あなた', this.myTotal), this.mine),
      h('div', 'rr-bj-actions', this.dealBtn, this.hitBtn, this.standBtn, this.doubleBtn)
    );

    const bets = h('div', 'rr-bets');
    for (const o of ROULETTE_BETS) {
      const b = button(o.label, `rr-bet is-${o.type}`, () => cb.onPlayRoulette(this.bet, o.type));
      b.append(h('small', '', o.pays));
      this.actions.push(b);
      bets.append(b);
    }
    this.pages.roulette.append(h('div', 'rr-wheelbox', this.wheel, this.badge), h('div', 'rr-roulette-side', h('p', 'rr-hint', '賭け先を押すと、選んだチップで回転'), bets, this.past));

    this.result.setAttribute('role', 'status');
    const close = button('', 'is-ghost', cb.onCloseCasino);
    close.append('席を立つ ', h('kbd', '', 'Esc'));
    this.root.append(
      h('div', 'rr-sheet rr-casino-sheet', h('header', 'rr-sheet-head', h('h2', '', 'GOLDEN PALM'), h('div', 'rr-wallet', h('span', '', '所持金'), this.cash), close), nav, ...Object.values(this.pages), this.result, tray)
    );
  }

  open(): void {
    // Whatever was on the reels before counts as already seen
    this.slotsSeen = this.wheelSeen = null;
    this.revealAt = 0;
  }

  update(s: GameSnapshot): void {
    const c = s.casino;
    const p = s.player;
    const now = performance.now();
    const quick = s.settings.reduceMotion;
    if (this.slotsSeen === null || this.wheelSeen === null) {
      this.slotsSeen = c.slotsSpinId;
      this.wheelSeen = c.rouletteSpinId;
      this.shownCash = p.cash;
      if (c.rouletteNumber !== null) this.wheelFrom = this.wheelTo = this.angleFor(c.rouletteNumber);
    }
    if (c.slotsSpinId !== this.slotsSeen) {
      this.slotsSeen = c.slotsSpinId;
      this.spinStart = now;
      this.revealAt = now + (quick ? 150 : 1000);
    }
    if (c.rouletteSpinId !== this.wheelSeen && c.rouletteNumber !== null) {
      this.wheelSeen = c.rouletteSpinId;
      this.spinStart = now;
      this.revealAt = now + (quick ? 200 : 2200);
      this.wheelFrom = this.wheelTo % (Math.PI * 2);
      const land = this.angleFor(c.rouletteNumber);
      this.wheelTo = land + Math.PI * 2 * (quick ? 1 : 4);
      while (this.wheelTo - this.wheelFrom < Math.PI * 2) this.wheelTo += Math.PI * 2;
    }
    const spinning = now < this.revealAt;
    // The purse must not spoil the ending
    if (!spinning) this.shownCash = p.cash;
    setText(this.cash, money(this.shownCash));

    for (const [id, b] of this.tabs) {
      toggle(b, 'is-active', id === c.activeGame);
      b.setAttribute('aria-selected', String(id === c.activeGame));
      enable(b, id === c.activeGame || (!c.bjActive && !spinning));
    }
    for (const g of GAMES) show(this.pages[g.id], g.id === c.activeGame);
    for (const [v, b] of this.chips) {
      toggle(b, 'is-on', v === this.bet);
      b.setAttribute('aria-pressed', String(v === this.bet));
      enable(b, !c.bjActive && !spinning && v <= p.cash);
    }
    const ready = !spinning && !c.bjActive && p.cash >= this.bet;

    if (c.activeGame === 'slots') this.updateSlots(s, now, spinning, ready);
    else if (c.activeGame === 'blackjack') this.updateBlackjack(s, ready);
    else this.updateRoulette(s, now, spinning, ready);

    let line = spinning ? '' : c.lastMessage;
    let tone = spinning || c.lastMessage === '' ? '' : c.lastDelta > 0 ? 'is-win' : c.lastDelta < 0 ? 'is-lose' : '';
    if (!spinning && c.activeGame === 'blackjack' && c.bjStatus !== 'idle' && !c.bjActive && c.lastMessage !== '') {
      const word = { idle: '', playing: '', win: '勝ち！', blackjack: 'ブラックジャック！', lose: '負け', push: '引き分け' }[c.bjStatus];
      line = c.lastDelta === 0 ? `${word}　賭け金を返却` : `${word}　${c.lastDelta > 0 ? '+' : '−'}${money(Math.abs(c.lastDelta))}`;
    } else if (!spinning && c.activeGame === 'roulette' && c.rouletteNumber !== null && c.rouletteColor && c.lastDelta !== 0) {
      line = `${c.rouletteNumber} ${COLOR_LABEL[c.rouletteColor]}　${c.lastDelta > 0 ? '的中！ +' : 'ハズレ −'}${money(Math.abs(c.lastDelta))}`;
    }
    if (line === '' && !spinning && p.cash < CHIPS[0]) {
      line = `最低ベットは${money(CHIPS[0])}。所持金が足りない`;
      tone = 'is-lose';
    }
    setText(this.result, line || '\u00a0');
    for (const t of ['is-win', 'is-lose']) toggle(this.result, t, t === tone);
  }

  private updateSlots(s: GameSnapshot, now: number, spinning: boolean, ready: boolean): void {
    const span = this.revealAt - this.spinStart;
    this.reels.forEach((r, i) => {
      const stop = this.spinStart + span * (0.5 + i * 0.25);
      const rolling = spinning && now < stop;
      setText(r, rolling ? REEL_FACES[(Math.floor(now / 65) + i * 2) % REEL_FACES.length] : s.casino.slotsReels[i]);
      toggle(r.parentElement as HTMLElement, 'is-rolling', rolling);
    });
    toggle(this.reelBox, 'is-win', !spinning && s.casino.lastDelta > 0);
    setText(this.spinBtn, spinning ? '回転中…' : `スピン ${money(this.bet)}`);
    enable(this.spinBtn, ready);
  }

  private hand(el: HTMLElement, cards: readonly PlayingCard[], hideFrom: number): void {
    const key = cards.map((c, i) => (i >= hideFrom ? '?' : c.rank + c.suit)).join(' ');
    if (el.dataset.key === key) return;
    const before = el.dataset.key ? el.dataset.key.split(' ') : [];
    el.dataset.key = key;
    el.replaceChildren(...cards.map((c, i) => {
      const hidden = i >= hideFrom;
      // Only cards that were not on the table yet slide in
      const fresh = before[i] !== (hidden ? '?' : c.rank + c.suit) ? ' is-new' : '';
      if (hidden) return h('div', `rr-playing is-back${fresh}`);
      const red = c.suit === '♥' || c.suit === '♦';
      return h('div', `rr-playing${red ? ' is-red' : ''}${fresh}`, h('b', '', c.rank), h('i', '', c.suit));
    }));
  }

  private updateBlackjack(s: GameSnapshot, ready: boolean): void {
    const c = s.casino;
    const live = c.bjActive;
    this.hand(this.dealer, c.bjDealerHand, live ? 1 : Infinity);
    this.hand(this.mine, c.bjPlayerHand, Infinity);
    const up = c.bjDealerHand[0]?.value ?? 0;
    setText(this.dealerTotal, c.bjDealerHand.length === 0 ? '–' : live ? `${up} + ?` : String(c.bjDealerTotal));
    setText(this.myTotal, c.bjPlayerHand.length === 0 ? '–' : String(c.bjPlayerTotal));
    show(this.dealBtn, !live);
    for (const b of [this.hitBtn, this.standBtn, this.doubleBtn]) show(b, live);
    setText(this.dealBtn, `ディール ${money(this.bet)}`);
    enable(this.dealBtn, ready);
    enable(this.doubleBtn, live && c.bjPlayerHand.length === 2 && s.player.cash >= c.bjBet);
    if (live) setText(this.doubleBtn, `ダブル +${money(c.bjBet)}`);
  }

  /** Rotation that brings a number under the pointer at twelve o'clock. */
  private angleFor(n: number): number {
    return Math.PI * 2 - (WHEEL.indexOf(n) / WHEEL.length) * Math.PI * 2;
  }

  private updateRoulette(s: GameSnapshot, now: number, spinning: boolean, ready: boolean): void {
    const c = s.casino;
    const k = spinning ? (now - this.spinStart) / (this.revealAt - this.spinStart) : 1;
    this.drawWheel(this.wheelFrom + (this.wheelTo - this.wheelFrom) * (1 - Math.pow(1 - k, 3)));
    const settled = !spinning && c.rouletteNumber !== null;
    setText(this.badge, settled ? String(c.rouletteNumber) : '');
    for (const col of ['red', 'black', 'green'] as const) toggle(this.badge, `is-${col}`, settled && c.rouletteColor === col);
    if (settled && c.rouletteColor && this.past.dataset.spin !== String(c.rouletteSpinId)) {
      this.past.dataset.spin = String(c.rouletteSpinId);
      this.past.prepend(h('span', `is-${c.rouletteColor}`, String(c.rouletteNumber)));
      while (this.past.childElementCount > 9) this.past.lastElementChild?.remove();
    }
    for (const b of this.actions) enable(b, ready);
  }

  private drawWheel(angle: number): void {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    if (Math.abs(angle - this.wheelDrawn) < 1e-4 && this.wheel.width === Math.round(WHEEL_SIZE * dpr)) return;
    this.wheelDrawn = angle;
    this.wheel.width = this.wheel.height = Math.round(WHEEL_SIZE * dpr);
    const g = this.wheel.getContext('2d');
    if (!g) return;
    const r = WHEEL_SIZE / 2;
    g.setTransform(dpr, 0, 0, dpr, r * dpr, r * dpr);
    const disc = (radius: number, fill: string): void => {
      g.beginPath();
      g.arc(0, 0, radius, 0, Math.PI * 2);
      g.fillStyle = fill;
      g.fill();
    };
    disc(r - 1, '#5a3413');
    disc(r - 8, '#d9ab4c');
    const step = (Math.PI * 2) / WHEEL.length;
    g.save();
    g.rotate(angle);
    g.font = '700 10px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    WHEEL.forEach((n, i) => {
      g.save();
      g.rotate(i * step);
      g.beginPath();
      g.moveTo(0, 0);
      g.arc(0, 0, r - 10, -Math.PI / 2 - step / 2, -Math.PI / 2 + step / 2);
      g.closePath();
      g.fillStyle = n === 0 ? '#138a55' : REDS.has(n) ? '#b81f30' : '#17181d';
      g.fill();
      g.strokeStyle = 'rgba(232,190,100,0.6)';
      g.lineWidth = 0.7;
      g.stroke();
      g.fillStyle = '#ffffff';
      g.fillText(String(n), 0, -r + 21);
      g.restore();
    });
    g.restore();
    disc(r - 44, '#3c2410');
    disc(r - 47, '#0d4a34');
    // Pointer
    g.beginPath();
    g.moveTo(-8, -r + 1);
    g.lineTo(8, -r + 1);
    g.lineTo(0, -r + 15);
    g.closePath();
    g.fillStyle = '#fff3d0';
    g.fill();
  }
}

/* ------------------------------------------------------------------ */
/* Controller                                                          */
/* ------------------------------------------------------------------ */

interface ShopCard {
  item: ShopItemSpec;
  root: HTMLElement;
  buy: HTMLButtonElement;
  stock: HTMLElement | null;
  hint: HTMLElement;
}

/** One key-bound stealth action in the bottom tray. */
interface StealthSlot {
  root: HTMLElement;
  value: HTMLElement;
}

const MAX_TOASTS = 5;
const RING = 2 * Math.PI * 25;

class HudController implements IHudController {
  private readonly root = h('div', 'rr-hud');
  private readonly minimap = new Minimap();
  private phase: GamePhase | null = null;
  private vignette = 0;
  private crossKick = 0;
  private lastFrame = performance.now();
  private resetArmed = 0;

  /* title */
  private readonly titleScreen = h('section', 'rr-title');
  private readonly continueBtn: HTMLButtonElement;
  private readonly startBtn: HTMLButtonElement;
  private readonly titleSettings = h('div', 'rr-modal rr-title-settings');
  private readonly titlePanel: SettingsPanel;
  private readonly pausePanel: SettingsPanel;
  private readonly onEscape = (e: KeyboardEvent): void => {
    if (e.code === 'Escape' && !this.titleSettings.hidden) this.openTitleSettings(false);
  };

  /* gameplay */
  private readonly game = h('div', 'rr-game');
  private readonly badge = h('div', 'rr-badge');
  private readonly badgeText = h('strong');
  private readonly badgeSub = h('span');
  private readonly stars: HTMLElement[] = [];
  private readonly wanted = h('div', 'rr-wanted');
  private readonly heat = h('div', 'rr-heat');
  private readonly heatText = h('span');
  private readonly heatBar = h('div', 'rr-bar', h('i'));
  private readonly mapBadge = h('div', 'rr-map');
  private readonly rank = h('div', 'rr-rank');
  private readonly clock = h('div', 'rr-clock');
  private readonly clockText = h('strong');
  private readonly clockWarn = h('span');
  private readonly cash = h('strong');
  private readonly vault = h('strong');
  private readonly vaultRow = h('div', 'rr-row is-vault', h('span', '', '金庫'), this.vault);
  private readonly bag = h('div', 'rr-bag');
  private readonly bagWeight = h('span');
  private readonly bagValue = h('b');
  private readonly bagBar = h('div', 'rr-bar', h('i'));
  private readonly raid = h('div', 'rr-raid');
  private readonly raidTitle = h('strong');
  private readonly raidTime = h('span', 'rr-raid-time');
  private readonly raidLeft = h('b');
  private readonly raidWall = h('b');
  private readonly raidWallBar = h('div', 'rr-bar', h('i'));
  private readonly raidTurret = h('b');
  private readonly raidLoss = h('p');
  private readonly buff = h('div', 'rr-buff');
  private readonly bed = h('div', 'rr-bed');
  private bedReady = false;
  private readonly onBedKey = (e: KeyboardEvent): void => {
    const pick = this.bedReady && !e.repeat ? BED_OPTIONS.find((o) => o.code === e.code) : undefined;
    if (pick) this.cb.onSleepToHour(pick.hour);
  };
  private readonly targets = h('div', 'rr-panel rr-targets');
  private readonly targetRows = new Map<EnterableBuildingId, HTMLElement>();
  private readonly muteBtns: HTMLButtonElement[] = [];
  private readonly crosshair = h('div', 'rr-crosshair', h('i'), h('i'), h('i'), h('i'), h('b'));
  private readonly clerk = h('div', 'rr-clerk');
  private readonly clerkText = h('span');
  private readonly clerkBar = h('div', 'rr-bar', h('i'));
  private readonly prompt = h('div', 'rr-prompt');
  private readonly promptLabel = h('strong');
  private readonly promptHint = h('span');
  private readonly promptKey = h('span', 'rr-prompt-key');
  private readonly promptArc: SVGCircleElement;
  private readonly promptMask = h('span', 'rr-mask-badge', '要マスク');
  private readonly exchange = h('div', 'rr-exchange');
  private readonly exchangeTag = h('span', 'rr-exchange-tag');
  private readonly exchangeRest = h('span', 'rr-exchange-rest');
  private readonly exchangeCount = h('strong');
  private readonly exchangeGoal = h('span');
  private readonly exchangeNotes: HTMLElement[] = [];
  private readonly exchangeWatch = h('span', 'rr-exchange-watch');
  private readonly mapRing = h('div', 'rr-minimap', this.minimap.canvas);
  /** Seconds the badge lingers after a payout so the total lands before it goes. */
  private paidFor = 0;
  private readonly vehiclePrompt = h('div', 'rr-vehicle-prompt');
  private readonly subdue = h('div', 'rr-subdue');
  private readonly stealth = h('div', 'rr-stealth');
  private readonly stealthSlots: Record<'shout' | 'tie' | 'silencer' | 'smoke' | 'medkit', StealthSlot>;
  private readonly hp = meter('HP', 'is-hp');
  private readonly armor = meter('アーマー', 'is-armor');
  private readonly stamina = meter('スタミナ', 'is-stamina');
  private readonly weapon = h('div', 'rr-weapon');
  private readonly weaponName = h('span', 'rr-weapon-name');
  private readonly ammoMag = h('strong');
  private readonly ammoReserve = h('span');
  private readonly weaponHint = h('p', 'rr-weapon-hint');
  private readonly reloadBar = h('div', 'rr-bar rr-reload', h('i'));
  private readonly slots: Array<{ id: WeaponId; el: HTMLElement }> = [];
  private readonly speedo = h('div', 'rr-speedo');
  private readonly speed = h('strong');
  private readonly speedBar = h('div', 'rr-bar', h('i'));
  private readonly boost = h('span', 'rr-boost', 'BOOST');
  private readonly turbo = h('span', 'rr-turbo', 'TURBO');
  private readonly vignetteEl = h('div', 'rr-vignette');
  private readonly toasts = h('div', 'rr-toasts');

  /* modals */
  private readonly inventory: InventoryPanel;
  private readonly search: SearchPanel;
  private readonly casino: CasinoPanel;
  private readonly shop = h('section', 'rr-modal rr-shop');
  private readonly shopCash = h('strong');
  private readonly shopTitle = h('h2');
  private readonly shopLine = h('p');
  private readonly tabBtns = new Map<ShopTab, HTMLButtonElement>();
  private tab: ShopTab = 'all';
  private readonly cards: ShopCard[] = [];
  private readonly caught = h('section', 'rr-modal rr-caught');
  private readonly caughtLoot = h('strong');
  private readonly caughtCash = h('strong');
  private readonly caughtTime = h('span');
  private readonly caughtBar = h('div', 'rr-bar', h('i'));
  private readonly bribeBtn: HTMLButtonElement;
  private readonly bribeCost = h('small');
  private readonly pause = h('section', 'rr-modal rr-pause');
  private readonly resetBtn: HTMLButtonElement;
  private readonly savedAt = h('small');
  private readonly over = h('section', 'rr-modal rr-over');

  constructor(container: HTMLElement, private readonly cb: HudCallbacks) {
    this.startBtn = button('新規スタート', 'is-primary is-large', cb.onStartNewGame);
    this.continueBtn = button('続きから', 'is-large', cb.onContinueGame);
    this.bribeBtn = button('賄賂', 'is-gold', () => cb.onCaughtChoice('bribe'));
    this.resetBtn = button('セーブを削除', 'is-ghost is-danger', () => this.requestReset());
    this.titlePanel = new SettingsPanel(cb);
    this.inventory = new InventoryPanel(cb);
    this.search = new SearchPanel(cb);
    this.casino = new CasinoPanel(cb);
    this.pausePanel = new SettingsPanel(cb);
    const slot = (key: string, label: string): StealthSlot => {
      const value = h('b');
      const root = h('div', 'rr-stealth-slot', h('kbd', '', key), h('span', '', label), value);
      this.stealth.append(root);
      return { root, value };
    };
    this.stealthSlots = { shout: slot('Q', '威嚇'), tie: slot('T', '結束バンド'), silencer: slot('X', 'サプレッサー'), smoke: slot('G', 'スモーク'), medkit: slot('H', '救急キット') };

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 56 56');
    const circle = (cls: string): SVGCircleElement => {
      const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('cx', '28');
      c.setAttribute('cy', '28');
      c.setAttribute('r', '25');
      c.setAttribute('class', cls);
      svg.append(c);
      return c;
    };
    circle('track');
    this.promptArc = circle('arc');
    this.promptArc.style.strokeDasharray = `${RING}`;
    this.promptArc.style.strokeDashoffset = `${RING}`;
    this.prompt.append(h('div', 'rr-prompt-ring', svg, this.promptKey), h('div', 'rr-prompt-text', this.promptLabel, this.promptHint), this.promptMask);

    this.buildTitle();
    this.buildGameplay();
    this.buildShop();
    this.buildCaught();
    this.buildPause();
    this.buildOver();

    this.toasts.setAttribute('role', 'status');
    this.toasts.setAttribute('aria-live', 'polite');
    this.root.lang = 'ja';
    this.root.append(this.vignetteEl, this.game, this.titleScreen, this.search.root, this.inventory.root, this.casino.root, this.shop, this.caught, this.pause, this.over, this.toasts);
    for (const el of [this.game, this.titleScreen, this.search.root, this.inventory.root, this.casino.root, this.shop, this.caught, this.pause, this.over]) el.hidden = true;
    for (const [el, label] of [[this.shop, '闇市場'], [this.caught, '警察に包囲された'], [this.pause, 'ポーズメニュー'], [this.over, 'ゲームオーバー']] as const) dialog(el, label);
    window.addEventListener('keydown', this.onBedKey);
    window.addEventListener('keydown', this.onEscape);
    container.append(this.root);
  }

  /* ------------------------------ build ------------------------------ */

  private muteButton(cls: string): HTMLButtonElement {
    const b = button('', `rr-mute ${cls}`, this.cb.onToggleMute);
    this.muteBtns.push(b);
    return b;
  }

  private buildTitle(): void {
    const steps = h('ol', 'rr-steps');
    for (const [n, title, body] of [
      ['①', '下見して盗む', '[M] でマスク、[Q] で威嚇。商品から金塊まで奪う'],
      ['②', '故買屋で売る', '盗品は $ の印へ。装備・家・事業に投資しよう'],
      ['③', 'おうちを守る', '深夜0時に襲撃隊が来る。金庫と防壁で備えよう']
    ]) {
      const p = h('p');
      setKeyed(p, body);
      steps.append(h('li', '', h('span', 'rr-step-no', n), h('div', '', h('strong', '', title), p)));
    }
    this.titleScreen.append(
      h(
        'div',
        'rr-title-main',
        h('h1', '', h('span', 'rr-logo', 'ROB RUN'), h('span', 'rr-logo-sub', h('i', '', '//'), ' LOOTY BAY')),
        h('p', 'rr-lead', '陽光まぶしい海辺の街で、一攫千金の大仕事を。'),
        steps,
        h('div', 'rr-title-actions', this.startBtn, this.continueBtn, button('設定', 'is-ghost is-settings', () => this.openTitleSettings(true)))
      ),
      h('aside', 'rr-panel rr-title-controls', h('h2', '', '操作方法'), controlsList()),
      this.titleSettings
    );
    this.titleSettings.hidden = true;
    this.titleSettings.tabIndex = -1;
    this.titleSettings.setAttribute('role', 'dialog');
    this.titleSettings.setAttribute('aria-modal', 'true');
    this.titleSettings.setAttribute('aria-label', '設定');
    this.titleSettings.append(h('div', 'rr-sheet', h('h2', '', '設定'), this.titlePanel.root, h('footer', '', button('閉じる', 'is-primary', () => this.openTitleSettings(false)))));
    this.titleSettings.addEventListener('pointerdown', (e) => {
      if (e.target === this.titleSettings) this.openTitleSettings(false);
    });
  }

  private openTitleSettings(open: boolean): void {
    show(this.titleSettings, open);
    if (open) this.titleSettings.focus({ preventScroll: true });
  }

  private buildGameplay(): void {
    for (let i = 0; i < 4; i++) {
      const s = h('i', '', '★');
      this.stars.push(s);
      this.wanted.append(s);
    }
    this.badge.append(h('span', 'rr-badge-dot'), h('div', '', this.badgeText, this.badgeSub));
    this.heat.append(this.heatText, this.heatBar);
    const topLeft = h('div', 'rr-corner is-tl', h('div', 'rr-place', this.mapBadge, this.rank), h('div', 'rr-panel rr-status', this.badge, this.wanted), this.heat);

    this.clock.append(this.clockText, this.clockWarn);
    const bagPill = h('div', 'rr-pill');
    setKeyed(bagPill, '[Tab] インベントリ');
    this.bag.append(h('div', 'rr-row', h('span', '', 'バッグ'), this.bagValue, this.bagWeight), this.bagBar, bagPill);
    for (const id of TARGETS) {
      const chip = h('span', 'rr-target', BUILDING_LABEL[id]);
      this.targetRows.set(id, chip);
      this.targets.append(chip);
    }
    const purse = h('div', 'rr-panel rr-purse', h('div', 'rr-row is-cash', h('span', '', '所持金'), this.cash), this.vaultRow, this.bag);
    const topRight = h('div', 'rr-corner is-tr', this.clock, purse, this.targets);

    const cell = (label: string, value: HTMLElement, bar: HTMLElement | null = null): HTMLElement => h('div', '', h('span', '', label), value, bar);
    this.raid.setAttribute('role', 'status');
    this.raid.append(h('header', '', this.raidTitle, this.raidTime), h('div', 'rr-raid-cells', cell('残り襲撃隊', this.raidLeft), cell('防壁', this.raidWall, this.raidWallBar), cell('タレット', this.raidTurret)), this.raidLoss);
    for (const o of BED_OPTIONS) {
      const b = button('', 'is-small', () => this.cb.onSleepToHour(o.hour));
      b.append(h('kbd', '', o.key), o.label);
      this.bed.append(b);
    }

    const bottomLeft = h('div', 'rr-corner is-bl', this.mapRing, this.muteButton('is-compact'));

    for (const { id, key, short } of WEAPONS) {
      const el = h('span', 'rr-slot', h('kbd', '', key), short);
      this.slots.push({ id, el });
    }
    this.weapon.append(
      h('div', 'rr-slots', ...this.slots.map((s) => s.el)),
      h('div', 'rr-ammo', this.weaponName, h('div', '', this.ammoMag, this.ammoReserve)),
      this.reloadBar,
      this.weaponHint
    );
    this.speedo.append(h('div', 'rr-speed-row', this.speed, h('span', '', 'km/h'), h('div', 'rr-speed-tags', this.boost, this.turbo)), this.speedBar);
    const bottomRight = h('div', 'rr-corner is-br', this.speedo, h('div', 'rr-panel rr-vitals', this.weapon, this.hp.root, this.armor.root, this.stamina.root, this.buff));

    this.clerk.append(this.clerkText, this.clerkBar);
    const notes = h('div', 'rr-notes');
    for (let i = 0; i < EXCHANGE_NOTES; i++) {
      const n = h('i');
      this.exchangeNotes.push(n);
      notes.append(n);
    }
    this.exchange.append(
      h('div', 'rr-exchange-head', this.exchangeTag, this.exchangeWatch),
      h('div', 'rr-exchange-sum', this.exchangeCount, this.exchangeGoal, this.exchangeRest),
      notes
    );
    const centre = h('div', 'rr-centre', this.exchange, this.prompt, this.bed, this.vehiclePrompt, this.stealth);
    this.game.append(this.crosshair, h('div', 'rr-focus', this.subdue, this.clerk), centre, this.raid, topLeft, topRight, bottomLeft, bottomRight);
  }

  private buildShop(): void {
    const grid = h('div', 'rr-shop-grid');
    for (const item of SHOP_CATALOG) {
      const buy = button('', 'rr-buy', () => this.cb.onBuyItem(item.id));
      const stock = item.repeatable ? h('span', 'rr-stock') : null;
      const hint = h('p', 'rr-need');
      const root = h(
        'article',
        `rr-item is-${item.category}`,
        h('header', '', h('span', 'rr-tag', CATEGORY_LABEL[item.category]), stock, h('span', 'rr-price', item.price > 0 ? money(item.price) : '初期装備')),
        h('h3', '', item.name),
        h('p', '', item.description),
        hint,
        buy
      );
      this.cards.push({ item, root, buy, stock, hint });
      grid.append(root);
    }
    const tabs = h('div', 'rr-tabs');
    tabs.setAttribute('role', 'tablist');
    for (const t of SHOP_TABS) {
      const b = h('button', 'rr-tab', t.label);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.addEventListener('click', () => {
        b.blur();
        this.selectTab(t.id);
      });
      this.tabBtns.set(t.id, b);
      tabs.append(b);
    }
    this.selectTab('all');
    this.shop.append(
      h(
        'div',
        'rr-sheet rr-terminal',
        h('header', 'rr-sheet-head', h('div', '', this.shopTitle, this.shopLine), h('div', 'rr-wallet', h('span', '', '使えるお金'), this.shopCash)),
        tabs,
        grid,
        h('footer', '', button('閉じる', 'is-ghost', this.cb.onCloseShop))
      )
    );
  }

  private selectTab(tab: ShopTab): void {
    this.tab = tab;
    const holds = SHOP_TABS.find((t) => t.id === tab)?.holds ?? [];
    for (const [id, b] of this.tabBtns) {
      toggle(b, 'is-active', id === tab);
      b.setAttribute('aria-selected', String(id === tab));
    }
    for (const c of this.cards) show(c.root, holds.includes(c.item.category));
  }

  private buildCaught(): void {
    this.bribeBtn.append(this.bribeCost);
    const surrender = button('投降', 'is-ghost', () => this.cb.onCaughtChoice('surrender'));
    surrender.append(h('small', '', '盗品と所持金を没収。金庫は無事'));
    const fight = button('抵抗', 'is-danger', () => this.cb.onCaughtChoice('fight'));
    fight.append(h('small', '', '強行突破。手配は続く'));
    this.caught.append(
      h(
        'div',
        'rr-sheet',
        h('h2', '', '包囲された！'),
        h('div', 'rr-countdown', this.caughtTime, this.caughtBar),
        h('div', 'rr-risk', h('div', '', h('span', '', '失う盗品'), this.caughtLoot), h('div', '', h('span', '', '失う所持金'), this.caughtCash)),
        h('div', 'rr-choices', surrender, this.bribeBtn, fight)
      )
    );
  }

  private buildPause(): void {
    const save = button('セーブする', '', this.cb.onManualSave);
    save.append(this.savedAt);
    this.pause.append(
      h(
        'div',
        'rr-sheet is-wide',
        h('header', 'rr-sheet-head', h('h2', '', 'ポーズ中'), h('div', 'rr-pause-actions', button('ゲームに戻る', 'is-primary', this.cb.onResume), save, button('タイトルに戻る', 'is-ghost', this.cb.onReturnToTitle))),
        h('div', 'rr-columns', h('section', '', h('h3', '', '設定'), this.pausePanel.root), h('section', '', h('h3', '', '操作方法'), controlsList(), tipsList())),
        h('footer', '', this.resetBtn)
      )
    );
  }

  private buildOver(): void {
    this.over.append(
      h(
        'div',
        'rr-sheet',
        h('h2', '', '計画失敗'),
        h('p', '', 'レニーが次の仕事を用意している。おうちから立て直そう。'),
        h('div', 'rr-pause-actions', button('続きから', 'is-primary', this.cb.onContinueGame), button('新規スタート', 'is-ghost', this.cb.onStartNewGame))
      )
    );
  }

  /** Two-step confirmation: the first press arms the button for four seconds. */
  private requestReset(): void {
    if (this.resetArmed) {
      this.disarmReset();
      this.cb.onResetSave();
      this.pushToast('セーブデータを削除しました', 'warning');
      return;
    }
    setText(this.resetBtn, 'もう一度押すと完全に削除');
    this.resetBtn.classList.add('is-armed');
    this.resetArmed = window.setTimeout(() => this.disarmReset(), 4000);
  }

  private disarmReset(): void {
    window.clearTimeout(this.resetArmed);
    this.resetArmed = 0;
    setText(this.resetBtn, 'セーブを削除');
    this.resetBtn.classList.remove('is-armed');
  }

  /* ------------------------------ toasts ------------------------------ */

  private pushToast(message: string, tone: ToastTone): void {
    for (const el of this.toasts.children) {
      if ((el as HTMLElement).dataset.message === message && !el.classList.contains('is-leaving')) return;
    }
    const el = h('div', `rr-toast is-${tone}`);
    el.dataset.message = message;
    setKeyed(el, message);
    this.toasts.append(el);
    while (this.toasts.childElementCount > MAX_TOASTS) this.toasts.firstElementChild?.remove();
    window.setTimeout(() => {
      el.classList.add('is-leaving');
      window.setTimeout(() => el.remove(), 260);
    }, tone === 'danger' ? 4200 : 3200);
  }

  private handleEvents(events: GameEvent[]): void {
    const spoken = events.flatMap((e) => (e.type === 'toast' ? [e.message] : []));
    const homecoming = events.some((e) => e.type === 'extracted' || e.type === 'player_busted');
    // Autosaves are routine; only a save the player asked for deserves a banner
    const autosave = this.phase !== 'paused' && events.some((e) => e.type === 'saved');
    for (const e of events) {
      if (e.type === 'fence_sold') this.payOut(e.earned);
      if (e.type === 'toast') {
        if (!(autosave && e.message === 'セーブしました')) this.pushToast(e.message, e.tone);
      }
      else if (e.type === 'player_damaged') this.vignette = Math.min(1, this.vignette + 0.3 + e.amount / 60);
      else if (e.type === 'gunshot' && e.fromPlayer) this.crossKick = Math.min(16, this.crossKick + (e.suppressed ? 5 : e.weapon === 'shotgun' ? 13 : 7));
      else if (e.type === 'wanted_changed') {
        if (e.level > e.previous && !spoken.some((m) => m.includes('手配'))) this.pushToast(`手配度 ${'★'.repeat(e.level)}　警察が動いた！`, 'danger');
      } else if (!(spoken.length > 0 && NARRATED.has(e.type)) && !(e.type === 'map_changed' && homecoming)) {
        const t = describeEvent(e);
        if (t) this.pushToast(t.message, t.tone);
      }
    }
  }

  /* ------------------------------ frame ------------------------------- */

  update(s: GameSnapshot, events: GameEvent[], isMuted: boolean): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    if (s.phase !== this.phase) this.enterPhase(s.phase, s.shopMode);
    this.handleEvents(events);

    for (const b of this.muteBtns) {
      setText(b, isMuted ? 'サウンド：オフ' : 'サウンド：オン');
      if (b.getAttribute('aria-pressed') !== String(isMuted)) b.setAttribute('aria-pressed', String(isMuted));
    }

    this.vignette *= Math.exp(-2.6 * dt);
    const p = s.player;
    const lowHp = (s.phase === 'playing' || s.phase === 'looting') && p.hp < 35 ? 0.28 + 0.14 * Math.sin(now / 190) : 0;
    setVar(this.vignetteEl, 'opacity', Math.max(this.vignette, lowHp).toFixed(2));

    if (s.phase === 'title') {
      if (!this.titleSettings.hidden) this.titlePanel.sync(s.settings, isMuted);
      show(this.continueBtn, s.hasSaveData);
      toggle(this.continueBtn, 'is-primary', s.hasSaveData);
      toggle(this.startBtn, 'is-primary', !s.hasSaveData);
      return;
    }
    if (s.phase === 'paused') {
      this.pausePanel.sync(s.settings, isMuted);
      setText(this.savedAt, p.lastSavedAt === null ? 'まだ保存なし' : `最終 ${savedLabel(p.lastSavedAt)}`);
    }
    this.updateStatus(p);
    this.updatePlace(s);
    this.updateStealth(s);
    this.updateMoney(s);
    this.updateClock(s);
    this.updateCentre(s, dt);
    this.updateVitals(s);
    if (s.phase === 'playing' || s.phase === 'looting') this.minimap.draw(s);
    if (s.phase === 'inventory') this.inventory.update(s);
    if (s.phase === 'looting') this.search.update(s);
    if (s.phase === 'casino') this.casino.update(s);
    if (s.phase === 'shop') this.updateShop(s);
    if (s.phase === 'caught') this.updateCaught(s);
  }

  private enterPhase(phase: GamePhase, shopMode: GameSnapshot['shopMode']): void {
    this.phase = phase;
    show(this.titleSettings, false);
    if (phase === 'shop') this.selectTab(shopMode === 'garage' ? 'garage' : 'all');
    show(this.titleScreen, phase === 'title');
    show(this.game, phase !== 'title');
    show(this.search.root, phase === 'looting');
    show(this.inventory.root, phase === 'inventory');
    show(this.casino.root, phase === 'casino');
    if (phase === 'casino') this.casino.open();
    show(this.shop, phase === 'shop');
    show(this.caught, phase === 'caught');
    show(this.pause, phase === 'paused');
    show(this.over, phase === 'gameover');
    const live = phase === 'playing' || phase === 'looting';
    toggle(this.game, 'is-dimmed', !live);
    toggle(this.toasts, 'is-low', !live && phase !== 'title');
    if (this.resetArmed) this.disarmReset();
    // Focus the dialog itself, never a button: a held Space or E must not pick a choice.
    const sheet = {
      shop: this.shop, caught: this.caught, paused: this.pause, gameover: this.over, inventory: this.inventory.root, looting: this.search.root, casino: this.casino.root, title: null, playing: null
    }[phase];
    sheet?.focus({ preventScroll: true });
  }

  private updateStatus(p: PlayerState): void {
    const hot = p.isMasked || p.isCriminal;
    toggle(this.badge, 'is-criminal', hot);
    setText(this.badgeText, hot ? '犯罪者' : '民間人');
    setKeyed(this.badgeSub, p.isMasked ? 'MASKED [M]' : p.isCriminal ? 'UNMASKED [M]' : 'CIVILIAN [M]');
    toggle(this.wanted, 'is-active', p.wantedLevel > 0);
    this.stars.forEach((el, i) => toggle(el, 'is-on', i < p.wantedLevel));
    this.wanted.setAttribute('aria-label', `手配度 ${p.wantedLevel}`);
    show(this.heat, p.wantedLevel > 0);
    if (p.wantedLevel > 0) {
      toggle(this.heat, 'is-seen', p.hasLineOfSight);
      setText(this.heatText, p.hasLineOfSight ? '視認されています！' : `逃走中… 視界から外れろ！ ${Math.max(0, Math.ceil(p.heatCooldown))}秒`);
      setVar(this.heatBar, '--v', pct(p.heatCooldown, p.heatCooldownMax));
    }
  }

  private updatePlace(s: GameSnapshot): void {
    const map: MapId = s.currentMap;
    setText(this.mapBadge, { home: 'おうち / SAFEHOUSE', city: 'LOOTY BAY', casino: 'GOLDEN PALM' }[map]);
    toggle(this.mapBadge, 'is-home', map === 'home');
    toggle(this.mapBadge, 'is-casino', map === 'casino');
    setText(this.rank, s.stats.rankTitle);
    this.rank.title = s.stats.nextRankCash === null ? 'キャリア称号' : `キャリア称号　次は累計 ${money(s.stats.nextRankCash)}`;
    show(this.targets, map === 'city');
  }

  private updateStealth(s: GameSnapshot): void {
    const p = s.player;
    const live = s.phase === 'playing' && !p.inVehicleId;
    const fight = s.currentMap === 'home' && s.raid.active;
    show(this.stealth, live && (s.currentMap === 'city' || fight));
    show(this.subdue, live && Boolean(p.subduePrompt));
    if (p.subduePrompt) setKeyed(this.subdue, p.subduePrompt);
    const { shout, tie, silencer, smoke, medkit } = this.stealthSlots;
    show(shout.root, !fight);
    show(tie.root, !fight);
    toggle(medkit.root, 'is-off', p.medkitCount <= 0);
    toggle(medkit.root, 'is-hot', p.medkitCount > 0 && p.hp < p.maxHp * 0.5);
    setText(medkit.value, `×${p.medkitCount}`);
    const ready = p.shoutCooldown <= 0;
    toggle(shout.root, 'is-off', !ready);
    setText(shout.value, ready ? 'OK' : (Math.ceil(p.shoutCooldown * 10) / 10).toFixed(1));
    toggle(tie.root, 'is-off', p.zipTieCount <= 0);
    toggle(tie.root, 'is-hot', Boolean(p.subduePrompt));
    setText(tie.value, `×${p.zipTieCount}`);
    show(silencer.root, p.ownedTools.includes('suppressor'));
    toggle(silencer.root, 'is-on', p.suppressorAttached);
    setText(silencer.value, p.suppressorAttached ? 'ON' : 'OFF');
    toggle(smoke.root, 'is-off', p.smokeCount <= 0);
    setText(smoke.value, `×${p.smokeCount}`);
  }

  private updateMoney(s: GameSnapshot): void {
    const p = s.player;
    setText(this.cash, money(p.cash));
    toggle(this.cash, 'is-long', p.cash >= 1_000_000);
    show(this.vaultRow, p.hasHomeSafe);
    setText(this.vault, money(p.vaultCash));
    const load = p.maxLootWeight > 0 ? p.lootWeight / p.maxLootWeight : 0;
    setText(this.bagWeight, `${Math.round(p.lootWeight)} / ${p.maxLootWeight} kg`);
    setText(this.bagValue, load >= 0.98 ? '満杯！' : load >= 0.7 ? '重い！' : p.lootValue > 0 ? money(p.lootValue) : '');
    setVar(this.bagBar, '--v', pct(p.lootWeight, p.maxLootWeight));
    toggle(this.bag, 'is-heavy', load >= 0.7);
    for (const [id, el] of this.targetRows) {
      toggle(el, 'is-done', s.stats.buildingsHit[id]);
      toggle(el, 'is-alarm', s.alarms[id]);
      toggle(el, 'is-here', p.activeBuildingId === id);
    }
  }

  /** Clock badge, warning from nine in the evening, and the banner while the raid is on. */
  private updateClock(s: GameSnapshot): void {
    const { time, raid } = s;
    setText(this.clockText, `Day ${time.dayCount} · ${time.formatted}`);
    const late = !raid.active && time.hour >= RAID_WARNING_HOUR;
    toggle(this.clock, 'is-late', late);
    toggle(this.clock, 'is-raid', raid.active || (late && time.hoursUntilRaid <= 1));
    show(this.clockWarn, late || raid.active);
    if (raid.active) setText(this.clockWarn, '襲撃中');
    else if (late) {
      const minutes = Math.max(0, Math.ceil(time.hoursUntilRaid * 60));
      setText(this.clockWarn, `襲撃まで ${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`);
    }

    const on = raid.active && (s.phase === 'playing' || s.phase === 'looting');
    show(this.raid, on);
    toggle(this.toasts, 'is-raid', on);
    if (!on) return;
    setText(this.raidTitle, '深夜襲撃！ おうちを守れ');
    setText(this.raidTime, `残り ${Math.ceil(raid.timeLeftSec)}秒`);
    setText(this.raidLeft, `${raid.raidersAlive} / ${raid.raidersTotal}`);
    const hp = raid.barricadeMaxHp > 0 ? raid.barricadeHp / raid.barricadeMaxHp : 0;
    setText(this.raidWall, raid.barricadeTier === 0 ? '未設置' : raid.barricadeHp <= 0 ? '突破された' : `${Math.ceil(raid.barricadeHp)} / ${raid.barricadeMaxHp}`);
    show(this.raidWallBar, raid.barricadeTier > 0);
    setVar(this.raidWallBar, '--v', pct(raid.barricadeHp, raid.barricadeMaxHp));
    toggle(this.raidWallBar, 'is-heavy', hp < 0.35);
    setText(this.raidTurret, !raid.hasTurret ? '未設置' : raid.turretTargetPos ? '迎撃中' : '稼働中');
    toggle(this.raidTurret, 'is-on', raid.hasTurret);
    show(this.raidLoss, raid.stolenCashInFlight > 0);
    if (raid.stolenCashInFlight > 0) setText(this.raidLoss, `${money(raid.stolenCashInFlight)} を奪われた！ 逃げる前に倒せ`);
  }

  private updateCentre(s: GameSnapshot, dt: number): void {
    const p = s.player;
    const live = s.phase === 'playing';
    show(this.crosshair, live && !p.inVehicleId);
    this.crossKick *= Math.exp(-11 * dt);
    const gap = (p.isAiming ? 4 : 11) + p.moveSpeedRatio * (p.isAiming ? 4 : 9) + this.crossKick;
    setVar(this.crosshair, '--gap', `${gap.toFixed(1)}px`);
    toggle(this.crosshair, 'is-aim', p.isAiming);
    toggle(this.crosshair, 'is-dot', p.equippedWeapon === 'none' || s.camera.isFirstPerson);

    const clerks = p.totalClerkCountInBuilding;
    const showClerks = (live || s.phase === 'looting') && p.isMasked && clerks > 0 && !p.inVehicleId;
    show(this.clerk, showClerks);
    if (showClerks) {
      const alarmed = p.activeBuildingId ? s.alarms[p.activeBuildingId] : false;
      const ok = p.suppressedClerkCount >= clerks;
      toggle(this.clerk, 'is-ok', ok && !alarmed);
      toggle(this.clerk, 'is-alarm', alarmed);
      let call = 0;
      for (const n of s.npcs) if (n.role === 'clerk' && n.alive && n.buildingId === p.activeBuildingId) call = Math.max(call, n.alarmProgress);
      const count = `${p.suppressedClerkCount}/${clerks}`;
      setKeyed(this.clerkText, alarmed ? '通報済み！ 急いで脱出' : ok ? `店員制圧中 ${count}` : `[Q] 威嚇か銃で店員を止めろ！ 制圧 ${count}`);
      show(this.clerkBar, !alarmed && call > 0.01);
      setVar(this.clerkBar, '--v', pct(call, 1));
    }

    const a = live ? s.activeInteraction : null;
    const counting = this.updateExchange(s, a, dt);
    show(this.prompt, Boolean(a));
    if (a) {
      for (const st of ['prompt', 'progress', 'jammed', 'blocked']) toggle(this.prompt, `is-${st}`, a.status === st);
      setText(this.promptKey, a.status === 'blocked' ? '!' : 'E');
      // The exchange badge spells out the batch size, so the label need not repeat it
      setText(this.promptLabel, a.label.replace(/\s*\/?\s*\$[\d,]+ずつ/, '').replace(/\s*\(\s*\)/, ''));
      const needsMask = a.status === 'blocked' && !p.isMasked && (a.blockedReason ?? '').includes('マスク');
      show(this.promptMask, needsMask);
      toggle(this.prompt, 'is-mask', needsMask);
      if (needsMask) setText(this.promptKey, 'M');
      const raw = a.status === 'blocked' ? a.blockedReason ?? a.hint : a.status === 'jammed' ? 'ジャム解除！' : a.hint;
      // The badge above already spells out the batch size and what is left
      const hint = counting ? raw.replace(/^\[E\]\s*/, '').replace(/\s*\$[\d,]+ずつ.*$/, '') : raw.replace(/^\[E\]\s*/, '');
      setKeyed(this.promptHint, a.status === 'progress' && a.progress > 0 ? `${hint}　${Math.round(a.progress * 100)}%` : hint);
      const offset = (RING * (1 - Math.max(0, Math.min(1, a.progress)))).toFixed(1);
      if (this.promptArc.style.strokeDashoffset !== offset) this.promptArc.style.strokeDashoffset = offset;
    }
    this.bedReady = a !== null && a.status !== 'blocked' && s.nodes.find((n) => n.id === a.nodeId)?.type === 'home_bed';
    show(this.bed, this.bedReady);
    show(this.vehiclePrompt, live && Boolean(s.vehiclePrompt));
    if (s.vehiclePrompt) setKeyed(this.vehiclePrompt, s.vehiclePrompt);
  }

  /** Shows the batch being counted out at a fence. Returns whether the badge is up. */
  private updateExchange(s: GameSnapshot, a: ActiveInteraction | null, dt: number): boolean {
    const p = s.player;
    this.paidFor = Math.max(0, this.paidFor - dt);
    const type = a && a.status !== 'blocked' ? s.nodes.find((n) => n.id === a.nodeId)?.type : undefined;
    const fence = type === 'fence' || type === 'fence_premium';
    const active = a !== null && fence;
    const counting = active && a.status === 'progress';
    show(this.exchange, s.phase === 'playing' && (active || this.paidFor > 0));
    toggle(this.exchange, 'is-counting', counting);
    toggle(this.mapRing, 'is-watch', counting);

    let near = Infinity;
    if (active) {
      const reach = (v: { x: number; z: number }): void => {
        near = Math.min(near, Math.hypot(v.x - p.pos.x, v.z - p.pos.z));
      };
      for (const n of s.npcs) if (n.role === 'police' && n.alive && !n.seatedInVehicleId) reach(n.pos);
      for (const v of s.vehicles) if (v.kind === 'police' && v.occupantDriverId) reach(v.pos);
    }
    const danger = near < COP_NEAR;
    toggle(this.exchange, 'is-danger', danger);
    toggle(this.mapRing, 'is-danger', counting && danger);
    if (!active) return false;

    let total = 0;
    for (const i of p.lootBag) total += Math.round(i.value * (type === 'fence_premium' && PREMIUM_GOODS.has(i.category) ? PREMIUM_RATE : 1));
    const batch = Math.min(EXCHANGE_BATCH, total);
    const done = counting ? Math.max(0, Math.min(1, a.progress)) : 0;
    setText(this.exchangeTag, counting ? '現金カウント中' : '盗品を換金');
    setText(this.exchangeRest, total > batch ? `残り ${money(total)}` : 'これで最後');
    // Whole $100 bills, the way a counter ticks
    setText(this.exchangeCount, money(done >= 1 ? batch : Math.floor((batch * done) / 100) * 100));
    setText(this.exchangeGoal, ` / ${money(batch)}`);
    this.exchangeNotes.forEach((n, i) => toggle(n, 'is-on', done * EXCHANGE_NOTES >= i + 0.5));
    setText(this.exchangeWatch, danger ? `警官接近！ ${Math.round(near)}m` : 'ミニマップで警官を警戒');
    return true;
  }

  private payOut(amount: number): void {
    this.paidFor = 0.9;
    const el = h('span', 'rr-payout', `+${money(amount)}`);
    this.exchange.append(el);
    window.setTimeout(() => el.remove(), 900);
  }

  private updateVitals(s: GameSnapshot): void {
    const p = s.player;
    for (const [m, v, max] of [[this.hp, p.hp, p.maxHp], [this.armor, p.armor, p.maxArmor], [this.stamina, p.stamina, p.maxStamina]] as const) {
      setText(m.value, String(Math.max(0, Math.ceil(v))));
      setVar(m.bar, '--v', pct(v, max));
      toggle(m.root, 'is-low', max > 0 && v / max < 0.3);
    }
    show(this.buff, p.barBuffRemainingSec > 0);
    if (p.barBuffRemainingSec > 0) setText(this.buff, `バー効果　スタミナ +25%　${Math.floor(p.barBuffRemainingSec / 60)}:${String(Math.floor(p.barBuffRemainingSec % 60)).padStart(2, '0')}`);
    const car = p.inVehicleId ? s.vehicles.find((v) => v.id === p.inVehicleId) : undefined;
    show(this.speedo, Boolean(car));
    show(this.weapon, !car);
    if (car) {
      const kmh = Math.abs(car.speed) * 3.6;
      setText(this.speed, String(Math.round(kmh)));
      setVar(this.speedBar, '--v', pct(kmh, car.tuning.isSupercar ? 150 : [80, 104, 134][car.tuning.engineTier]));
      toggle(this.boost, 'is-on', car.boosting);
      show(this.turbo, car.hasTurbo);
      return;
    }
    const w = p.weaponState;
    const armed = p.equippedWeapon !== 'none';
    for (const slot of this.slots) {
      toggle(slot.el, 'is-active', p.equippedWeapon === slot.id);
      toggle(slot.el, 'is-locked', !p.ownedWeapons.includes(slot.id));
    }
    setText(this.weaponName, WEAPON_LABEL[p.equippedWeapon]);
    setText(this.ammoMag, armed ? String(w.magAmmo) : '–');
    setText(this.ammoReserve, armed ? ` / ${w.reserveAmmo}` : '');
    toggle(this.weapon, 'is-dry', armed && w.magAmmo === 0);
    toggle(this.weapon, 'is-low', armed && w.magAmmo > 0 && w.magAmmo <= w.magSize * 0.25);
    setVar(this.reloadBar, '--v', w.reloading ? pct(w.reloadProgress, 1) : pct(w.magAmmo, w.magSize));
    setKeyed(this.weaponHint, w.reloading ? 'リロード中…' : p.equippedWeapon === 'smg' || p.equippedWeapon === 'rifle' ? '[R] リロード　[V] 一人称ADS' : '[R] リロード');
  }

  private updateShop(s: GameSnapshot): void {
    const p = s.player;
    const garage = s.shopMode === 'garage';
    setText(this.shopTitle, garage ? 'ガレージ整備台' : 'レニーの闇市場');
    setText(this.shopLine, garage ? '工具は揃ってる。部品代は所持金と金庫から' : 'lenny@blackmarket:~$ 所持金で足りない分は金庫から支払う');
    const funds = p.cash + (p.hasHomeSafe ? p.vaultCash : 0);
    setText(this.shopCash, money(funds));
    const have = new Set<string>([...p.ownedTools, ...p.ownedWeapons, ...p.upgrades, ...p.ownedBusinesses]);
    for (const { item, root, buy, stock, hint } of this.cards) {
      const charges = item.id === 'zip_ties' ? p.zipTieCount : item.id === 'smoke_grenade' ? p.smokeCount : item.id === 'medkit' ? p.medkitCount : null;
      const cap = item.maxCharges ?? 0;
      const owned = !item.repeatable && (have.has(item.id) || (item.id === 'bag_mk2' && p.maxLootWeight >= 85));
      const full = charges !== null ? charges >= cap : item.id === 'armor_vest' && p.armor >= p.maxArmor;
      const missing = owned ? undefined : item.requires?.find((r) => !have.has(r));
      // Parts are fitted at the bench, everything else ships through the laptop
      const elsewhere = !owned && (item.category === 'vehicle') !== garage;
      const affordable = funds >= item.price;
      const locked = Boolean(missing) || elsewhere;
      toggle(root, 'is-owned', owned);
      toggle(root, 'is-locked', locked);
      toggle(root, 'is-poor', !owned && !full && !affordable);
      if (stock) setText(stock, charges !== null ? `所持 ${charges}/${cap}` : item.id === 'armor_vest' ? `${Math.round(p.armor)}/${p.maxArmor}` : '');
      const need = missing ? `${REQUIRE_LABEL[missing] ?? SHOP_CATALOG.find((c) => c.id === missing)?.name ?? missing}が必要` : elsewhere ? (garage ? 'ノートPCで購入できる' : 'ガレージ整備台で取付') : '';
      show(hint, need !== '');
      if (need) setText(hint, need);
      setText(buy, owned ? '所持済み' : missing ? 'ロック中' : elsewhere ? 'ここでは買えない' : full ? '満タン' : affordable ? '購入する' : `あと ${money(item.price - funds)}`);
      const disabled = owned || full || locked || !affordable;
      if (buy.disabled !== disabled) buy.disabled = disabled;
    }
  }

  private updateCaught(s: GameSnapshot): void {
    const o = s.caughtOffer;
    if (!o) return;
    setText(this.caughtLoot, money(o.lootAtRiskValue));
    setText(this.caughtCash, money(o.cashAtRisk));
    setText(this.caughtTime, `残り ${Math.max(0, o.timeRemainingSec).toFixed(1)} 秒`);
    setVar(this.caughtBar, '--v', pct(o.timeRemainingSec, o.totalTimeSec));
    setText(this.bribeCost, o.canAffordBribe ? `${money(o.bribeCost)} で見逃してもらう` : `${money(o.bribeCost)} 必要（資金不足）`);
    if (this.bribeBtn.disabled === o.canAffordBribe) this.bribeBtn.disabled = !o.canAffordBribe;
  }

  dispose(): void {
    window.clearTimeout(this.resetArmed);
    window.removeEventListener('keydown', this.onEscape);
    window.removeEventListener('keydown', this.onBedKey);
    this.titlePanel.dispose();
    this.pausePanel.dispose();
    this.minimap.dispose();
    this.root.remove();
  }
}

export function createHudController(container: HTMLElement, callbacks: HudCallbacks): IHudController {
  return new HudController(container, callbacks);
}
