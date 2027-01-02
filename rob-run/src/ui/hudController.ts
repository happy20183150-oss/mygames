import './styles.css';
import {
  DEFAULT_KEYBINDS,
  SHOP_CATALOG,
  formatKeyCode,
  getLootIconKey,
  type ActiveInteraction,
  type BaccaratBetSide,
  type CasinoGameKind,
  type ContainerSlot,
  type EnterableBuildingId,
  type GameEvent,
  type GamePhase,
  type GameSettings,
  type GameSnapshot,
  type GirlsBarDrinkId,
  type GirlsBarGirlId,
  type GirlsBarState,
  type GraphicsQuality,
  type HudCallbacks,
  type IHudController,
  type DolubakoItem,
  type JugglerDenom,
  type KeyAction,
  type KeybindMap,
  type LoadingOverlayState,
  type LootCategory,
  type LootItem,
  type LootRarity,
  type MapId,
  type NpcArchetype,
  type PlayerState,
  type PokerState,
  type RouletteBetType,
  type ShopCategory,
  type ShopItemSpec,
  type ToastTone,
  type ToolId,
  type WantedBoardState,
  type WeaponId
} from '../types/contracts';
import { rouletteStake } from '../visuals/cityBuilder';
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

/** The player's current bindings. Copy is written with the default keys and shown with these. */
let binds: KeybindMap = { ...DEFAULT_KEYBINDS };
let bindsVersion = 0;
const keyLabel = (action: KeyAction): string => formatKeyCode(binds[action]);
/** Default cap as written in the copy, e.g. "E" or "Tab", to its action. Cabinet keys reuse walking keys, so they stay out. */
const CAP_ACTION = new Map<string, KeyAction>(
  (Object.keys(DEFAULT_KEYBINDS) as KeyAction[]).filter((a) => !a.startsWith('juggler')).map((a) => [formatKeyCode(DEFAULT_KEYBINDS[a]), a])
);

/** Adopts changed bindings. Returns whether caps on screen need repainting. */
function adoptBinds(next: Partial<KeybindMap> | undefined): boolean {
  const merged = { ...DEFAULT_KEYBINDS, ...next };
  if ((Object.keys(merged) as KeyAction[]).every((a) => merged[a] === binds[a])) return false;
  binds = merged;
  bindsVersion++;
  return true;
}

/** Renders "[E] 長押し" with real key caps, showing whatever key the action is bound to. */
function setKeyed(el: Element, value: string): void {
  const key = `${bindsVersion}|${value}`;
  if (textCache.get(el) === key) return;
  textCache.set(el, key);
  (el as HTMLElement).dataset.keyed = value;
  el.replaceChildren(...value.split(/(\[[^\s\]]{1,5}\])/).filter(Boolean).map((part) => {
    if (!/^\[.+\]$/.test(part)) return part;
    const cap = part.slice(1, -1);
    const action = CAP_ACTION.get(cap);
    return h('kbd', '', action ? keyLabel(action) : cap);
  }));
}

/** A lone key cap that follows its action's binding. */
function keyCap(action: KeyAction): HTMLElement {
  const el = h('kbd', '', keyLabel(action));
  el.dataset.action = action;
  return el;
}

function repaintKeys(root: HTMLElement): void {
  for (const el of root.querySelectorAll<HTMLElement>('[data-keyed]')) setKeyed(el, el.dataset.keyed ?? '');
  for (const el of root.querySelectorAll<HTMLElement>('[data-action]')) el.textContent = keyLabel(el.dataset.action as KeyAction);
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
/** Image shipped next to the page, wherever the page is hosted. */
function picture(path: string, cls: string): HTMLImageElement {
  const img = h('img', cls);
  img.src = new URL(`textures/${path}.png`, document.baseURI).href;
  img.alt = '';
  img.draggable = false;
  img.decoding = 'async';
  return img;
}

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
  ['[マウス]', '視点'],
  ['[左クリック]', '射撃'],
  ['[右クリック]', '構え'],
  ['[Z] [K]', 'パンチ・キック'],
  ['[M]', 'マスクの着脱'],
  ['[E]', '盗む・調べる（長押し）'],
  ['[Q]', '大声で威嚇（店員を制圧）'],
  ['[T]', '結束バンドで拘束／背後から制圧'],
  ['[X]', 'サプレッサーの着脱'],
  ['[G]', 'スモークグレネード'],
  ['[F]', '車・バイクの乗り降り'],
  ['[Shift]', 'ダッシュ・ブースト'],
  ['[Space]', 'ジャンプ・ハンドブレーキ'],
  ['[C]', 'しゃがむ'],
  ['[B]', '武器ホイール'],
  ['[N]', '銃の出し入れ'],
  ['[1]〜[4] [R]', '武器の切替・リロード'],
  ['[V]', '一人称ADS（SMG・小銃）'],
  ['[Tab]', 'インベントリ'],
  ['[H]', '救急キットで回復'],
  ['[U]', 'サウンドのオン・オフ'],
  ['[Esc]', 'ポーズ・設定']
];

/** Break-in routes worth knowing, shown under the controls in the pause menu. */
const TIPS: Array<{ icon: string; title: string; body: string }> = [
  { icon: '割', title: 'ガラス破壊（銃・車突入）', body: '銃撃や車の突入で割って侵入。轟音で気づかれる' },
  { icon: '鍵', title: '裏口ピッキング侵入', body: '赤ランプの扉で [E] 長押し9秒（ロックピック3.8秒）' },
  { icon: '守', title: '深夜0時の襲撃', body: '防壁・タレットで備え、現金は金庫へ。寝ずに迎え撃つこともできる' }
];

/** Shown in turn on the loading screen. */
const LOADING_TIPS = [
  'マスクなしでは何も盗めない。店に入る前に [M]',
  '[Q] の威嚇で店員は手を上げる。数秒ごとにかけ直そう',
  'ブレーカーを落とすと、その建物のカメラが45秒止まる',
  '裏口は通りから見えない。ロックピックがあれば3.8秒',
  'バッグが重いほど足は遅くなる。欲張る前に故買屋へ',
  '[G] の煙幕は警官の視線を切る。追われたら路地へ',
  '深夜0時には襲撃隊が来る。現金は家の金庫へ移しておこう',
  '地図に店の名前は載っていない。看板を見て街を覚えよう',
  'メダルは下皿とドル箱に残る。席を離れる前に回収しよう',
  'ドル箱は計数機でレシートに、レシートは景品交換所で金景品に換わる',
  '[B] の武器ホイールで素手に戻せる。街で銃を見せると通報される',
  '操作キーは設定の「キー配置」で変更できる。マウスのボタンも使える'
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
  shell_office: 'ハーバー社',
  girls_bar: 'ガールズバー'
};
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
  mini_drill: 'ミニドリル', car_engine_1: 'スポーツエンジン', car_engine_2: 'V8ツインターボ', home_safe: '小型金庫', house_tier_1: '中級ハウス', barricade_wood: '木製バリケード', garage_expand_1: 'ガレージ拡張'
};
/** The two sleeps offered at the bed. Keys work while the pointer is captured, clicks once it is free. */
const BED_OPTIONS: Array<{ code: string; key: string; hour: number; label: string }> = [
  { code: 'KeyZ', key: 'Z', hour: 7, label: '朝07:00まで寝る' },
  { code: 'KeyJ', key: 'J', hour: 23.5, label: '23:30まで待つ(襲撃準備)' }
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
      return { message: { city: 'PALM BAY に到着', home: 'おうちに戻った', casino: 'ゴールデンパームへようこそ' }[e.map], tone: 'info' };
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
    case 'brawl_result':
      return { message: e.fine > 0 ? `${e.message}　−${money(e.fine)}` : e.message, tone: e.victory && e.fine <= 0 ? 'success' : 'danger' };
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
  { id: 'ultra', label: 'ウルトラ', note: '超高精細' },
  { id: 'high', label: '高画質', note: '自動調整' },
  { id: 'standard', label: '標準', note: '軽量' }
];
/** Keys a focused slider needs; the game swallows them globally otherwise. */
const SLIDER_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

/** Every binding, grouped the way the settings list shows them. */
const KEY_GROUPS: Array<{ title: string; keys: Array<[KeyAction, string]> }> = [
  { title: '移動・基本', keys: [
    ['moveForward', '前進'], ['moveBack', '後退'], ['moveLeft', '左へ移動'], ['moveRight', '右へ移動'], ['sprint', 'ダッシュ・ブースト'],
    ['jump', 'ジャンプ・ハンドブレーキ'], ['crouch', 'しゃがむ'], ['interact', '盗む・調べる'], ['vehicle', '車の乗り降り']
  ] },
  { title: 'ステルス・戦闘', keys: [
    ['fire', '射撃'], ['aim', '構え'], ['meleePunch', 'パンチ'], ['meleeKick', 'キック'],
    ['mask', 'マスクの着脱'], ['shout', '大声で威嚇'], ['subdue', '拘束・背後から制圧'], ['suppressor', 'サプレッサー'], ['smoke', 'スモーク'],
    ['weaponWheel', '武器ホイール'], ['holster', '銃の出し入れ'], ['reload', 'リロード'], ['firstPerson', '一人称ADS']
  ] },
  { title: '装備・UI', keys: [
    ['weapon1', 'ピストル'], ['weapon2', 'SMG'], ['weapon3', 'ショットガン'], ['weapon4', 'ライフル'], ['medkit', '救急キット'],
    ['inventory', 'インベントリ'], ['mute', 'サウンドのオン・オフ']
  ] },
  { title: 'カジノ・ジャグラー', keys: [
    ['jugglerInsertMedal', 'メダル投入'], ['jugglerMaxBet', 'MAX BET'], ['jugglerSingleBet', '1 BET'], ['jugglerLever', 'レバー'],
    ['jugglerStop1', '左停止'], ['jugglerStop2', '中停止'], ['jugglerStop3', '右停止'], ['jugglerEject', '精算（赤ボタン）'],
    ['jugglerCashIn1k', '$1,000投入'], ['jugglerCashIn10k', '$10,000投入'], ['jugglerDispense', 'メダル貸出'], ['jugglerCardEject', 'カード返却'],
    ['jugglerDolubako', 'ドル箱'], ['casinoLeave', '席を立つ']
  ] }
];
/** Casino keys only listen while seated, so they may repeat walking keys. All others are live together. */
const keyContext = (a: KeyAction): boolean => a.startsWith('juggler') || a === 'casinoLeave';
/** System and browser keys that would be lost or dangerous as controls. */
const UNBINDABLE = /^(Meta|OS|F\d|ContextMenu|PrintScreen|Power|Sleep|WakeUp|Unidentified)/;

/** Click a cap, press a key or mouse button. One already taken trades places, so nothing is ever left unbound. */
class KeybindPanel {
  readonly root = h('div', 'rr-binds');
  private readonly caps = new Map<KeyAction, HTMLButtonElement>();
  private readonly note = h('p', 'rr-binds-note');
  private readonly resetBtn: HTMLButtonElement;
  private current: KeybindMap = { ...DEFAULT_KEYBINDS };
  private capturing: KeyAction | null = null;
  /** The button just captured is still down: its click and menu belong to the capture, not to the page. */
  private held = false;
  private menuUntil = 0;
  private readonly onKey = (e: KeyboardEvent): void => {
    if (!this.capturing) return;
    // Ahead of every other listener on the page: the key is being named, not used
    KeybindPanel.swallow(e);
    if (e.repeat) return;
    if (e.code === 'Escape') {
      this.stop('変更をキャンセルしました');
      return;
    }
    if (!e.code || UNBINDABLE.test(e.code)) {
      setText(this.note, 'このキーは割り当てできません。別のキーを押してください');
      return;
    }
    this.assign(e.code);
  };
  private readonly onMouseDown = (e: MouseEvent): void => {
    this.held = false;
    if (!this.capturing) return;
    KeybindPanel.swallow(e);
    if (e.button > 4) return;
    this.held = true;
    this.menuUntil = Infinity;
    this.assign(`Mouse${e.button}`);
  };
  private readonly onMouseUp = (e: MouseEvent): void => {
    if (!this.held) return;
    KeybindPanel.swallow(e);
    this.menuUntil = performance.now() + 400;
    // The click follows its release at once
    window.setTimeout(() => (this.held = false), 0);
  };
  private readonly onClick = (e: MouseEvent): void => {
    if (this.held) KeybindPanel.swallow(e);
  };
  private readonly onMenu = (e: MouseEvent): void => {
    if (this.capturing || performance.now() < this.menuUntil) KeybindPanel.swallow(e);
  };
  /** Keeps a press from reaching the page. Its default stays, or no mouse event would follow. */
  private readonly onPointer = (e: PointerEvent): void => {
    if (this.capturing) e.stopImmediatePropagation();
  };
  private readonly listeners: Array<[string, EventListener]> = [
    ['keydown', this.onKey], ['mousedown', this.onMouseDown], ['mouseup', this.onMouseUp], ['click', this.onClick], ['auxclick', this.onClick],
    ['contextmenu', this.onMenu], ['pointerdown', this.onPointer]
  ] as Array<[string, EventListener]>;

  constructor(private readonly cb: HudCallbacks) {
    for (const group of KEY_GROUPS) {
      const list = h('div', 'rr-binds-list');
      for (const [action, label] of group.keys) {
        const b = h('button', 'rr-bind-key');
        b.type = 'button';
        b.addEventListener('click', () => {
          b.blur();
          this.capture(action);
        });
        this.caps.set(action, b);
        list.append(h('div', 'rr-bind', h('span', '', label), b));
      }
      this.root.append(h('h4', '', group.title), list);
    }
    this.note.setAttribute('role', 'status');
    this.resetBtn = button('初期配置に戻す', 'is-small', () => {
      this.current = { ...DEFAULT_KEYBINDS };
      this.stop('初期配置に戻しました');
      cb.onUpdateSettings({ keybinds: { ...DEFAULT_KEYBINDS } });
    });
    this.paint();
    for (const [type, fn] of this.listeners) window.addEventListener(type, fn, true);
  }

  get foot(): HTMLElement {
    return h('div', 'rr-binds-foot', this.note, this.resetBtn);
  }

  get isCapturing(): boolean {
    return this.capturing !== null;
  }

  private static label(action: KeyAction): string {
    for (const g of KEY_GROUPS) for (const [a, label] of g.keys) if (a === action) return label;
    return action;
  }

  private static swallow(e: Event): void {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
  }

  /** Gives the awaited action `code`; whatever held it takes over the old one. */
  private assign(code: string): void {
    const action = this.capturing;
    if (!action) return;
    const next = { ...this.current, [action]: code };
    const taken = (Object.keys(this.current) as KeyAction[]).find((a) => a !== action && keyContext(a) === keyContext(action) && this.current[a] === code);
    if (taken) next[taken] = this.current[action];
    this.current = next;
    this.stop(taken ? `「${KeybindPanel.label(taken)}」と入れ替えました` : `「${KeybindPanel.label(action)}」を ${formatKeyCode(code)} に変更しました`);
    this.cb.onUpdateSettings({ keybinds: next });
  }

  private capture(action: KeyAction): void {
    this.capturing = action;
    setText(this.note, 'キーかマウスボタンを押す。Escでキャンセル');
    this.paint();
  }

  stop(note: string): void {
    this.capturing = null;
    setText(this.note, note);
    this.paint();
  }

  private paint(): void {
    for (const [action, b] of this.caps) {
      const on = this.capturing === action;
      toggle(b, 'is-capturing', on);
      setText(b, on ? 'キー / ボタンを押す…' : formatKeyCode(this.current[action]));
      b.setAttribute('aria-label', `${KeybindPanel.label(action)}：${on ? 'キー入力待ち' : formatKeyCode(this.current[action])}`);
    }
  }

  sync(settings: GameSettings): void {
    const next = { ...DEFAULT_KEYBINDS, ...settings.keybinds };
    if ((Object.keys(next) as KeyAction[]).every((a) => next[a] === this.current[a])) return;
    this.current = next;
    this.paint();
  }

  dispose(): void {
    this.capturing = null;
    for (const [type, fn] of this.listeners) window.removeEventListener(type, fn, true);
  }
}

/** Live settings form. Used by both the title dialog and the pause menu, always reflecting the snapshot. */
class SettingsPanel {
  readonly root = h('div', 'rr-settings');
  private readonly sliders = new Map<SliderKey, { input: HTMLInputElement; out: HTMLElement }>();
  private readonly switches = new Map<SwitchKey, HTMLButtonElement>();
  private readonly qualities = new Map<GraphicsQuality, HTMLButtonElement>();
  private readonly mute: HTMLButtonElement;
  private readonly general = h('div', 'rr-settings-page');
  private readonly keys = h('div', 'rr-settings-page is-keys');
  private readonly tabs: HTMLButtonElement[] = [];
  private readonly binds: KeybindPanel;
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
      const b = h('button', '', h('b', '', q.label), h('span', '', q.note));
      b.type = 'button';
      b.addEventListener('click', () => {
        if (b.getAttribute('aria-pressed') !== 'true') cb.onUpdateSettings({ graphicsQuality: q.id });
      });
      this.qualities.set(q.id, b);
      seg.append(b);
    }
    this.binds = new KeybindPanel(cb);
    this.keys.append(this.binds.root, this.binds.foot);
    const nav = h('div', 'rr-settings-tabs');
    nav.setAttribute('role', 'tablist');
    ['一般', 'キー配置'].forEach((label, i) => {
      const b = h('button', 'rr-pill', label);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.addEventListener('click', () => {
        b.blur();
        this.openPage(i);
      });
      this.tabs.push(b);
      nav.append(b);
    });
    this.root.append(nav, this.general, this.keys);
    this.openPage(0);
    this.general.append(h('div', 'rr-setting is-quality', h('span', '', 'グラフィック品質'), seg));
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
      this.general.append(row);
      if (def.key === 'masterVolume') this.general.append(h('div', 'rr-setting is-switch', h('span', '', 'サウンドを消す'), this.mute));
    }
    for (const def of SWITCHES) {
      const b = this.switchButton(def.label, () => cb.onUpdateSettings({ [def.key]: b.getAttribute('aria-checked') !== 'true' }));
      this.switches.set(def.key, b);
      this.general.append(h('div', 'rr-setting is-switch', h('span', '', def.label, h('small', '', def.note)), b));
    }
    window.addEventListener('pointerup', this.release);
    window.addEventListener('pointercancel', this.release);
  }

  private openPage(page: number): void {
    this.binds.stop('');
    show(this.general, page === 0);
    show(this.keys, page === 1);
    this.tabs.forEach((b, i) => {
      toggle(b, 'is-active', i === page);
      b.setAttribute('aria-selected', String(i === page));
    });
  }

  get isCapturing(): boolean {
    return this.binds.isCapturing;
  }

  /** The form left the screen: a pending capture must not swallow the next key of play. */
  rest(): void {
    if (this.binds.isCapturing) this.binds.stop('');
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
    this.binds.sync(settings);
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
    this.binds.dispose();
    window.removeEventListener('pointerup', this.release);
    window.removeEventListener('pointercancel', this.release);
  }
}

/* ------------------------------------------------------------------ */
/* Loot cards                                                          */
/* ------------------------------------------------------------------ */

const RARITY_LABEL: Record<LootRarity, string> = { common: 'コモン', uncommon: 'アンコモン', rare: 'レア', epic: 'エピック', legendary: 'レジェンド' };
const RARITY_RANK: Record<LootRarity, number> = { common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4 };

/** An item's picture. Its name is always given beside it or in the control's label. */
const lootIcon = (item: LootItem): HTMLImageElement => picture(`loot/${getLootIconKey(item.name, item.category)}`, 'rr-loot-icon');

/** One stolen item: picture, rarity stripe, name, category, weight and price, plus whatever actions apply. */
function lootCard(item: LootItem, ...actions: HTMLButtonElement[]): HTMLElement {
  return h(
    'li',
    `rr-loot is-${item.rarity}`,
    h('span', 'rr-loot-thumb', lootIcon(item)),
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

const WEAPONS: Array<{ id: Exclude<WeaponId, 'none'>; key: KeyAction }> = [
  { id: 'pistol', key: 'weapon1' },
  { id: 'smg', key: 'weapon2' },
  { id: 'shotgun', key: 'weapon3' },
  { id: 'rifle', key: 'weapon4' }
];
const TOOL_LABEL: Partial<Record<ToolId, string>> = { lockpick: 'ロックピック', mini_drill: 'ミニドリル', quiet_drill: '静音ドリル' };
/** Mirrors the simulation's repair price per barricade tier. */
const REPAIR_COST: Record<0 | 1 | 2, number> = { 0: 0, 1: 500, 2: 1500 };

const DENOMS: readonly JugglerDenom[] = [20, 100, 500];
const medalCount = (n: number): string => `${n.toLocaleString('en-US')}枚`;
const PRIZES: ReadonlyArray<{ id: 'goldPrizesLarge' | 'goldPrizesMedium' | 'goldPrizesSmall'; label: string; size: string; value: number }> = [
  { id: 'goldPrizesLarge', label: '大景品', size: 'is-large', value: 5000 },
  { id: 'goldPrizesMedium', label: '中景品', size: 'is-medium', value: 1000 },
  { id: 'goldPrizesSmall', label: '小景品', size: 'is-small', value: 500 }
];

/** A carried box: picture, denomination and count, then whatever belongs to the place showing it. */
function dolubakoRow(b: DolubakoItem, ...tail: Child[]): HTMLElement {
  return h('li', 'rr-box', picture('items/dolubako', 'rr-box-art'),
    h('div', 'rr-box-main', h('strong', '', 'メダル入りドル箱'), h('span', '', `${b.denom}スロ　${medalCount(b.medals)}`)), ...tail);
}

function receiptRow(r: PlayerState['jugglerReceipts'][number]): HTMLElement {
  return h('li', 'rr-receipt', h('i'), h('div', 'rr-box-main', h('strong', '', 'レシート'), h('span', '', `${r.denom}スロ　${medalCount(r.medals)}　Day ${r.issuedDay}`)), h('b', '', money(r.value)));
}

/** Everything brought out of the parlour. Hidden while there is none of it. */
function syncParlor(root: HTMLElement, p: PlayerState): void {
  const prizes = PRIZES.filter((x) => p[x.id] > 0);
  const loose = DENOMS.filter((d) => p.medals[d] > 0);
  show(root, p.dolubakoItems.length + p.jugglerReceipts.length + prizes.length + loose.length > 0);
  const key = JSON.stringify([p.dolubakoItems, p.jugglerReceipts.map((r) => r.id), prizes.map((x) => p[x.id]), loose.map((d) => p.medals[d])]);
  if (root.dataset.key === key) return;
  root.dataset.key = key;
  const list = h('ul', 'rr-parlor-list');
  list.append(
    ...p.dolubakoItems.map((b) => dolubakoRow(b, h('em', 'rr-tocounter', '換金不可・計数機へ'))),
    ...p.jugglerReceipts.map(receiptRow),
    ...prizes.map((x) => h('li', `rr-prize ${x.size}`, h('i'), h('span', '', `金景品（${x.label[0]}）${money(x.value)}`), h('b', '', `×${p[x.id]}`))));
  root.replaceChildren(h('h4', '', 'カジノの持ち物'), ...(list.childElementCount > 0 ? [list] : []),
    ...(loose.length > 0 ? [h('p', 'rr-loose', `手持ちメダル　${loose.map((d) => `${d}スロ ${medalCount(p.medals[d])}`).join('　')}`)] : []));
}

class InventoryPanel {
  readonly root = h('section', 'rr-modal rr-inventory');
  private readonly cash = h('strong');
  private readonly rank = h('small', 'rr-inv-rank');
  private readonly parlor = h('div', 'rr-parlor');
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
      btn.append(keyCap(w.key), h('span', '', WEAPON_LABEL[w.id], note));
      this.guns.set(w.id, { btn, note });
      guns.append(btn);
    }
    this.silencer = button('', 'rr-gun', cb.onToggleSuppressor);
    this.silencer.append(keyCap('suppressor'), h('span', '', 'サプレッサー', this.silencerNote));
    this.medkit = button('', 'rr-gun is-medkit', cb.onUseMedkit);
    this.medkit.append(keyCap('medkit'), h('span', '', '救急キット', this.medkitNote));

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
      h('section', 'rr-inv-col is-bag', h('div', 'rr-row', h('h3', '', 'バックパック（盗品）'), this.bagSum), this.bagBar, this.parlor, this.bagList),
      this.home
    );
    const close = button('', 'is-ghost', cb.onCloseInventory);
    close.append('閉じる ', keyCap('inventory'));
    this.root.append(h('div', 'rr-sheet rr-inv-sheet', h('header', 'rr-sheet-head', h('h2', '', 'インベントリ'), this.rank, h('div', 'rr-wallet', h('span', '', '所持金'), this.cash), close), this.body));
  }

  update(s: GameSnapshot): void {
    const p = s.player;
    this.wallet = { cash: p.cash, vault: p.vaultCash };
    setText(this.cash, money(p.cash));
    setText(this.rank, s.stats.rankTitle);
    this.rank.title = s.stats.nextRankCash === null ? 'キャリア称号' : `キャリア称号　次は累計 ${money(s.stats.nextRankCash)}`;
    syncParlor(this.parlor, p);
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

type TileState = 'hidden' | 'open' | 'taken';

interface SearchTile {
  root: HTMLButtonElement;
  bar: HTMLElement;
  state: TileState | '';
}

const tooHeavy = (p: PlayerState, item: LootItem): boolean => p.lootWeight + item.weight > p.maxLootWeight;

/** Floating card with everything an icon leaves out. Lives beside the panel: a transformed parent would trap `position: fixed`. */
class ItemTip {
  readonly root = h('div', 'rr-item-tip');
  private readonly name = h('strong');
  private readonly rarity = h('em');
  private readonly category = h('span');
  private readonly value = h('b');
  private readonly weight = h('span');
  private readonly note = h('p', '', 'バッグ容量オーバー');

  constructor() {
    this.root.setAttribute('role', 'tooltip');
    this.root.id = 'rr-item-tip';
    this.root.hidden = true;
    this.root.append(this.name, h('div', 'rr-item-tip-kind', this.rarity, this.category), h('div', 'rr-item-tip-facts', this.value, this.weight), this.note);
  }

  /** Fills the card and stands it over `anchor`, or under it where there is no room above. */
  show(slot: ContainerSlot, p: PlayerState, anchor: HTMLElement): void {
    const { item } = slot;
    const cls = `rr-item-tip is-${item.rarity}`;
    if (this.root.className !== cls) this.root.className = cls;
    setText(this.name, item.name);
    setText(this.rarity, RARITY_LABEL[item.rarity]);
    setText(this.category, LOOT_LABEL[item.category]);
    setText(this.value, money(item.value));
    setText(this.weight, `${item.weight} kg`);
    show(this.note, !slot.taken && tooHeavy(p, item));
    show(this.root, true);
    const a = anchor.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: tall } = this.root;
    const edge = 10;
    const gap = 9;
    const x = Math.max(edge, Math.min(a.left + a.width / 2 - w / 2, window.innerWidth - w - edge));
    const above = a.top - tall - gap;
    const y = above >= edge ? above : Math.max(edge, Math.min(a.bottom + gap, window.innerHeight - tall - edge));
    const at = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    if (this.root.style.transform !== at) this.root.style.transform = at;
  }

  hide(): void {
    show(this.root, false);
  }
}

/** Side panel over the live world: a grid of pictures, scanned one by one while the street keeps moving. */
class SearchPanel {
  readonly root = h('aside', 'rr-search');
  readonly tip = new ItemTip();
  private readonly title = h('h2');
  private readonly sub = h('p');
  private readonly grid = h('div', 'rr-search-grid');
  private readonly bag = h('span');
  private readonly bagBar = h('div', 'rr-bar', h('i'));
  private readonly takeAll: HTMLButtonElement;
  private readonly tiles = new Map<string, SearchTile>();
  private key = '';
  /** Tile under the cursor or holding focus; its card opens as soon as there is something to tell. */
  private activeTooltipSlotId: string | null = null;

  constructor(private readonly cb: HudCallbacks) {
    dialog(this.root, '中身を探る');
    // The world stays live behind this one
    this.root.setAttribute('aria-modal', 'false');
    this.takeAll = button('すべて回収', 'is-primary', cb.onTakeAllRevealed);
    const close = button('', 'is-ghost', cb.onCloseContainer);
    close.append('閉じる ', h('kbd', '', 'Esc'));
    this.root.append(h('header', '', this.title, this.sub), this.grid, h('div', 'rr-row', h('span', '', 'バッグ'), this.bag), this.bagBar, h('footer', '', this.takeAll, close));
  }

  /** Called when the container is left, however that happened. */
  close(): void {
    this.point(null);
  }

  private point(slotId: string | null): void {
    if (this.activeTooltipSlotId) this.tiles.get(this.activeTooltipSlotId)?.root.removeAttribute('aria-describedby');
    this.activeTooltipSlotId = slotId;
    if (!slotId) this.tip.hide();
  }

  private makeTile(slotId: string): HTMLButtonElement {
    const root = h('button', 'rr-tile');
    root.type = 'button';
    const leave = (): void => {
      if (this.activeTooltipSlotId === slotId) this.point(null);
    };
    root.addEventListener('pointerenter', () => this.point(slotId));
    root.addEventListener('pointerleave', leave);
    root.addEventListener('focus', () => this.point(slotId));
    root.addEventListener('blur', leave);
    root.addEventListener('click', () => {
      // Taken and unscanned tiles stay hoverable, so they are only marked disabled
      if (this.tiles.get(slotId)?.state !== 'open') return;
      root.blur();
      this.cb.onTakeContainerSlot(slotId);
    });
    this.tiles.set(slotId, { root, bar: h('div', 'rr-bar', h('i')), state: '' });
    return root;
  }

  private paint(tile: SearchTile, slot: ContainerSlot, state: TileState): void {
    const { item } = slot;
    tile.state = state;
    tile.root.className = `rr-tile is-${state}${state === 'hidden' ? '' : ` is-${item.rarity}`}`;
    tile.root.setAttribute('aria-disabled', String(state !== 'open'));
    if (state === 'hidden') {
      tile.root.setAttribute('aria-label', '未探索');
      tile.root.replaceChildren(h('span', 'rr-tile-mystery', '?'), tile.bar);
      return;
    }
    tile.root.setAttribute('aria-label', `${item.name} ${state === 'taken' ? '回収済み' : money(item.value)}`);
    tile.root.replaceChildren(lootIcon(item), ...(state === 'taken' ? [h('span', 'rr-tile-check', '✓')] : [h('span', 'rr-tile-weight', `${item.weight}kg`), h('b', 'rr-tile-value', money(item.value))]));
  }

  update(s: GameSnapshot): void {
    const c = s.activeContainer;
    if (!c) return this.close();
    const p = s.player;
    const key = `${c.nodeId}:${c.slots.map((x) => x.slotId).join('|')}`;
    if (key !== this.key) {
      this.key = key;
      this.point(null);
      this.tiles.clear();
      this.grid.replaceChildren(...c.slots.map((slot) => this.makeTile(slot.slotId)));
    }
    setText(this.title, c.label);
    const found = c.slots.filter((x) => x.revealed).length;
    setText(this.sub, c.allRevealed ? '探索完了。移動すると閉じる' : `探索中 ${found} / ${c.slots.length}　移動すると中断`);
    c.slots.forEach((slot, i) => {
      const tile = this.tiles.get(slot.slotId);
      if (!tile) return;
      const state: TileState = slot.taken ? 'taken' : slot.revealed ? 'open' : 'hidden';
      if (state !== tile.state) {
        // Just pocketed: the card has done its job until the tile is pointed at again
        if (tile.state === 'open' && state === 'taken' && this.activeTooltipSlotId === slot.slotId) this.point(null);
        this.paint(tile, slot, state);
      }
      if (state === 'hidden') {
        toggle(tile.root, 'is-scanning', i === c.activeSlotIndex);
        setVar(tile.bar, '--v', pct(slot.revealProgress, 1));
      } else toggle(tile.root, 'is-toobig', state === 'open' && tooHeavy(p, slot.item));
    });
    const pointed = c.slots.find((x) => x.slotId === this.activeTooltipSlotId);
    const anchor = pointed && this.tiles.get(pointed.slotId)?.root;
    if (pointed && anchor && (pointed.revealed || pointed.taken)) {
      this.tip.show(pointed, p, anchor);
      if (!anchor.hasAttribute('aria-describedby')) anchor.setAttribute('aria-describedby', this.tip.root.id);
    } else this.tip.hide();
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
type TableGame = Exclude<CasinoGameKind, 'juggler'>;
const GAME_LABEL: Record<TableGame, string> = { slots: 'スロット', blackjack: 'ブラックジャック', roulette: 'ルーレット', poker: 'ポーカー', baccarat: 'バカラ' };
const ROULETTE_BETS: Array<{ type: RouletteBetType; label: string; pays: string }> = [
  { type: 'red', label: '赤', pays: '2x' },
  { type: 'black', label: '黒', pays: '2x' },
  { type: 'even', label: '偶数', pays: '2x' },
  { type: 'odd', label: '奇数', pays: '2x' },
  { type: 'low12', label: '1-12', pays: '3x' },
  { type: 'mid12', label: '13-24', pays: '3x' },
  { type: 'high12', label: '25-36', pays: '3x' },
  { type: 'green', label: '緑0', pays: '14x' }
];
const BACCARAT_BETS: Array<{ side: BaccaratBetSide; label: string; pays: string }> = [
  { side: 'player', label: 'PLAYER', pays: '2x' },
  { side: 'banker', label: 'BANKER', pays: '1.95x' },
  { side: 'tie', label: 'TIE', pays: '9x' }
];
const POKER_HAND: Record<string, string> = {
  'High Card': 'ハイカード', 'One Pair': 'ワンペア', 'Two Pair': 'ツーペア', 'Three of a Kind': 'スリーカード', Straight: 'ストレート', Flush: 'フラッシュ',
  'Full House': 'フルハウス', 'Four of a Kind': 'フォーカード', 'Straight Flush': 'ストレートフラッシュ', 'Royal Flush': 'ロイヤルフラッシュ'
};
const POKER_STREET: Record<PokerState['phase'], string> = { idle: '', preflop: 'プリフロップ', flop: 'フロップ', turn: 'ターン', river: 'リバー', showdown: 'ショーダウン' };
/** Everything the seated player can press, in the order hands use it. */
const JUGGLER_LEGEND: Array<[keys: KeyAction[], label: string]> = [
  [['jugglerInsertMedal'], 'メダル投入'],
  [['jugglerMaxBet'], 'MAX BET'],
  [['jugglerSingleBet'], '1 BET'],
  [['jugglerLever'], 'レバー'],
  [['jugglerStop1', 'jugglerStop2', 'jugglerStop3'], '左/中/右停止'],
  [['jugglerEject'], '精算(赤)'],
  [['jugglerCashIn1k'], '$1,000投入'],
  [['jugglerCashIn10k'], '$10,000投入'],
  [['jugglerDispense'], '貸出'],
  [['jugglerCardEject'], 'カード返却'],
  [['jugglerDolubako'], 'ドル箱'],
  [['casinoLeave'], '席を立つ']
];
/** Seconds a result ribbon stays above the bar. */
const RIBBON_SEC = 4.2;

/** Low bar along the bottom edge. The machines, cards and wheel in the world tell the story; this only takes the bets. */
class CasinoBar {
  readonly root = h('section', 'rr-casino');
  private readonly bar = h('div', 'rr-casino-bar');
  private readonly cash = h('strong');
  private readonly title = h('strong', 'rr-casino-title');
  private readonly pages: Record<TableGame, HTMLElement> = {
    slots: h('div', 'rr-play'), blackjack: h('div', 'rr-play'), roulette: h('div', 'rr-play is-roulette'), poker: h('div', 'rr-play'), baccarat: h('div', 'rr-play')
  };
  private readonly chips = new Map<number, HTMLButtonElement>();
  private readonly ribbon = h('p', 'rr-ribbon');
  private readonly leverBtn: HTMLButtonElement;
  private readonly score = h('div', 'rr-score');
  private readonly myTotal = h('b');
  private readonly dealerTotal = h('b');
  private readonly dealBtn: HTMLButtonElement;
  private readonly hitBtn: HTMLButtonElement;
  private readonly standBtn: HTMLButtonElement;
  private readonly doubleBtn: HTMLButtonElement;
  private readonly zones = new Map<RouletteBetType, HTMLButtonElement>();
  private readonly spinBtn: HTMLButtonElement;
  private readonly trayLabel = h('span', 'rr-tray-label');
  private readonly tray = h('div', 'rr-chiptray');
  /* poker */
  private readonly hand = h('b');
  private readonly rival = h('b');
  private readonly rivalRow = h('span', '', 'ディーラー: ', this.rival);
  private readonly pot = h('b');
  private readonly pokerInfo = h('div', 'rr-score', h('span', '', '役: ', this.hand), this.rivalRow, h('span', '', 'ポット: ', this.pot));
  private readonly anteBtn: HTMLButtonElement;
  private readonly callBtn: HTMLButtonElement;
  private readonly raiseBtn: HTMLButtonElement;
  private readonly foldBtn: HTMLButtonElement;
  /* baccarat */
  private readonly punto = h('b');
  private readonly banco = h('b');
  private readonly baccaratInfo = h('div', 'rr-score', h('span', '', 'PLAYER ', this.punto), h('span', '', 'BANKER ', this.banco));
  private readonly sides = new Map<BaccaratBetSide, HTMLButtonElement>();
  /* pachislot: the cabinet shows everything else */
  private readonly seat = h('div', 'rr-seat');
  private readonly seatCash = h('b');
  private readonly seatMedals = h('b');
  private readonly seatRate = h('small');
  private readonly seatCard = h('b');
  private bet = CHIPS[0];
  private raise = 0;
  private zone: RouletteBetType = 'red';
  private ribbonUntil = 0;

  constructor(cb: HudCallbacks) {
    dialog(this.root, 'ゴールデンパームカジノ');
    // The world stays visible and live behind the bar
    this.root.removeAttribute('aria-modal');
    const { tray } = this;
    tray.setAttribute('role', 'group');
    CHIPS.forEach((v, i) => {
      const b = h('button', `rr-chip is-c${i}`, v >= 1000 ? `$${v / 1000}K` : `$${v}`);
      b.type = 'button';
      b.setAttribute('aria-label', money(v));
      b.title = money(v);
      b.addEventListener('click', () => {
        b.blur();
        this.bet = v;
      });
      this.chips.set(v, b);
      tray.append(b);
    });

    this.leverBtn = button('レバーを引く', 'is-gold', () => cb.onPlaySlots(this.bet));
    this.pages.slots.append(this.leverBtn);

    this.score.append(h('span', '', 'あなた: ', this.myTotal), h('span', '', 'ディーラー: ', this.dealerTotal));
    this.dealBtn = button('ディール', 'is-gold', () => cb.onBjStart(this.bet));
    this.hitBtn = button('ヒット', 'is-gold', cb.onBjHit);
    this.standBtn = button('スタンド', '', cb.onBjStand);
    this.doubleBtn = button('ダブル', '', cb.onBjDouble);
    this.pages.blackjack.append(this.score, this.dealBtn, this.hitBtn, this.standBtn, this.doubleBtn);

    const bets = h('div', 'rr-zones');
    bets.setAttribute('role', 'group');
    bets.setAttribute('aria-label', '賭け先');
    for (const o of ROULETTE_BETS) {
      const b = button(o.label, `rr-zone is-${o.type}`, () => {
        this.zone = o.type;
      });
      b.append(h('small', '', o.pays));
      this.zones.set(o.type, b);
      bets.append(b);
    }
    this.spinBtn = button('スピン', 'is-gold', () => cb.onPlayRoulette(this.bet, this.zone));
    this.pages.roulette.append(bets, this.spinBtn);

    this.anteBtn = button('', 'is-gold', () => cb.onPokerStart(this.bet));
    this.callBtn = button('チェック', 'is-gold', cb.onPokerCheckCall);
    this.raiseBtn = button('レイズ', '', () => cb.onPokerRaise(this.raise));
    this.foldBtn = button('フォールド', '', cb.onPokerFold);
    this.pages.poker.append(this.pokerInfo, this.anteBtn, this.callBtn, this.raiseBtn, this.foldBtn);

    this.pages.baccarat.append(this.baccaratInfo);
    for (const o of BACCARAT_BETS) {
      const b = button(o.label, `rr-zone is-${o.side}`, () => cb.onBaccaratPlay(this.bet, o.side));
      b.append(h('small', '', o.pays));
      this.sides.set(o.side, b);
      this.pages.baccarat.append(b);
    }

    const legend = h('dl', 'rr-legend');
    for (const [keys, label] of JUGGLER_LEGEND) legend.append(h('div', '', h('dt', '', ...keys.map(keyCap)), h('dd', '', label)));
    this.seat.append(
      h('div', 'rr-seat-funds',
        h('span', '', '所持金', this.seatCash),
        h('span', '', '手持ちメダル', this.seatMedals, this.seatRate),
        h('span', '', 'ICカード', this.seatCard)),
      legend
    );

    this.ribbon.setAttribute('role', 'status');
    this.ribbon.hidden = true;
    const close = button('席を立つ', 'is-ghost', cb.onCloseCasino);
    close.append(' ', keyCap('casinoLeave'));
    this.bar.append(
      h('div', 'rr-casino-row', this.title, h('div', 'rr-bank', h('span', '', '所持金'), this.cash), close),
      h('div', 'rr-casino-row', this.trayLabel, tray, ...Object.values(this.pages)));
    this.root.append(this.ribbon, this.bar, this.seat);
  }

  open(): void {
    this.ribbonUntil = 0;
  }

  /** The verdict in the table's own words; the simulation only sends it once everything has come to rest. */
  announce(e: Extract<GameEvent, { type: 'casino_result' }>, s: GameSnapshot): void {
    // The pachislot says it with its own counters
    if (e.game === 'juggler') return;
    const c = s.casino;
    const sum = e.delta === 0 ? '±$0' : `${e.delta > 0 ? '+' : '−'}${money(Math.abs(e.delta))}`;
    let word = e.delta > 0 ? 'WIN!' : e.delta < 0 ? 'ハズレ' : '引き分け';
    if (e.jackpot) word = 'JACKPOT!';
    else if (e.game === 'blackjack' && c.bjStatus !== 'idle' && c.bjStatus !== 'playing') {
      word = { win: 'YOU WIN!', blackjack: 'BLACKJACK!', lose: c.bjPlayerTotal > 21 ? 'BUST' : 'ディーラーの勝ち', push: 'PUSH' }[c.bjStatus];
    } else if (e.game === 'roulette' && c.rouletteNumber !== null && c.rouletteColor) word = `${c.rouletteNumber} ${c.rouletteColor.toUpperCase()}`;
    else if (e.game === 'poker') word = c.poker.resultText || word;
    else if (e.game === 'baccarat' && c.baccarat.winner) word = c.baccarat.winner === 'tie' ? 'TIE' : `${c.baccarat.winner.toUpperCase()} の勝ち`;
    this.ribbon.replaceChildren(h('b', '', word), h('span', '', sum));
    const big = e.jackpot === true || (e.game === 'blackjack' && c.bjStatus === 'blackjack');
    this.ribbon.className = `rr-ribbon ${e.delta > 0 ? 'is-win' : e.delta < 0 ? 'is-lose' : ''}${big ? ' is-big' : ''}`;
    // Restart the entrance when two results follow each other
    this.ribbon.hidden = true;
    void this.ribbon.offsetWidth;
    this.ribbonUntil = performance.now() + RIBBON_SEC * 1000;
  }

  update(s: GameSnapshot): void {
    const c = s.casino;
    const p = s.player;
    const game = c.activeGame;
    const seated = game === 'juggler';
    show(this.bar, !seated);
    show(this.seat, seated);
    if (c.busy || seated) this.ribbonUntil = 0;
    show(this.ribbon, performance.now() < this.ribbonUntil);
    if (game === 'juggler') {
      const m = c.jugglerMachines.find((j) => j.id === c.activeJugglerId);
      setText(this.seatCash, money(p.cash));
      setText(this.seatMedals, `${m ? p.medals[m.denom] : 0}枚`);
      setText(this.seatRate, m ? `${m.denom}スロ` : '');
      setText(this.seatCard, money(p.icCardBalance));
      return;
    }

    const hand = c.poker;
    const inHand = game === 'poker' && hand.phase !== 'idle' && hand.phase !== 'showdown';
    const dealing = game === 'baccarat' && c.baccarat.phase === 'dealing';
    const locked = c.busy || c.bjActive || dealing;
    setText(this.cash, money(p.cash));
    setText(this.title, GAME_LABEL[game]);
    setText(this.trayLabel, game !== 'poker' ? 'ベット額' : inHand ? 'レイズ額' : 'アンティ選択');

    // The chips on the 3D felt follow whatever is picked here
    rouletteStake.zone = this.zone;
    rouletteStake.bet = this.bet;

    for (const [id, page] of Object.entries(this.pages)) show(page, id === game);
    for (const [v, b] of this.chips) {
      toggle(b, 'is-on', v === this.bet);
      b.setAttribute('aria-pressed', String(v === this.bet));
      enable(b, !locked && v <= p.cash);
    }
    const poor = !locked && p.cash < this.bet;
    const ready = !locked && !poor;

    if (game === 'slots') {
      setText(this.leverBtn, c.busy ? '回転中…' : poor ? '所持金不足' : 'レバーを引く');
      enable(this.leverBtn, ready);
    } else if (game === 'blackjack') {
      const turn = c.bjPhase === 'player_turn';
      const offer = c.bjPhase === 'idle' || c.bjPhase === 'settled';
      show(this.score, c.bjPlayerHand.length > 0);
      setText(this.myTotal, String(c.bjPlayerTotal));
      setText(this.dealerTotal, c.bjDealerHand.length === 0 ? '–' : c.bjDealerHoleHidden ? `${c.bjDealerVisibleTotal} + ?` : String(c.bjDealerVisibleTotal));
      show(this.dealBtn, !turn);
      for (const b of [this.hitBtn, this.standBtn, this.doubleBtn]) {
        show(b, turn);
        enable(b, !c.busy);
      }
      setText(this.dealBtn, offer ? (poor ? '所持金不足' : 'ディール') : c.bjPhase === 'dealing' ? '配っています…' : 'ディーラーの番…');
      enable(this.dealBtn, offer && ready);
      enable(this.doubleBtn, turn && !c.busy && c.bjPlayerHand.length === 2 && p.cash >= c.bjBet);
    } else if (game === 'roulette') {
      for (const [type, b] of this.zones) {
        toggle(b, 'is-on', type === this.zone);
        b.setAttribute('aria-pressed', String(type === this.zone));
        enable(b, !locked);
      }
      setText(this.spinBtn, c.busy ? '回転中…' : poor ? '所持金不足' : 'スピン');
      enable(this.spinBtn, ready);
    } else if (game === 'poker') {
      const over = hand.phase === 'showdown';
      show(this.pokerInfo, hand.phase !== 'idle');
      setText(this.hand, POKER_HAND[hand.playerHandName] ?? (hand.playerHandName || POKER_STREET[hand.phase]));
      show(this.rivalRow, over && !hand.dealerCardsHidden);
      setText(this.rival, POKER_HAND[hand.dealerHandName] ?? hand.dealerHandName);
      setText(this.pot, money(hand.pot));
      show(this.anteBtn, !inHand);
      for (const b of [this.callBtn, this.raiseBtn, this.foldBtn]) show(b, inHand);
      setText(this.anteBtn, poor ? '所持金不足' : `アンティ ${money(this.bet)} で配る`);
      enable(this.anteBtn, ready);
      // A chip below the table minimum still raises by the minimum
      this.raise = Math.max(hand.minRaise, this.bet);
      setText(this.callBtn, hand.callAmount > 0 ? `コール ${money(hand.callAmount)}` : 'チェック');
      enable(this.callBtn, hand.callAmount <= p.cash);
      setText(this.raiseBtn, `レイズ ${money(this.raise)}`);
      enable(this.raiseBtn, hand.callAmount + this.raise <= p.cash);
    } else {
      // Totals wait for the last card to land
      const settled = c.baccarat.phase === 'settled';
      show(this.baccaratInfo, c.baccarat.phase !== 'idle');
      setText(this.punto, settled ? String(c.baccarat.playerTotal) : '–');
      setText(this.banco, settled ? String(c.baccarat.bankerTotal) : '–');
      for (const [side, b] of this.sides) {
        toggle(b, 'is-on', dealing && side === c.baccarat.betSide);
        enable(b, ready);
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Medal box, exchange counters, confrontation                         */
/* ------------------------------------------------------------------ */

/** Small card beside the machine for moving medals between the lower tray, its box and the boxes being carried. */
class DolubakoPrompt {
  readonly root = h('section', 'rr-dolubako');
  machineId: string | null = null;
  private readonly name = h('strong');
  private readonly tray = h('small');
  private readonly box = h('small');
  private readonly held = h('small');
  private readonly fill: HTMLButtonElement;
  private readonly take: HTMLButtonElement;
  private readonly pour: HTMLButtonElement;
  /** Carried box of this machine's denomination that would be poured next. */
  private carried: string | null = null;

  constructor(cb: HudCallbacks) {
    dialog(this.root, 'ドル箱');
    this.root.removeAttribute('aria-modal');
    this.root.hidden = true;
    this.fill = button('下皿のメダルをドル箱に入れる', 'is-small', () => this.machineId && cb.onJugglerTransferTrayToDolubako(this.machineId));
    this.take = button('メダル入りドル箱を持つ', 'is-small', () => this.machineId && cb.onJugglerPickupDolubako(this.machineId));
    this.pour = button('持っているドル箱を下皿に移す', 'is-small', () => this.carried && cb.onJugglerPourDolubakoToTray(this.carried));
    this.fill.append(this.tray);
    this.take.append(this.box);
    this.pour.append(this.held);
    this.root.append(
      h('header', '', picture('items/dolubako', 'rr-box-art'), h('div', '', this.name, h('p', '', '持ったドル箱はインベントリに入る'))),
      this.fill, this.take, this.pour, button('閉じる', 'is-small is-ghost', () => this.close()));
  }

  open(machineId: string): void {
    this.machineId = machineId;
  }

  close(): void {
    this.machineId = null;
    show(this.root, false);
  }

  update(s: GameSnapshot): void {
    const near = s.phase === 'casino' || s.phase === 'playing';
    const m = this.machineId && near && s.currentMap === 'casino' ? s.casino.jugglerMachines.find((j) => j.id === this.machineId) : undefined;
    // Walking off puts the box out of reach
    if (!m || (s.phase === 'playing' && Math.hypot(s.player.pos.x - m.seatPos.x, s.player.pos.z - m.seatPos.z) > 3.2)) {
      if (this.machineId) this.close();
      return;
    }
    setText(this.name, `${m.machineNumber}番台のドル箱`);
    setText(this.tray, medalCount(m.trayMedals));
    setText(this.box, medalCount(m.dolubakoMedals));
    enable(this.fill, m.trayMedals > 0);
    enable(this.take, m.dolubakoMedals > 0);
    // Only the seat gives access to the tray, and only its own denomination fits
    const match = s.phase === 'casino' && s.casino.activeJugglerId === m.id ? s.player.dolubakoItems.filter((b) => b.denom === m.denom) : [];
    this.carried = match[0]?.id ?? null;
    show(this.pour, match.length > 0);
    if (match.length > 0) setText(this.held, `${medalCount(match[0].medals)}${match.length > 1 ? `（${match.length}箱）` : ''}`);
    show(this.root, true);
  }
}

type ExchangeMode = NonNullable<GameSnapshot['exchangeMode']>;
type PrizeCounts = [large: number, medium: number, small: number];

/** What a sum buys, biggest first. Mirrors the simulation: every denomination is cashed in on its own, its remainder handed back in medals. */
function prizesFor(sums: readonly number[]): PrizeCounts {
  const out: PrizeCounts = [0, 0, 0];
  for (const sum of sums) {
    let rest = sum;
    PRIZES.forEach((x, i) => {
      out[i] += Math.floor(rest / x.value);
      rest %= x.value;
    });
  }
  return out;
}

/** One sheet for the windows medals pass through on their way to cash: counter, prizes, TUC, and the card machine. */
class ExchangePanel {
  readonly root = h('section', 'rr-modal rr-counter');
  private readonly title = h('h2');
  private readonly cash = h('strong');
  private readonly pages: Record<ExchangeMode, HTMLElement> = {
    casino_medal_counter: h('div', 'rr-counter-page'), casino_prize: h('div', 'rr-counter-page'), tuc_cash: h('div', 'rr-counter-page'), ic_settlement: h('div', 'rr-counter-page')
  };
  private readonly boxes = h('ul', 'rr-box-list');
  private readonly countAll: HTMLButtonElement;
  private readonly issued = h('p', 'rr-issued');
  private readonly receipts = h('ul', 'rr-box-list is-receipts');
  private readonly receiptSum = h('strong');
  private readonly gain: HTMLElement[] = [];
  private readonly swapBtn: HTMLButtonElement;
  private readonly warn = h('p', 'rr-box-note');
  private readonly loose = h('div', 'rr-loose-row');
  private readonly looseText = h('span');
  private readonly looseBtn: HTMLButtonElement;
  private readonly held: HTMLElement[][] = [];
  private readonly prizeValue = h('strong');
  private readonly sellBtn: HTMLButtonElement;
  private readonly card = h('strong');
  private readonly settleBtn: HTMLButtonElement;

  constructor(private readonly cb: HudCallbacks) {
    dialog(this.root, '交換窓口');
    const { casino_medal_counter: counter, casino_prize: prize, tuc_cash: tuc, ic_settlement: ic } = this.pages;
    this.countAll = button('すべて投入してレシート発行', 'is-gold', () => cb.onCountDolubakoToReceipt());
    counter.append(this.boxes, this.issued, this.countAll);

    this.swapBtn = button('レシートを金景品に交換', 'is-gold', cb.onExchangeReceiptsForPrizes);
    this.looseBtn = button('メダルを交換', 'is-small', () => cb.onExchangeMedalsForPrizes());
    this.loose.append(this.looseText, this.looseBtn);
    prize.append(
      this.receipts,
      h('div', 'rr-sum', h('span', '', 'レシート合計'), this.receiptSum),
      this.shelf('受け取る金景品', this.gain),
      this.swapBtn, this.loose, this.warn);

    const shown: HTMLElement[] = [];
    this.held.push(shown);
    this.sellBtn = button('現金に換える', 'is-gold', cb.onExchangePrizesForCash);
    tuc.append(this.shelf('買い取る金景品', shown), h('div', 'rr-sum', h('span', '', '買取額'), this.prizeValue), this.sellBtn);
    this.settleBtn = button('残高を精算する', 'is-gold', cb.onSettleIcCard);
    ic.append(h('div', 'rr-ic-card', h('span', '', 'IC CARD'), this.card, h('small', '', 'カード残高')), this.settleBtn);
    this.root.append(h('div', 'rr-sheet',
      h('header', 'rr-sheet-head', this.title, h('div', 'rr-wallet', h('span', '', '所持金'), this.cash)),
      ...Object.values(this.pages),
      h('footer', '', button('閉じる', 'is-ghost', cb.onCloseExchange))));
  }

  private shelf(label: string, out: HTMLElement[]): HTMLElement {
    return h('div', 'rr-shelf', h('span', 'rr-shelf-label', label), ...PRIZES.map((x) => {
      const count = h('b');
      out.push(count);
      return h('div', `rr-prize ${x.size}`, h('i'), h('span', '', x.label, h('small', '', money(x.value))), count);
    }));
  }

  private list(root: HTMLElement, key: string, rows: () => HTMLElement[], empty: string): void {
    if (root.dataset.key === key) return;
    root.dataset.key = key;
    const made = rows();
    root.replaceChildren(...(made.length > 0 ? made : [h('li', 'rr-empty', empty)]));
  }

  update(s: GameSnapshot): void {
    const mode = s.exchangeMode;
    if (!mode) return;
    const p = s.player;
    setText(this.title, { casino_medal_counter: 'メダル計数機', casino_prize: '景品交換所', tuc_cash: 'TUC 質屋', ic_settlement: '精算機' }[mode]);
    setText(this.cash, money(p.cash));
    for (const [id, page] of Object.entries(this.pages)) show(page, id === mode);

    const boxes = p.dolubakoItems;
    const receiptSum = p.jugglerReceipts.reduce((sum, r) => sum + r.value, 0);
    if (mode === 'casino_medal_counter') {
      this.list(this.boxes, boxes.map((b) => `${b.id}:${b.medals}`).join(), () => boxes.map((b) =>
        dolubakoRow(b, h('b', '', money(b.medals * b.denom)), button('この箱を投入', 'is-small', () => this.cb.onCountDolubakoToReceipt(b.id)))),
      'ドル箱を持っていない。ジャグラーの台上から持ってこよう');
      enable(this.countAll, boxes.length > 0);
      const n = p.jugglerReceipts.length;
      show(this.issued, n > 0);
      if (n > 0) setText(this.issued, `手持ちのレシート ${n}枚　合計 ${money(receiptSum)}　景品交換所で金景品に交換できる`);
    } else if (mode === 'casino_prize') {
      this.list(this.receipts, p.jugglerReceipts.map((r) => r.id).join(), () => p.jugglerReceipts.map(receiptRow), 'レシートがない。メダル計数機で発行しよう');
      setText(this.receiptSum, money(receiptSum));
      const gain = prizesFor(DENOMS.map((d) => p.jugglerReceipts.reduce((sum, r) => sum + (r.denom === d ? r.value : 0), 0)));
      gain.forEach((n, i) => setText(this.gain[i], `+${n}`));
      enable(this.swapBtn, gain.some((n) => n > 0));
      const loose = DENOMS.reduce((sum, d) => sum + p.medals[d] * d, 0);
      show(this.loose, loose > 0);
      if (loose > 0) setText(this.looseText, `手持ちメダル　${DENOMS.filter((d) => p.medals[d] > 0).map((d) => `${d}スロ ${medalCount(p.medals[d])}`).join('　')}`);
      enable(this.looseBtn, loose >= PRIZES[2].value);
      setText(this.warn, boxes.length > 0 ? `ドル箱 ${boxes.length}箱は直接交換できない。先にメダル計数機でレシートにしよう` : 'ドル箱のままでは交換できない。金景品は街のTUCで現金になる');
      toggle(this.warn, 'is-hot', boxes.length > 0);
    }

    for (const counts of this.held) PRIZES.forEach((x, i) => setText(counts[i], `×${p[x.id]}`));
    const worth = PRIZES.reduce((sum, x) => sum + p[x.id] * x.value, 0);
    setText(this.prizeValue, money(worth));
    enable(this.sellBtn, worth > 0);
    setText(this.card, money(p.icCardBalance));
    enable(this.settleBtn, p.icCardBalance > 0);
  }
}

/** Bust outline per build: shoulder half-width, shoulder height, head radius, forward lean. */
const SILHOUETTE: Record<NpcArchetype, [width: number, top: number, head: number, lean: number]> = {
  bruiser: [30, 35, 10.5, 0],
  average: [23, 38, 10.5, 0],
  agile_elder: [19, 37, 10, 0],
  weak_elder: [18, 42, 10, 5]
};

function svg(box: string, ...paths: string[]): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const el = document.createElementNS(ns, 'svg');
  el.setAttribute('viewBox', box);
  el.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    el.append(path);
  }
  return el;
}

/** Face to face with someone: talk, pay, fight or walk away. */
class ConfrontPanel {
  readonly root = h('section', 'rr-modal rr-confront');
  private readonly portrait = h('div', 'rr-portrait');
  private readonly name = h('h2');
  private readonly line = h('p');
  private readonly persuade: HTMLButtonElement;
  private readonly wary = h('span', 'rr-wary', svg('0 0 16 16', 'M8 1.5 15 14H1Z', 'M7.2 5.6h1.6v4H7.2zM7.2 10.8h1.6v1.6H7.2z'));
  private readonly amount = h('input');
  private readonly bribe: HTMLButtonElement;
  private readonly offerRow: HTMLElement;
  private readonly extort: HTMLButtonElement;
  private shown = '';

  constructor(cb: HudCallbacks) {
    dialog(this.root, '話し合い');
    this.persuade = button('話術で説得', '', cb.onConfrontPersuade);
    this.wary.title = '警戒されている';
    this.persuade.append(this.wary);
    const { amount } = this;
    amount.type = 'text';
    amount.inputMode = 'numeric';
    amount.autocomplete = 'off';
    amount.maxLength = 9;
    amount.setAttribute('aria-label', '渡す金額');
    amount.addEventListener('input', () => {
      const digits = amount.value.normalize('NFKC').replace(/\D/g, '');
      if (digits !== amount.value) amount.value = digits;
    });
    const pay = (): void => {
      if (this.offer > 0 && !this.bribe.disabled) cb.onConfrontBribe(this.offer);
    };
    // Typing a sum must not reach the game's own keys
    for (const type of ['keydown', 'keyup'] as const) amount.addEventListener(type, (e) => {
      e.stopPropagation();
      if (type === 'keydown' && e.code === 'Enter' && !e.isComposing) pay();
    });
    this.bribe = button('賄賂を渡す', '', pay);
    this.offerRow = h('div', 'rr-bribe', h('label', '', h('span', '', '$'), amount), this.bribe);
    this.extort = button('威嚇・カツアゲ', 'is-gold', cb.onStreetConfrontExtort);
    this.root.append(h('div', 'rr-sheet',
      h('header', '', this.portrait, h('div', '', this.name, this.line)),
      this.persuade,
      this.offerRow,
      this.extort,
      button('喧嘩を売る', 'is-danger', cb.onConfrontFight),
      button('立ち去る', 'is-ghost', cb.onCloseConfrontation)));
  }

  private get offer(): number {
    return Number(this.amount.value) || 0;
  }

  close(): void {
    this.shown = '';
  }

  update(s: GameSnapshot): void {
    const c = s.activeConfrontation;
    if (!c) return;
    const key = `${c.npcId}:${c.context}`;
    if (key !== this.shown) {
      this.shown = key;
      this.amount.value = '';
      const [w, top, r, lean] = SILHOUETTE[c.archetype];
      const x = 32 + lean;
      const y = top - r - 5;
      this.portrait.replaceChildren(svg('0 0 64 64',
        `M${x - r} ${y}a${r} ${r * 1.15} 0 1 0 ${r * 2} 0a${r} ${r * 1.15} 0 1 0 ${-r * 2} 0Z`,
        `M${x - 5} ${top - 6}h10v6c${w * 0.5} 1 ${w - 6} 4 ${w - 5 - lean} 14V64H${32 - w}V${top + 14}c1-10 ${w * 0.5 - 4}-13 ${w - 5 + lean}-14Z`));
    }
    // On the pavement there is no seat to bargain over, only nerve
    const street = c.context === 'street';
    show(this.persuade, !street);
    show(this.offerRow, !street);
    show(this.extort, street);
    setText(this.name, c.npcName);
    setText(this.line, c.message);
    enable(this.persuade, c.persuadeAvailable);
    show(this.wary, c.persuasionDebuffed);
    enable(this.bribe, c.bribeAvailable && this.offer > 0 && this.offer <= s.player.cash);
    if (this.amount.disabled === c.bribeAvailable) this.amount.disabled = !c.bribeAvailable;
  }
}

/* ------------------------------------------------------------------ */
/* Velvet Palm                                                         */
/* ------------------------------------------------------------------ */

const CAST_ORDER: readonly GirlsBarGirlId[] = ['reina', 'miyu', 'karen'];
/** Flat bust per cast member, painted back to front: hair behind, skin, outfit, fringe. */
const CAST_BUST: Record<GirlsBarGirlId, string[]> = {
  reina: [
    'M16 27C16 12 24 6 32 6s16 6 16 21v27H16Z',
    'M22 26c0-9 4-13 10-13s10 4 10 13-5 15-10 15-10-6-10-15ZM28 38h8v10h-8Z',
    'M27 46h10c9 2 14 6 15 18H12c1-12 6-16 15-18Z',
    'M20 27c0-11 5-16 12-16s12 5 12 16l-3-5c-4 1-14 1-18 0Z'
  ],
  miyu: [
    'M18 24C18 12 24 7 32 7s14 5 14 17ZM17 16C5 15 5 30 9 44c4 2 7 0 8-3 1-9-1-15 2-21ZM47 16c12-1 12 14 8 28-4 2-7 0-8-3-1-9 1-15-2-21Z',
    'M22 26c0-9 4-13 10-13s10 4 10 13-5 15-10 15-10-6-10-15ZM28 38h8v10h-8Z',
    'M25 47h14c9 0 14 6 14 17H11c0-11 5-17 14-17Z',
    'M19 27c0-11 5-17 13-17s13 6 13 17l-4-6-3 3-4-3-3 3-4-3-4 3Z'
  ],
  karen: [
    'M32 2a8 7 0 0 1 7 10H25A8 7 0 0 1 32 2ZM18 28c-1-13 6-19 14-19s15 6 14 19l3 16c-3 3-6 1-7-3H22c-1 5-5 6-7 2Z',
    'M22 27c0-9 4-13 10-13s10 4 10 13-5 15-10 15-10-6-10-15ZM28 39h8v10h-8Z',
    'M26 47h12c9 2 14 7 15 17H11c1-10 6-15 15-17Z',
    'M20 29c-1-12 5-18 13-18 7 0 12 5 11 17-2-6-6-9-10-11-3 5-8 8-14 12Z'
  ]
};
const DRINKS: Array<{ id: GirlsBarDrinkId; label: string; price: number; icon: string }> = [
  { id: 'cast_drink', label: 'キャストドリンク', price: 300, icon: 'M7 3h10l-1.3 18H8.3ZM8.6 9h6.8l-.8 10H9.4Z' },
  { id: 'cocktail', label: 'カクテル', price: 800, icon: 'M3 4h18l-8 9v6h4v2H7v-2h4v-6Z' },
  { id: 'champagne', label: 'シャンパン', price: 3500, icon: 'M8 2h8l-.6 8a3.6 3.6 0 0 1-2.4 3.2V20h3v2H8v-2h3v-6.800A3.600 3.600 0 0 1 8.600 10Z' },
  { id: 'dom_perignon', label: 'ドンペリ', price: 12000, icon: 'M10.200 2h3.600v5c0 2.500 3 3.500 3 7v8H7.200v-8c0-3.500 3-4.500 3-7Z' },
  { id: 'champagne_tower', label: 'シャンパンタワー', price: 35000, icon: 'M9.500 2h5l-1.600 4v1.500h-1.800V6ZM6 9h5l-1.600 4v1.500H7.600V13ZM13 9h5l-1.600 4v1.500h-1.800V13ZM2.500 16h5L5.900 20v2H4.100v-2ZM9.500 16h5l-1.600 4v2h-1.800v-2ZM16.500 16h5l-1.600 4v2h-1.800v-2Z' }
];
const ENDINGS: Record<Exclude<GirlsBarState['lastEnding'], 'none'>, { title: string; kicker: string }> = {
  customer_only: { title: 'ただの客扱い', kicker: 'また次の夜に' },
  tease_friendzone: { title: '思わせぶり', kicker: '脈は…あるのか？' },
  take_home_success: { title: 'お持ち帰り成功！', kicker: '朝まで語り明かした' }
};
const HEART = 'M8 14.200S1.500 10.300 1.500 5.800A3.400 3.400 0 0 1 8 4.300a3.400 3.400 0 0 1 6.500 1.500C14.500 10.300 8 14.200 8 14.200Z';

/** How close the two have become, in words. */
function bond(g: GirlsBarState['girls'][GirlsBarGirlId]): string {
  if (g.conquered) return '特別な人';
  if (g.visits === 0) return 'はじめまして';
  const warmth = (g.affection + g.trust) / 2;
  return warmth >= 65 ? '気になる存在' : warmth >= 40 ? 'お気に入り' : warmth >= 18 ? '顔なじみ' : '顔見知り';
}

interface CastCard {
  root: HTMLButtonElement;
  name: HTMLElement;
  title: HTMLElement;
  bond: HTMLElement;
  visits: HTMLElement;
  hearts: SVGSVGElement[];
}

/** An evening at the counter: cast on the left, the bottle list on the right, talk along the bottom. */
class GirlsBarPanel {
  readonly root = h('section', 'rr-modal rr-velvet');
  private readonly cash = h('strong');
  private readonly cards = new Map<GirlsBarGirlId, CastCard>();
  private readonly drinks: Array<{ button: HTMLButtonElement; price: number }> = [];
  private readonly speaker = h('strong', 'rr-velvet-name');
  private readonly turn = h('span', 'rr-velvet-turn');
  private readonly line = h('p', 'rr-velvet-line');
  private readonly choices = h('div', 'rr-velvet-choices');
  private readonly invite: HTMLButtonElement;
  private readonly inviteNote = h('small');
  private readonly ending = h('div', 'rr-ending');
  private readonly endingKicker = h('span');
  private readonly endingTitle = h('h2');
  private readonly endingLine = h('p');
  /** Card for the morning after, shown once the evening has already moved on to the safehouse. */
  readonly dawn = h('div', 'rr-dawn');
  private readonly dawnLine = h('p');
  private dawnTimer = 0;
  private state: GirlsBarState | null = null;
  private shownChoices = '';
  private dismissed = false;
  private lastEnding: GirlsBarState['lastEnding'] | null = null;

  constructor(private readonly cb: HudCallbacks) {
    dialog(this.root, 'VELVET PALM');
    const castList = h('div', 'rr-velvet-cast');
    for (const id of CAST_ORDER) {
      const name = h('strong');
      const title = h('small');
      const feel = h('span', 'rr-cast-bond');
      const visits = h('span', 'rr-cast-visits');
      const hearts = Array.from({ length: 5 }, () => svg('0 0 16 16', HEART));
      const root = button('', `rr-cast is-${id}`, () => cb.onGirlsBarSelectGirl(id));
      const meta = h('span', 'rr-cast-hearts');
      meta.append(...hearts);
      root.append(h('span', 'rr-cast-face', svg('0 0 64 64', ...CAST_BUST[id])), h('span', 'rr-cast-text', h('span', 'rr-cast-head', name, title), meta, h('span', 'rr-cast-foot', feel, visits)));
      this.cards.set(id, { root, name, title, bond: feel, visits, hearts });
      castList.append(root);
    }
    const drawer = h('div', 'rr-velvet-drinks', h('h3', '', 'ドリンクメニュー'));
    for (const d of DRINKS) {
      const b = button('', 'rr-drink', () => cb.onGirlsBarOrderDrink(d.id));
      b.append(svg('0 0 24 24', d.icon), h('span', '', d.label), h('b', '', money(d.price)));
      this.drinks.push({ button: b, price: d.price });
      drawer.append(b);
    }
    this.invite = button('アフターに誘う', 'rr-invite', cb.onGirlsBarInviteAfter);
    this.invite.append(this.inviteNote);
    this.line.setAttribute('aria-live', 'polite');
    this.ending.append(h('div', 'rr-ending-card', this.endingKicker, this.endingTitle, this.endingLine, h('div', 'rr-ending-actions',
      button('店に残る', 'is-ghost', () => {
        this.dismissed = true;
        this.render();
      }),
      button('退店する', 'rr-invite', cb.onCloseGirlsBar))));
    this.dawn.append(h('span', '', ENDINGS.take_home_success.kicker), h('h2', '', ENDINGS.take_home_success.title), this.dawnLine);
    this.dawn.setAttribute('role', 'status');
    this.dawn.hidden = true;
    const leave = button('退店する', 'is-ghost rr-leave', cb.onCloseGirlsBar);
    leave.append(h('kbd', '', 'Esc'));
    this.root.append(
      h('header', 'rr-velvet-top', h('span', 'rr-velvet-logo', 'Velvet Palm'), h('span', 'rr-velvet-cash', '所持金', this.cash)),
      castList,
      drawer,
      h('div', 'rr-velvet-talk', h('div', 'rr-velvet-say', h('div', 'rr-velvet-who', this.speaker, this.turn), this.line, h('div', 'rr-velvet-actions', this.invite, leave)), this.choices),
      this.ending);
  }

  /** Digits answer the conversation, or pick who to sit with before it starts. Returns whether the key was used. */
  press(digit: number): boolean {
    const b = this.state;
    if (!b || !this.ending.hidden) return false;
    const choice = b.choices[digit - 1];
    if (choice) this.cb.onGirlsBarChoose(choice.id);
    else if (!b.activeGirlId && CAST_ORDER[digit - 1]) this.cb.onGirlsBarSelectGirl(CAST_ORDER[digit - 1]);
    else return false;
    return true;
  }

  greets(message: string): boolean {
    return !this.dawn.hidden && this.dawnLine.textContent === message;
  }

  /** Runs ahead of every phase change: a successful evening ends in another place, with the card still to show. */
  track(s: GameSnapshot): void {
    const b = s.girlsBar;
    if (this.lastEnding !== null && b.lastEnding !== this.lastEnding) {
      this.dismissed = false;
      if (b.lastEnding === 'take_home_success' && s.phase !== 'girls_bar' && !this.root.hidden) this.greetMorning(b);
    }
    this.lastEnding = b.lastEnding;
    // Any other window takes its place
    if (s.phase !== 'playing') show(this.dawn, false);
  }

  private greetMorning(b: GirlsBarState): void {
    setText(this.dawnLine, b.endingMessage ?? '');
    show(this.dawn, true);
    window.clearTimeout(this.dawnTimer);
    this.dawnTimer = window.setTimeout(() => show(this.dawn, false), 7000);
  }

  update(s: GameSnapshot): void {
    this.state = s.girlsBar;
    setText(this.cash, money(s.player.cash));
    const seated = s.girlsBar.activeGirlId !== null && s.girlsBar.lastEnding === 'none';
    for (const { button: b, price } of this.drinks) enable(b, seated && s.player.cash >= price);
    this.render();
  }

  private render(): void {
    const b = this.state;
    if (!b) return;
    for (const [id, card] of this.cards) {
      const g = b.girls[id];
      const active = id === b.activeGirlId;
      setText(card.name, g.name);
      setText(card.title, g.title);
      setText(card.bond, bond(g));
      setText(card.visits, g.visits > 0 ? `来店 ${g.visits}回` : '初来店');
      const lit = g.conquered ? 5 : Math.round((g.affection + g.trust) / 40);
      card.hearts.forEach((el, i) => toggle(el, 'is-on', i < lit));
      toggle(card.root, 'is-active', active);
      if (card.root.getAttribute('aria-pressed') !== String(active)) card.root.setAttribute('aria-pressed', String(active));
      // Calling the same person over again would restart the chat
      enable(card.root, !active);
    }
    const girl = b.activeGirlId ? b.girls[b.activeGirlId] : null;
    if (this.root.dataset.cast !== (b.activeGirlId ?? '')) this.root.dataset.cast = b.activeGirlId ?? '';
    setText(this.speaker, girl?.name ?? 'VELVET PALM');
    setText(this.turn, girl && b.choices.length > 0 ? `会話 ${Math.min(b.turnIndex + 1, b.maxTurnsPerVisit)} / ${b.maxTurnsPerVisit}` : '');
    setText(this.line, b.dialogue);

    const key = b.choices.length > 0 ? b.choices.map((c) => c.id).join('|') : girl ? (b.lastEnding === 'none' ? 'last-call' : 'over') : 'pick';
    if (key !== this.shownChoices) {
      this.shownChoices = key;
      this.choices.replaceChildren(...(b.choices.length > 0
        ? b.choices.map((c, i) => {
          const el = button('', 'rr-choice', () => this.cb.onGirlsBarChoose(c.id));
          el.append(h('kbd', '', String(i + 1)), h('span', '', c.text));
          return el;
        })
        : [h('p', 'rr-velvet-idle', key === 'pick' ? '左のカードから話したいキャストを選ぼう' : key === 'last-call' ? '最後の一杯を贈るか、アフターに誘うか。' : '別のキャストと話すか、今夜はここまで。')]));
    }
    enable(this.invite, b.canInviteAfter);
    setText(this.inviteNote, b.canInviteAfter ? '今がチャンス' : b.lastEnding !== 'none' ? '今夜はここまで' : '会話のあとで');

    const over = b.lastEnding !== 'none' && !this.dismissed;
    show(this.ending, over);
    if (b.lastEnding === 'none') return;
    const card = ENDINGS[b.lastEnding];
    this.ending.dataset.kind = b.lastEnding;
    setText(this.endingKicker, card.kicker);
    setText(this.endingTitle, card.title);
    setText(this.endingLine, b.endingMessage ?? '');
  }

  dispose(): void {
    window.clearTimeout(this.dawnTimer);
  }
}

/* ------------------------------------------------------------------ */
/* Street bulletin board                                               */
/* ------------------------------------------------------------------ */

/** Booking photo outlines: head, hair and shoulders, in paint order. */
const MUGSHOTS: string[][] = [
  ['M24 38h16v12H24ZM32 12c8 0 12 6 12 14s-5 18-12 18-12-10-12-18 4-14 12-14Z', 'M19 25c-1-11 5-16 13-16s14 5 13 16l-3-6c-6 1-14 1-20 0Z', 'M8 72c0-15 7-20 17-23 4 4 10 4 14 0 10 3 17 8 17 23Z'],
  ['M25 38h14v12H25ZM32 13c7 0 11 6 11 14s-5 16-11 16-11-8-11-16 4-14 11-14Z', 'M17 48C15 22 20 8 32 8s17 14 15 40c-3 1-5 0-6-2 3-9 2-18-1-24-5 2-12 2-17-1-3 7-4 16-1 25-1 2-3 3-5 2Z', 'M10 72c0-14 7-19 16-22 4 3 8 3 12 0 9 3 16 8 16 22Z'],
  ['M23 38h18v12H23ZM32 12c9 0 13 6 13 14s-6 18-13 18-13-10-13-18 4-14 13-14Z', 'M20 20c2-8 7-11 12-11s10 3 12 11c-7-3-17-3-24 0ZM20 30c2 16 22 16 24 0 1 12-4 18-12 18s-13-6-12-18Z', 'M5 72c0-16 8-20 19-23 4 4 12 4 16 0 11 3 19 7 19 23Z']
];
/** The protagonist in black against the height chart: cropped hair, broad shoulders, chain. */
const MUGSHOT_PLAYER = [
  'M32 8c8 0 12.500 5.500 12.500 14 0 2 1 2 1 4.500s-1.500 4-2.200 4C42 36 40 39 39 40v6c9 2.500 18 5 20 26H5c2-21 11-23.500 20-26v-6c-1-1-3-4-4.300-9.500-.7 0-2.200-1.500-2.200-4s1-2.500 1-4.500C19.500 13.500 24 8 32 8Z',
  'M22 50c2 9 6 13 10 13s8-4 10-13l-1.600-.5c-2 7-5 11-8.400 11s-6.400-4-8.400-11Z'
];

/** Weathered cork and paper. What is pinned up is all it says. */
class WantedBoardPanel {
  readonly root = h('section', 'rr-modal rr-board');
  private readonly cork = h('div', 'rr-cork');
  private shown = '';

  constructor(cb: HudCallbacks) {
    dialog(this.root, '掲示板');
    const close = button('閉じる', 'rr-board-close', cb.onCloseWantedBoard);
    close.append(h('kbd', '', 'Esc'));
    this.root.append(h('div', 'rr-board-frame', h('header', '', h('h2', '', '掲示板'), h('span', '', 'PALM BAY POLICE DEPT.'), close), this.cork));
  }

  update(b: WantedBoardState): void {
    const key = JSON.stringify(b);
    if (key === this.shown) return;
    this.shown = key;
    const chart = (): HTMLElement => h('i', 'rr-chart');
    const papers = b.otherFugitives.map((f, i) => h('article', 'rr-poster',
      h('strong', 'rr-poster-head', 'WANTED'),
      h('div', `rr-mug is-${i % MUGSHOTS.length}`, chart(), svg('0 0 64 72', ...MUGSHOTS[i % MUGSHOTS.length])),
      h('h3', '', f.name),
      h('b', '', money(f.bounty)),
      h('p', '', f.crime)));
    const note = (title: string, body: string, cls: string): HTMLElement => h('article', `rr-note ${cls}`, h('h3', '', title), h('p', '', body));
    const notes = [note('迷い猫をさがしています', '茶トラ、右耳に切れ込み。ビーチ通り付近で見かけた方は交番まで。', 'is-white'),
      note('防犯パトロール', '毎週土曜 19時、広場集合。戸締まりは二度確認を。', 'is-blue'), note('フリーマーケット', '日曜の朝、遊歩道にて。出店者募集中。', 'is-yellow')];
    toggle(this.cork, 'is-listed', b.playerListed);
    this.cork.replaceChildren(...(b.playerListed ? [this.poster(b)] : []), h('div', 'rr-papers', ...papers, ...notes));
  }

  private poster(b: WantedBoardState): HTMLElement {
    const charges = h('ul');
    charges.append(...b.charges.map((c) => h('li', '', c)));
    return h('article', 'rr-poster is-you',
      h('i', 'rr-tape'), h('i', 'rr-tape'),
      h('strong', 'rr-poster-head', 'WANTED', h('span', '', '指名手配')),
      h('div', 'rr-mug', h('i', 'rr-chart'), svg('0 0 64 72', ...MUGSHOT_PLAYER)),
      h('span', 'rr-poster-label', '懸賞金'),
      h('b', '', money(b.bountyAmount)),
      charges,
      h('p', '', `目撃情報 ${b.sightingsCount}件　心当たりのある方は最寄りの警察署へ`));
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

/* ------------------------------------------------------------------ */
/* Weapon wheel                                                        */
/* ------------------------------------------------------------------ */

interface WeaponSheet {
  id: WeaponId;
  /** Screen angle in degrees, clockwise from the right. */
  angle: number;
  art: string;
  category: string;
  /** Damage per trigger pull, shots per second, metres, rounds. Mirrors the simulation. */
  damage: number;
  rate: number;
  range: number;
  mag: number;
  reserve: number;
}
const WHEEL: readonly WeaponSheet[] = [
  { id: 'none', angle: -90, art: 'unarmed', category: '銃をしまう', damage: 20, rate: 2.6, range: 2, mag: 0, reserve: 0 },
  { id: 'pistol', angle: -18, art: 'pistol', category: 'サイドアーム', damage: 52, rate: 3.6, range: 90, mag: 12, reserve: 60 },
  { id: 'smg', angle: 54, art: 'smg', category: 'サブマシンガン', damage: 26, rate: 11.1, range: 90, mag: 28, reserve: 168 },
  { id: 'shotgun', angle: 126, art: 'shotgun', category: '両手武器', damage: 140, rate: 1.3, range: 36, mag: 8, reserve: 40 },
  { id: 'rifle', angle: 198, art: 'rifle', category: '両手武器', damage: 42, rate: 8.3, range: 180, mag: 30, reserve: 150 }
];
/** Full bar of each figure. Square-root scaled, or the shotgun and the rifle would flatten everyone else. */
const STATS: ReadonlyArray<{ key: 'damage' | 'rate' | 'range' | 'mag'; label: string; full: number; read: (v: number) => string }> = [
  { key: 'damage', label: 'ダメージ', full: 140, read: (v) => String(v) },
  { key: 'rate', label: '連射', full: 11.1, read: (v) => `${v.toFixed(1)}/秒` },
  { key: 'range', label: '射程', full: 180, read: (v) => `${v}m` },
  { key: 'mag', label: '装弾数', full: 30, read: (v) => (v > 0 ? `${v}発` : '–') }
];
/** Pointer travel that reaches the rim, and the slack around the hub before a direction counts. */
const WHEEL_TRAVEL = 120;
const WHEEL_SLACK = 22;
const LOCK = 'M5 7V5a3 3 0 0 1 6 0v2h1v7H4V7Zm1.500 0h3V5a1.500 1.500 0 0 0-3 0Z';

/** Five glass tiles round a hub. Steered by relative pointer travel, so it works while the cursor is captured. */
class WeaponWheel {
  readonly root = h('section', 'rr-wheel');
  private readonly tiles = new Map<WeaponId, { root: HTMLButtonElement; mag: HTMLElement; reserve: HTMLElement; locked: boolean }>();
  private readonly needle = h('i', 'rr-wheel-needle');
  private readonly name = h('strong');
  private readonly kind = h('span');
  private readonly cardName = h('strong');
  private readonly cardKind = h('span');
  private readonly bars: Array<{ value: HTMLElement; bar: HTMLElement }> = [];
  /** Rounds per gun as last seen in hand: a snapshot only describes the one being carried. */
  private readonly ammo = new Map<WeaponId, { mag: number; reserve: number }>();
  private owned: readonly WeaponId[] = [];
  private equipped: WeaponId = 'none';
  private picked: WeaponId = 'none';
  private x = 0;
  private y = 0;

  constructor(private readonly cb: HudCallbacks) {
    dialog(this.root, '武器ホイール');
    this.root.hidden = true;
    const ring = h('div', 'rr-wheel-ring', h('i', 'rr-wheel-line'), this.needle, h('div', 'rr-wheel-hub', this.name, this.kind));
    for (const w of WHEEL) {
      const mag = h('b');
      const reserve = h('span');
      const lock = svg('0 0 16 16', LOCK);
      const root = h('button', `rr-wheel-tile is-${w.id}`, picture(`weapons/${w.art}`, 'rr-wheel-art'), h('div', 'rr-wheel-ammo', lock, mag, reserve));
      root.type = 'button';
      const a = (w.angle * Math.PI) / 180;
      root.style.setProperty('--x', Math.cos(a).toFixed(4));
      root.style.setProperty('--y', Math.sin(a).toFixed(4));
      root.setAttribute('aria-label', WEAPON_LABEL[w.id]);
      root.addEventListener('pointerenter', () => this.pick(w.id));
      root.addEventListener('click', () => {
        root.blur();
        if (!this.has(w.id)) return;
        this.pick(w.id);
        this.confirm();
      });
      this.tiles.set(w.id, { root, mag, reserve, locked: false });
      ring.append(root);
    }
    const card = h('aside', 'rr-wheel-card', h('header', '', this.cardName, this.cardKind));
    for (const st of STATS) {
      const value = h('b');
      const bar = h('div', 'rr-bar', h('i'));
      this.bars.push({ value, bar });
      card.append(h('div', 'rr-wheel-stat', h('span', '', st.label), value, bar));
    }
    this.root.append(ring, card);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  private has(id: WeaponId): boolean {
    return id === 'none' || this.owned.includes(id);
  }

  setOpen(open: boolean): void {
    if (open === this.isOpen) return;
    if (open) {
      this.x = this.y = 0;
      this.picked = this.equipped;
      this.paint();
    }
    show(this.root, open);
  }

  move(dx: number, dy: number): void {
    if (!this.isOpen || !Number.isFinite(dx) || !Number.isFinite(dy)) return;
    this.x += dx;
    this.y += dy;
    const len = Math.hypot(this.x, this.y);
    if (len > WHEEL_TRAVEL) {
      this.x *= WHEEL_TRAVEL / len;
      this.y *= WHEEL_TRAVEL / len;
    }
    if (len < WHEEL_SLACK) return this.paint();
    const at = (Math.atan2(this.y, this.x) * 180) / Math.PI;
    let best: WeaponId = this.picked;
    let gap = Infinity;
    for (const w of WHEEL) {
      if (!this.has(w.id)) continue;
      const d = Math.abs(((((w.angle - at) % 360) + 540) % 360) - 180);
      if (d < gap) {
        gap = d;
        best = w.id;
      }
    }
    this.picked = best;
    this.paint();
  }

  confirm(): void {
    if (!this.isOpen) return;
    this.setOpen(false);
    this.cb.onEquipWeapon(this.picked);
  }

  private pick(id: WeaponId): void {
    if (!this.has(id)) return;
    this.picked = id;
    this.paint();
  }

  track(s: GameSnapshot): void {
    if (s.phase === 'title') this.ammo.clear();
    const { weaponState: w, ownedWeapons, equippedWeapon } = s.player;
    if (w.id !== 'none') this.ammo.set(w.id, { mag: w.magAmmo, reserve: w.reserveAmmo });
    this.owned = ownedWeapons;
    this.equipped = equippedWeapon;
    if (this.isOpen) this.paint();
  }

  private paint(): void {
    toggle(this.needle, 'is-on', Math.hypot(this.x, this.y) >= WHEEL_SLACK);
    setVar(this.needle, '--a', `${((Math.atan2(this.y, this.x) * 180) / Math.PI).toFixed(1)}deg`);
    for (const w of WHEEL) {
      const tile = this.tiles.get(w.id);
      if (!tile) continue;
      const has = this.has(w.id);
      toggle(tile.root, 'is-locked', !has);
      toggle(tile.root, 'is-picked', has && w.id === this.picked);
      toggle(tile.root, 'is-equipped', w.id === this.equipped);
      tile.root.setAttribute('aria-disabled', String(!has));
      const ammo = this.ammo.get(w.id) ?? w;
      setText(tile.mag, !has ? '未所持' : w.id === 'none' ? '素手' : String(ammo.mag));
      setText(tile.reserve, has && w.id !== 'none' ? String(ammo.reserve) : '');
    }
    const sheet = WHEEL.find((w) => w.id === this.picked) ?? WHEEL[0];
    for (const el of [this.name, this.cardName]) setText(el, WEAPON_LABEL[sheet.id]);
    for (const el of [this.kind, this.cardKind]) setText(el, sheet.category);
    STATS.forEach((st, i) => {
      setText(this.bars[i].value, st.read(sheet[st.key]));
      setVar(this.bars[i].bar, '--v', pct(Math.sqrt(sheet[st.key]), Math.sqrt(st.full)));
    });
  }
}

/** One line of the key legend: what it does and how many are left. */
interface Hint {
  root: HTMLElement;
  value: HTMLElement;
}
/** On-foot actions. Those marked `street` need room to draw or shout, so the casino floor leaves them out. */
const HINTS = [
  { key: 'weaponWheel', label: '武器ホイール', street: true },
  { key: 'holster', label: '銃出し入れ', street: true },
  { key: 'suppressor', label: 'サプレッサー', street: true },
  { key: 'shout', label: '威嚇', street: true },
  { key: 'subdue', label: '拘束', street: true },
  { key: 'smoke', label: 'スモーク', street: true },
  { key: 'medkit', label: '救急', street: false },
  { key: 'mask', label: 'マスク', street: false },
  { key: 'inventory', label: 'インベントリ', street: false }
] as const satisfies ReadonlyArray<{ key: KeyAction; label: string; street: boolean }>;
type HintKey = (typeof HINTS)[number]['key'];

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
  private readonly stars: HTMLElement[] = [];
  private readonly wanted = h('div', 'rr-wanted');
  private readonly heat = h('div', 'rr-heat');
  private readonly heatText = h('span');
  private readonly heatBar = h('div', 'rr-bar', h('i'));
  private readonly masthead = h('div', 'rr-masthead');
  private readonly clock = h('div', 'rr-clock');
  private readonly clockText = h('strong');
  private readonly clockWarn = h('span');
  private readonly cash = h('strong', 'rr-cash');
  private readonly bag = h('div', 'rr-load');
  private readonly bagWeight = h('b');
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
  private readonly legend = h('dl', 'rr-legend rr-hints');
  private readonly hints = new Map<HintKey, Hint>();
  private readonly stamina = h('div', 'rr-bar rr-stamina', h('i'));
  private readonly ammo = h('div', 'rr-ammo');
  private readonly ammoMag = h('strong');
  private readonly ammoReserve = h('span');
  private readonly ammoArt = new Map<WeaponId, HTMLImageElement>();
  private readonly reloadBar = h('div', 'rr-bar rr-reload', h('i'));
  private readonly wheel: WeaponWheel;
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
  private readonly casino: CasinoBar;
  private readonly dolubako: DolubakoPrompt;
  private readonly counter: ExchangePanel;
  private readonly confront: ConfrontPanel;
  private readonly velvet: GirlsBarPanel;
  private readonly board: WantedBoardPanel;
  /** The machine the player sits at, if any. */
  private seat: string | null = null;
  /** Ahead of the game's own keys: the box opens by key, and Esc closes the topmost card only. */
  private readonly onPanelKey = (e: KeyboardEvent): void => {
    if (e.repeat || this.isCapturingKeybind()) return;
    if (e.code === binds.jugglerDolubako && this.seat) this.openDolubakoPrompt(this.seat);
    if (this.phase === 'girls_bar') {
      const digit = /^(?:Digit|Numpad)([1-5])$/.exec(e.code);
      if (digit && this.velvet.press(Number(digit[1]))) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }
    if (e.code !== 'Escape') return;
    if (this.dolubako.machineId) this.dolubako.close();
    else if (this.phase === 'confront') this.cb.onCloseConfrontation();
    else if (this.phase === 'girls_bar') this.cb.onCloseGirlsBar();
    else if (this.phase === 'wanted_board') this.cb.onCloseWantedBoard();
    else if (this.phase === 'exchange' || this.phase === 'settlement') this.cb.onCloseExchange();
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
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

  /* loading */
  private readonly loading = h('div', 'rr-loading');
  private readonly loadingTitle = h('strong', 'rr-loading-title');
  private readonly loadingDetail = h('p', 'rr-loading-detail');
  private readonly loadingBar = h('div', 'rr-loading-track', h('i'));
  private readonly loadingPct = h('span', 'rr-loading-pct');
  private readonly loadingTip = h('p', 'rr-loading-tip');
  private tipTimer = 0;
  private tipIndex = Math.floor(Math.random() * LOADING_TIPS.length);

  constructor(container: HTMLElement, private readonly cb: HudCallbacks) {
    this.startBtn = button('新規スタート', 'is-primary is-large', cb.onStartNewGame);
    this.continueBtn = button('続きから', 'is-large', cb.onContinueGame);
    this.bribeBtn = button('賄賂', 'is-gold', () => cb.onCaughtChoice('bribe'));
    this.resetBtn = button('セーブを削除', 'is-ghost is-danger', () => this.requestReset());
    this.titlePanel = new SettingsPanel(cb);
    this.inventory = new InventoryPanel(cb);
    this.search = new SearchPanel(cb);
    this.casino = new CasinoBar(cb);
    this.dolubako = new DolubakoPrompt(cb);
    this.counter = new ExchangePanel(cb);
    this.confront = new ConfrontPanel(cb);
    this.velvet = new GirlsBarPanel(cb);
    this.board = new WantedBoardPanel(cb);
    this.pausePanel = new SettingsPanel(cb);
    this.wheel = new WeaponWheel(cb);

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
    this.root.append(this.vignetteEl, this.game, this.wheel.root, this.titleScreen, this.search.root, this.search.tip.root, this.inventory.root, this.casino.root, this.dolubako.root, this.counter.root, this.confront.root, this.velvet.root, this.board.root, this.shop, this.caught, this.pause, this.over, this.velvet.dawn, this.toasts);
    for (const el of [this.game, this.titleScreen, this.search.root, this.inventory.root, this.casino.root, this.counter.root, this.confront.root, this.velvet.root, this.board.root, this.shop, this.caught, this.pause, this.over]) el.hidden = true;
    for (const [el, label] of [[this.shop, '闇市場'], [this.caught, '警察に包囲された'], [this.pause, 'ポーズメニュー'], [this.over, 'ゲームオーバー']] as const) dialog(el, label);
    window.addEventListener('keydown', this.onPanelKey, true);
    window.addEventListener('keydown', this.onBedKey);
    window.addEventListener('keydown', this.onEscape);
    this.buildLoading();
    container.append(this.root);
  }

  isCapturingKeybind(): boolean {
    return this.titlePanel.isCapturing || this.pausePanel.isCapturing;
  }

  openDolubakoPrompt(machineId: string): void {
    this.dolubako.open(machineId);
  }

  /** Opens on the weapon in hand. Only live play has room for it. */
  setWeaponWheelOpen(open: boolean): void {
    this.wheel.setOpen(open && this.phase === 'playing');
    toggle(this.game, 'is-behind', this.wheel.isOpen);
  }

  /** Relative pointer travel in pixels, screen axes. */
  moveWeaponWheel(dx: number, dy: number): void {
    this.wheel.move(dx, dy);
  }

  confirmWeaponWheel(): void {
    this.wheel.confirm();
  }

  isWeaponWheelOpen(): boolean {
    return this.wheel.isOpen;
  }

  /* ----------------------------- loading ------------------------------ */

  private buildLoading(): void {
    this.loading.setAttribute('role', 'status');
    this.loading.setAttribute('aria-live', 'polite');
    this.loading.append(
      h('div', 'rr-loading-sun'),
      h('div', 'rr-loading-main',
        h('span', 'rr-loading-kicker', 'PALM BAY // HEIST 3D'),
        h('div', 'rr-loading-logo', 'SUNSET SYNDICATE'),
        h('div', 'rr-loading-stage', this.loadingTitle, this.loadingPct),
        this.loadingBar,
        this.loadingDetail),
      this.loadingTip
    );
    this.loading.inert = true;
    // Outside the HUD layer, whose own stacking context would hold it below other overlays
    document.body.append(this.loading);
  }

  /** Full-screen curtain between places. The caller raises it, prepares the view, then lowers it. */
  setLoading(state: LoadingOverlayState): void {
    const open = this.loading.classList.contains('is-open');
    if (!state.visible) {
      window.clearInterval(this.tipTimer);
      this.tipTimer = 0;
      if (open) setVar(this.loadingBar, '--p', '1');
      toggle(this.loading, 'is-open', false);
      this.loading.inert = true;
      return;
    }
    if (!open) {
      this.loading.inert = false;
      toggle(this.loading, 'is-open', true);
      // A new curtain starts from an empty bar instead of sliding back from the last one
      toggle(this.loadingBar, 'is-reset', true);
      setVar(this.loadingBar, '--p', '0');
      void this.loadingBar.offsetWidth;
      toggle(this.loadingBar, 'is-reset', false);
      this.tipIndex = (this.tipIndex + 1) % LOADING_TIPS.length;
    }
    const known = state.progress !== undefined && Number.isFinite(state.progress);
    // Accepts 0..1 and, leniently, percentages
    const raw = known ? (state.progress as number) : 0;
    const progress = Math.max(0, Math.min(1, raw > 1 ? raw / 100 : raw));
    toggle(this.loadingBar, 'is-unknown', !known);
    if (known) setVar(this.loadingBar, '--p', progress.toFixed(3));
    setText(this.loadingPct, known ? `${Math.round(progress * 100)}%` : '');
    setText(this.loadingTitle, state.title ?? 'ロード中');
    setText(this.loadingDetail, state.detail ?? '街とマテリアルを準備しています…');
    window.clearInterval(this.tipTimer);
    this.tipTimer = 0;
    if (state.tip) setKeyed(this.loadingTip, state.tip);
    else {
      const tip = (): void => setKeyed(this.loadingTip, LOADING_TIPS[this.tipIndex]);
      tip();
      this.tipTimer = window.setInterval(() => {
        this.tipIndex = (this.tipIndex + 1) % LOADING_TIPS.length;
        tip();
      }, 3600);
    }
  }

  /* ------------------------------ build ------------------------------ */

  private muteButton(cls: string): HTMLButtonElement {
    const b = button('', `rr-mute ${cls}`, this.cb.onToggleMute);
    // Speaker, then its waves or the cross that replaces them
    b.append(svg('0 0 24 24', 'M4 9.200h3.600L12.600 5v14l-5-4.200H4Z', 'M15.600 9.200a4 4 0 0 1 0 5.600M18 6.600a7.600 7.600 0 0 1 0 10.800', 'm16 9.600 4.800 4.800m0-4.800L16 14.400'));
    b.setAttribute('aria-label', 'サウンド');
    this.muteBtns.push(b);
    return b;
  }

  private buildTitle(): void {
    const steps = h('ol', 'rr-steps');
    for (const [n, title, body] of [
      ['①', '下見して盗む', '[M] でマスク、[Q] で威嚇。商品から金塊まで奪う'],
      ['②', '故買屋で売る', '盗品は路地裏の故買屋で現金に。装備・家・事業に投資しよう'],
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
        h('h1', '', h('span', 'rr-logo', 'SUNSET SYNDICATE'), h('span', 'rr-logo-sub', h('i', '', '//'), ' PALM BAY')),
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
    if (!open) this.titlePanel.rest();
    if (open) this.titleSettings.focus({ preventScroll: true });
  }

  private buildGameplay(): void {
    for (let i = 0; i < 4; i++) {
      const s = h('i', '', '★');
      this.stars.push(s);
      this.wanted.append(s);
    }
    this.heat.append(this.heatText, this.heatBar);
    const topLeft = h('div', 'rr-corner is-tl', this.masthead, this.wanted, this.heat);

    this.clock.append(this.clockWarn, this.clockText);
    this.bag.append(svg('0 0 24 24', 'M8.500 7V5.500A3.500 3.500 0 0 1 12 2a3.500 3.500 0 0 1 3.500 3.500V7H18l1.500 14h-15L6 7Zm1.800 0h3.400V5.500a1.700 1.700 0 0 0-3.400 0Z'), this.bagWeight);
    this.bag.title = 'バッグ容量';
    const topRight = h('div', 'rr-corner is-tr', this.clock, this.cash, this.bag);

    const cell = (label: string, value: HTMLElement, bar: HTMLElement | null = null): HTMLElement => h('div', '', h('span', '', label), value, bar);
    this.raid.setAttribute('role', 'status');
    this.raid.append(h('header', '', this.raidTitle, this.raidTime), h('div', 'rr-raid-cells', cell('残り襲撃隊', this.raidLeft), cell('防壁', this.raidWall, this.raidWallBar), cell('タレット', this.raidTurret)), this.raidLoss);
    for (const o of BED_OPTIONS) {
      const b = button('', 'is-small', () => this.cb.onSleepToHour(o.hour));
      b.append(h('kbd', '', o.key), o.label);
      this.bed.append(b);
    }

    const bottomLeft = h('div', 'rr-corner is-bl', this.buff, h('div', 'rr-dial', this.mapRing, this.muteButton('is-icon')), this.stamina);
    this.stamina.setAttribute('role', 'meter');
    this.stamina.setAttribute('aria-label', 'スタミナ');

    for (const w of WHEEL) {
      if (w.id === 'none') continue;
      const img = picture(`weapons/${w.art}`, 'rr-ammo-art');
      this.ammoArt.set(w.id, img);
      this.ammo.append(img);
    }
    this.ammo.append(h('div', 'rr-ammo-count', this.ammoMag, this.ammoReserve, this.reloadBar));
    for (const { key, label } of HINTS) {
      const value = h('b');
      const root = h('div', '', h('dt', '', keyCap(key)), h('dd', '', label, value));
      this.hints.set(key, { root, value });
      this.legend.append(root);
    }
    this.speedo.append(h('div', 'rr-speed-row', this.speed, h('span', '', 'km/h'), h('div', 'rr-speed-tags', this.boost, this.turbo)), this.speedBar);
    const bottomRight = h('div', 'rr-corner is-br', this.speedo, this.ammo, this.legend);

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
    const centre = h('div', 'rr-centre', this.exchange, this.prompt, this.bed, this.vehiclePrompt);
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
        // The morning card already carries this line
        if (!this.velvet.greets(e.message) && !(autosave && e.message === 'セーブしました')) this.pushToast(e.message, e.tone);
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
    this.velvet.track(s);
    this.wheel.track(s);
    if (s.phase !== this.phase) this.enterPhase(s.phase, s.shopMode);
    this.handleEvents(events);
    for (const e of events) if (e.type === 'casino_result') this.casino.announce(e, s);

    if (adoptBinds(s.settings.keybinds)) repaintKeys(this.root);

    for (const b of this.muteBtns) {
      const on = String(!isMuted);
      if (b.getAttribute('aria-pressed') !== on) b.setAttribute('aria-pressed', on);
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
    this.updateHints(s);
    this.updateMoney(s);
    this.updateClock(s);
    this.updateCentre(s, dt);
    this.updateVitals(s);
    if (s.phase === 'playing' || s.phase === 'looting') this.minimap.draw(s);
    if (s.phase === 'inventory') this.inventory.update(s);
    if (s.phase === 'looting') this.search.update(s);
    if (s.phase === 'casino') this.casino.update(s);
    this.seat = s.phase === 'casino' ? s.casino.activeJugglerId : null;
    toggle(this.toasts, 'is-seated', this.seat !== null);
    this.dolubako.update(s);
    if (s.exchangeMode) this.counter.update(s);
    if (s.phase === 'confront') this.confront.update(s);
    if (s.phase === 'girls_bar') this.velvet.update(s);
    if (s.phase === 'wanted_board' && s.wantedBoard) this.board.update(s.wantedBoard);
    if (s.phase === 'shop') this.updateShop(s);
    if (s.phase === 'caught') this.updateCaught(s);
  }

  private enterPhase(phase: GamePhase, shopMode: GameSnapshot['shopMode']): void {
    this.phase = phase;
    show(this.titleSettings, false);
    this.titlePanel.rest();
    this.pausePanel.rest();
    if (phase === 'shop') this.selectTab(shopMode === 'garage' ? 'garage' : 'all');
    show(this.titleScreen, phase === 'title');
    // At the tables only the bar remains: the machines are the interface
    const lounge = phase === 'girls_bar';
    show(this.game, phase !== 'title' && phase !== 'casino' && !lounge && phase !== 'wanted_board');
    show(this.search.root, phase === 'looting');
    if (phase !== 'looting') this.search.close();
    show(this.inventory.root, phase === 'inventory');
    show(this.casino.root, phase === 'casino');
    if (phase === 'casino') this.casino.open();
    show(this.counter.root, phase === 'exchange' || phase === 'settlement');
    show(this.confront.root, phase === 'confront');
    if (phase !== 'confront') this.confront.close();
    show(this.velvet.root, lounge);
    show(this.board.root, phase === 'wanted_board');
    if (phase === 'title') this.dolubako.close();
    show(this.shop, phase === 'shop');
    show(this.caught, phase === 'caught');
    show(this.pause, phase === 'paused');
    show(this.over, phase === 'gameover');
    if (phase !== 'playing') this.setWeaponWheelOpen(false);
    const live = phase === 'playing' || phase === 'looting';
    toggle(this.game, 'is-dimmed', !live);
    toggle(this.toasts, 'is-low', !live && phase !== 'title' && phase !== 'casino' && !lounge);
    if (this.resetArmed) this.disarmReset();
    // Focus the dialog itself, never a button: a held Space or E must not pick a choice.
    const sheet = {
      shop: this.shop, caught: this.caught, paused: this.pause, gameover: this.over, inventory: this.inventory.root, looting: this.search.root, casino: this.casino.root,
      confront: this.confront.root, exchange: this.counter.root, settlement: this.counter.root, girls_bar: this.velvet.root, wanted_board: this.board.root, title: null, playing: null
    }[phase];
    sheet?.focus({ preventScroll: true });
  }

  private updateStatus(p: PlayerState): void {
    // A clean record needs no stars; they only appear once earned
    show(this.wanted, p.wantedLevel > 0);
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
    setText(this.masthead, { home: 'SAFEHOUSE', city: 'PALM BAY', casino: 'GOLDEN PALM' }[map]);
  }

  /** The legend follows the situation: nothing to draw behind a wheel, no guns on the casino floor. */
  private updateHints(s: GameSnapshot): void {
    const p = s.player;
    const live = s.phase === 'playing' && !p.inVehicleId;
    show(this.subdue, live && Boolean(p.subduePrompt));
    if (p.subduePrompt) setKeyed(this.subdue, p.subduePrompt);
    const cooling = p.shoutCooldown > 0;
    const suppressor = p.ownedTools.includes('suppressor');
    const state: Record<HintKey, { value?: string; on?: boolean; off?: boolean }> = {
      weaponWheel: {},
      holster: { on: p.equippedWeapon !== 'none', off: p.ownedWeapons.length === 0 },
      suppressor: { on: suppressor && p.suppressorAttached, off: !suppressor },
      shout: { value: cooling ? `${Math.ceil(p.shoutCooldown)}秒` : '', off: cooling },
      subdue: { value: `×${p.zipTieCount}`, off: p.zipTieCount <= 0 },
      smoke: { value: `×${p.smokeCount}`, off: p.smokeCount <= 0 },
      medkit: { value: `×${p.medkitCount}`, off: p.medkitCount <= 0 },
      mask: { on: p.isMasked },
      inventory: {}
    };
    for (const { key, street } of HINTS) {
      const hint = this.hints.get(key);
      if (!hint) continue;
      const { value = '', on = false, off = false } = state[key];
      show(hint.root, !(p.inVehicleId && key !== 'inventory' && key !== 'medkit') && !(street && s.currentMap === 'casino'));
      setText(hint.value, value);
      toggle(hint.root, 'is-on', on);
      toggle(hint.root, 'is-off', off);
    }
  }

  private updateMoney(s: GameSnapshot): void {
    const p = s.player;
    setText(this.cash, money(p.cash));
    setText(this.bagWeight, `${Math.round(p.lootWeight)} / ${p.maxLootWeight}`);
    toggle(this.bag, 'is-heavy', p.maxLootWeight > 0 && p.lootWeight / p.maxLootWeight >= 0.7);
  }

  /** Clock badge, warning from nine in the evening, and the banner while the raid is on. */
  private updateClock(s: GameSnapshot): void {
    const { time, raid } = s;
    setText(this.clockText, `Day ${time.dayCount} ${time.formatted}`);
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
      this.setPromptKey(a.status === 'blocked' ? '!' : keyLabel('interact'));
      // The exchange badge spells out the batch size, so the label need not repeat it
      setText(this.promptLabel, a.label.replace(/\s*\/?\s*\$[\d,]+ずつ/, '').replace(/\s*\(\s*\)/, ''));
      const needsMask = a.status === 'blocked' && !p.isMasked && (a.blockedReason ?? '').includes('マスク');
      show(this.promptMask, needsMask);
      toggle(this.prompt, 'is-mask', needsMask);
      if (needsMask) this.setPromptKey(keyLabel('mask'));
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

  /** Long names such as "Space" shrink to fit the ring. */
  private setPromptKey(label: string): void {
    setText(this.promptKey, label);
    toggle(this.promptKey, 'is-long', label.length > 2);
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
    const wind = p.maxStamina > 0 ? p.stamina / p.maxStamina : 0;
    setVar(this.stamina, '--v', pct(p.stamina, p.maxStamina));
    toggle(this.stamina, 'is-low', wind < 0.3);
    const share = String(Math.round(wind * 100));
    if (this.stamina.getAttribute('aria-valuenow') !== share) this.stamina.setAttribute('aria-valuenow', share);
    show(this.buff, p.barBuffRemainingSec > 0);
    if (p.barBuffRemainingSec > 0) setText(this.buff, `バー効果　スタミナ +25%　${Math.floor(p.barBuffRemainingSec / 60)}:${String(Math.floor(p.barBuffRemainingSec % 60)).padStart(2, '0')}`);
    const car = p.inVehicleId ? s.vehicles.find((v) => v.id === p.inVehicleId) : undefined;
    show(this.speedo, Boolean(car));
    const armed = p.equippedWeapon !== 'none';
    show(this.ammo, armed && !car && s.currentMap !== 'casino');
    if (car) {
      const kmh = Math.abs(car.speed) * 3.6;
      setText(this.speed, String(Math.round(kmh)));
      setVar(this.speedBar, '--v', pct(kmh, car.kind === 'motorcycle' ? 101 : car.tuning.isSupercar ? 150 : [80, 104, 134][car.tuning.engineTier]));
      toggle(this.boost, 'is-on', car.boosting);
      show(this.turbo, car.hasTurbo);
      return;
    }
    if (!armed) return;
    const w = p.weaponState;
    for (const [id, img] of this.ammoArt) show(img, id === p.equippedWeapon);
    setText(this.ammoMag, String(w.magAmmo));
    setText(this.ammoReserve, ` / ${w.reserveAmmo}`);
    toggle(this.ammo, 'is-dry', w.magAmmo === 0);
    toggle(this.ammo, 'is-low', w.magAmmo > 0 && w.magAmmo <= w.magSize * 0.25);
    toggle(this.reloadBar, 'is-on', w.reloading);
    if (w.reloading) setVar(this.reloadBar, '--v', pct(w.reloadProgress, 1));
  }

  private updateShop(s: GameSnapshot): void {
    const p = s.player;
    const garage = s.shopMode === 'garage';
    setText(this.shopTitle, garage ? 'ガレージ整備台' : 'レニーの闇市場');
    setText(this.shopLine, garage ? '工具は揃ってる。部品代は所持金と金庫から' : 'lenny@blackmarket:~$ 所持金で足りない分は金庫から支払う');
    const funds = p.cash + (p.hasHomeSafe ? p.vaultCash : 0);
    setText(this.shopCash, money(funds));
    const have = new Set<string>([...p.ownedTools, ...p.ownedWeapons, ...p.upgrades, ...p.ownedBusinesses]);
    for (let t = 1; t <= p.garageTier; t++) have.add(`garage_expand_${t}`);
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
    window.clearInterval(this.tipTimer);
    this.loading.remove();
    window.removeEventListener('keydown', this.onEscape);
    window.removeEventListener('keydown', this.onPanelKey, true);
    window.removeEventListener('keydown', this.onBedKey);
    this.velvet.dispose();
    this.titlePanel.dispose();
    this.pausePanel.dispose();
    this.minimap.dispose();
    this.root.remove();
  }
}

export function createHudController(container: HTMLElement, callbacks: HudCallbacks): IHudController {
  return new HudController(container, callbacks);
}
