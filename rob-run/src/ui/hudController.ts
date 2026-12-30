import './styles.css';
import {
  SHOP_CATALOG,
  type ActiveInteraction,
  type EnterableBuildingId,
  type GameEvent,
  type GamePhase,
  type GameSettings,
  type GameSnapshot,
  type GraphicsQuality,
  type HudCallbacks,
  type IHudController,
  type LootCategory,
  type MapId,
  type PlayerState,
  type ShopCategory,
  type ShopItemSpec,
  type ToastTone,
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
  el.replaceChildren(...value.split(/(\[[A-Za-z0-9]+\])/).filter(Boolean).map((part) => (/^\[.+\]$/.test(part) ? h('kbd', '', part.slice(1, -1)) : part)));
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
  ['[1] [2] [R]', '武器の切替・リロード'],
  ['[V]', '一人称ADS（SMG）'],
  ['[Esc]', 'ポーズ・設定']
];

/** Break-in routes worth knowing, shown under the controls in the pause menu. */
const TIPS: Array<{ icon: string; title: string; body: string }> = [
  { icon: '割', title: 'ガラス破壊（銃・車突入）', body: '銃撃や車の突入で割って侵入。轟音で気づかれる' },
  { icon: '鍵', title: '裏口ピッキング侵入', body: '赤ランプの扉で [E] 長押し9秒（ロックピック3.8秒）' }
];

/** One hold at a fence or laundry counts out at most this much; mirrors the simulation. */
const EXCHANGE_BATCH = 10000;
const EXCHANGE_NOTES = 10;
/** Goods the back-alley dealer pays extra for, so the badge can show the real payout. */
const PREMIUM_RATE = 1.15;
const PREMIUM_GOODS: ReadonlySet<LootCategory> = new Set(['jewelry', 'art', 'electronics', 'bullion']);
const COP_NEAR = 45;

const CATEGORY_LABEL: Record<ShopCategory, string> = { tool: 'ツール', weapon: '武器', stealth: 'ステルス', upgrade: '装備', vehicle: '車両' };
const WEAPON_LABEL: Record<WeaponId, string> = { none: '素手', pistol: '9mm ピストル', smg: 'コンパクト SMG' };
const BUILDING_LABEL: Record<EnterableBuildingId, string> = {
  home_house: 'おうち',
  corner_store: 'コンビニ',
  pharmacy: '薬局',
  pawn_shop: '質屋',
  jewelry_store: '宝石店',
  art_gallery: '美術館',
  bank: '中央銀行',
  laundromat: 'コインランドリー',
  shell_office: 'ペーパー会社'
};
const TARGETS: EnterableBuildingId[] = ['corner_store', 'pharmacy', 'pawn_shop', 'jewelry_store', 'art_gallery', 'bank'];
const LOOT_LABEL: Record<LootCategory, string> = { consumables: '商品', medical: '医薬品', electronics: '電子機器', jewelry: '宝飾品', art: '美術品', bullion: '金塊' };

type ShopTab = 'all' | 'combat' | 'gear' | 'garage';
const SHOP_TABS: Array<{ id: ShopTab; label: string; holds: ShopCategory[] }> = [
  { id: 'all', label: 'すべて', holds: ['weapon', 'stealth', 'tool', 'upgrade', 'vehicle'] },
  { id: 'combat', label: '武器・ステルス', holds: ['weapon', 'stealth'] },
  { id: 'gear', label: 'ツール・装備', holds: ['tool', 'upgrade'] },
  { id: 'garage', label: 'ガレージ車両', holds: ['vehicle'] }
];
/** Short names for "XX が必要" hints. */
const REQUIRE_LABEL: Partial<Record<ShopItemSpec['id'], string>> = { mini_drill: 'ミニドリル', car_engine_1: 'スポーツエンジン' };

function controlsList(): HTMLElement {
  const dl = h('dl', 'rr-controls');
  for (const [keys, label] of CONTROLS) {
    const dt = h('dt');
    dt.append(...keys.split(' ').map((k) => h('kbd', '', k.replace(/[[\]]/g, ''))));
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
  'alarm_triggered', 'vault_open', 'drill_jam', 'loot_grabbed', 'fence_sold', 'laundered', 'purchase', 'mask_toggle', 'player_busted', 'back_door_open'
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
      return { message: `故買屋に売却！ 汚れた金 +${money(e.earned)}`, tone: 'success' };
    case 'laundered':
      return { message: `資金洗浄完了 +${money(e.cleanGained)}（手数料 ${Math.round(e.feeRate * 100)}%）`, tone: 'success' };
    case 'extracted': {
      const total = e.laundered + e.lootSold;
      return { message: total > 0 ? `帰宅成功！ +${money(total)}` : '無事に帰宅！ 次の計画を立てよう', tone: 'success' };
    }
    case 'map_changed':
      return e.map === 'city' ? { message: 'LOOTY BAY に到着', tone: 'info' } : { message: 'おうちに戻った', tone: 'info' };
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
  private readonly clean = h('strong');
  private readonly dirty = h('strong');
  private readonly cleanCard = h('div', 'rr-panel rr-card is-clean');
  private readonly dirtyCard = h('div', 'rr-panel rr-card is-dirty');
  private readonly dirtyNote = h('p', 'rr-note');
  private readonly cleanNote = h('p', 'rr-note');
  private readonly bag = h('div', 'rr-panel rr-card is-bag');
  private readonly bagItems = h('div', 'rr-chips');
  private bagKey = '';
  private readonly bagValue = h('strong');
  private readonly bagWeight = h('span');
  private readonly bagBar = h('div', 'rr-bar', h('i'));
  private readonly bagNote = h('p', 'rr-note');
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
  private readonly stealthSlots: Record<'shout' | 'tie' | 'silencer' | 'smoke', StealthSlot>;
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
  private readonly shop = h('section', 'rr-modal rr-shop');
  private readonly shopCash = h('strong');
  private readonly shopTitle = h('h2');
  private readonly shopLine = h('p');
  private readonly tabBtns = new Map<ShopTab, HTMLButtonElement>();
  private tab: ShopTab = 'all';
  private readonly cards: ShopCard[] = [];
  private readonly caught = h('section', 'rr-modal rr-caught');
  private readonly caughtLoot = h('strong');
  private readonly caughtDirty = h('strong');
  private readonly caughtTime = h('span');
  private readonly caughtBar = h('div', 'rr-bar', h('i'));
  private readonly bribeBtn: HTMLButtonElement;
  private readonly bribeCost = h('small');
  private readonly pause = h('section', 'rr-modal rr-pause');
  private readonly resetBtn: HTMLButtonElement;
  private readonly over = h('section', 'rr-modal rr-over');

  constructor(container: HTMLElement, private readonly cb: HudCallbacks) {
    this.startBtn = button('新規スタート', 'is-primary is-large', cb.onStartNewGame);
    this.continueBtn = button('続きから', 'is-large', cb.onContinueGame);
    this.bribeBtn = button('賄賂', 'is-gold', () => cb.onCaughtChoice('bribe'));
    this.resetBtn = button('セーブを削除', 'is-ghost is-danger', () => this.requestReset());
    this.titlePanel = new SettingsPanel(cb);
    this.pausePanel = new SettingsPanel(cb);
    const slot = (key: string, label: string): StealthSlot => {
      const value = h('b');
      const root = h('div', 'rr-stealth-slot', h('kbd', '', key), h('span', '', label), value);
      this.stealth.append(root);
      return { root, value };
    };
    this.stealthSlots = { shout: slot('Q', '威嚇'), tie: slot('T', '結束バンド'), silencer: slot('X', 'サプレッサー'), smoke: slot('G', 'スモーク') };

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
    this.root.append(this.vignetteEl, this.game, this.titleScreen, this.shop, this.caught, this.pause, this.over, this.toasts);
    for (const el of [this.game, this.titleScreen, this.shop, this.caught, this.pause, this.over]) el.hidden = true;
    for (const [el, label] of [[this.shop, '闇市場'], [this.caught, '警察に包囲された'], [this.pause, 'ポーズメニュー'], [this.over, 'ゲームオーバー']] as const) {
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-modal', 'true');
      el.setAttribute('aria-label', label);
      el.tabIndex = -1;
    }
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
      ['②', '故買屋で売る', '盗品は $ の印へ。汚れた金に換える'],
      ['③', '街で資金洗浄', '洗 の印でクリーン資金に。帰って装備と車を強化']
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

    // The money loop reads top to bottom: stolen goods → fence → launder → spendable
    const head = (n: string, label: string, value: HTMLElement): HTMLElement => h('div', 'rr-row', h('span', '', h('i', 'rr-no', n), label), value);
    const arrow = (icon: string, text: string): HTMLElement => h('div', 'rr-flow', h('b', '', icon), text);
    this.bag.append(head('1', '盗品バッグ', this.bagValue), this.bagItems, this.bagBar, h('div', 'rr-row is-sub', this.bagNote, this.bagWeight));
    this.dirtyCard.append(head('2', '汚れた金', this.dirty), this.dirtyNote);
    this.cleanCard.append(head('3', 'クリーン資金', this.clean), this.cleanNote);
    for (const id of TARGETS) {
      const chip = h('span', 'rr-target', BUILDING_LABEL[id]);
      this.targetRows.set(id, chip);
      this.targets.append(chip);
    }
    const topRight = h('div', 'rr-corner is-tr', h('div', 'rr-loop', this.bag, arrow('$', '故買屋で売る'), this.dirtyCard, arrow('洗', '街で資金洗浄'), this.cleanCard), this.targets);

    const bottomLeft = h('div', 'rr-corner is-bl', this.mapRing, this.muteButton('is-compact'));

    for (const [id, key] of [['pistol', '1'], ['smg', '2']] as const) {
      const el = h('span', 'rr-slot', h('kbd', '', key), id === 'pistol' ? 'ピストル' : 'SMG');
      this.slots.push({ id, el });
    }
    this.weapon.append(
      h('div', 'rr-slots', ...this.slots.map((s) => s.el)),
      h('div', 'rr-ammo', this.weaponName, h('div', '', this.ammoMag, this.ammoReserve)),
      this.reloadBar,
      this.weaponHint
    );
    this.speedo.append(h('div', 'rr-speed-row', this.speed, h('span', '', 'km/h'), h('div', 'rr-speed-tags', this.boost, this.turbo)), this.speedBar);
    const bottomRight = h('div', 'rr-corner is-br', this.speedo, h('div', 'rr-panel rr-vitals', this.weapon, this.hp.root, this.armor.root, this.stamina.root));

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
    const centre = h('div', 'rr-centre', this.exchange, this.prompt, this.vehiclePrompt, this.stealth);
    this.game.append(this.crosshair, h('div', 'rr-focus', this.subdue, this.clerk), centre, topLeft, topRight, bottomLeft, bottomRight);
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
        h('header', 'rr-sheet-head', h('div', '', this.shopTitle, this.shopLine), h('div', 'rr-wallet', h('span', '', 'クリーン資金'), this.shopCash)),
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
    surrender.append(h('small', '', '盗品と汚れた金を没収'));
    const fight = button('抵抗', 'is-danger', () => this.cb.onCaughtChoice('fight'));
    fight.append(h('small', '', '強行突破。手配は続く'));
    this.caught.append(
      h(
        'div',
        'rr-sheet',
        h('h2', '', '包囲された！'),
        h('div', 'rr-countdown', this.caughtTime, this.caughtBar),
        h('div', 'rr-risk', h('div', '', h('span', '', '失う盗品'), this.caughtLoot), h('div', '', h('span', '', '失う汚れた金'), this.caughtDirty)),
        h('div', 'rr-choices', surrender, this.bribeBtn, fight)
      )
    );
  }

  private buildPause(): void {
    this.pause.append(
      h(
        'div',
        'rr-sheet is-wide',
        h('header', 'rr-sheet-head', h('h2', '', 'ポーズ中'), button('ゲームに戻る', 'is-primary', this.cb.onResume)),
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
    for (const e of events) {
      if (e.type === 'fence_sold') this.payOut(e.earned);
      else if (e.type === 'laundered') this.payOut(e.cleanGained);
      if (e.type === 'toast') this.pushToast(e.message, e.tone);
      else if (e.type === 'player_damaged') this.vignette = Math.min(1, this.vignette + 0.3 + e.amount / 60);
      else if (e.type === 'gunshot' && e.fromPlayer) this.crossKick = Math.min(16, this.crossKick + (e.suppressed ? 5 : 7));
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
    const lowHp = s.phase === 'playing' && p.hp < 35 ? 0.28 + 0.14 * Math.sin(now / 190) : 0;
    setVar(this.vignetteEl, 'opacity', Math.max(this.vignette, lowHp).toFixed(2));

    if (s.phase === 'title') {
      if (!this.titleSettings.hidden) this.titlePanel.sync(s.settings, isMuted);
      show(this.continueBtn, s.hasSaveData);
      toggle(this.continueBtn, 'is-primary', s.hasSaveData);
      toggle(this.startBtn, 'is-primary', !s.hasSaveData);
      return;
    }
    if (s.phase === 'paused') this.pausePanel.sync(s.settings, isMuted);
    this.updateStatus(p);
    this.updatePlace(s);
    this.updateStealth(s);
    this.updateMoney(s);
    this.updateCentre(s, dt);
    this.updateVitals(s);
    if (s.phase === 'playing') this.minimap.draw(s);
    if (s.phase === 'shop') this.updateShop(s);
    if (s.phase === 'caught') this.updateCaught(s);
  }

  private enterPhase(phase: GamePhase, shopMode: GameSnapshot['shopMode']): void {
    this.phase = phase;
    show(this.titleSettings, false);
    if (phase === 'shop') this.selectTab(shopMode === 'garage' ? 'garage' : 'all');
    show(this.titleScreen, phase === 'title');
    show(this.game, phase !== 'title');
    show(this.shop, phase === 'shop');
    show(this.caught, phase === 'caught');
    show(this.pause, phase === 'paused');
    show(this.over, phase === 'gameover');
    toggle(this.game, 'is-dimmed', phase !== 'playing');
    toggle(this.toasts, 'is-low', phase !== 'playing' && phase !== 'title');
    if (this.resetArmed) this.disarmReset();
    // Focus the dialog itself, never a button: a held Space or E must not pick a choice.
    const dialog = { shop: this.shop, caught: this.caught, paused: this.pause, gameover: this.over, title: null, playing: null }[phase];
    dialog?.focus({ preventScroll: true });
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
    setText(this.mapBadge, map === 'home' ? 'おうち / SAFEHOUSE' : 'LOOTY BAY');
    toggle(this.mapBadge, 'is-home', map === 'home');
    setText(this.rank, s.stats.rankTitle);
    this.rank.title = s.stats.nextRankCash === null ? 'キャリア称号' : `キャリア称号　次は累計 ${money(s.stats.nextRankCash)}`;
    show(this.targets, map === 'city');
  }

  private updateStealth(s: GameSnapshot): void {
    const p = s.player;
    const live = s.phase === 'playing' && !p.inVehicleId;
    show(this.stealth, live && s.currentMap === 'city');
    show(this.subdue, live && Boolean(p.subduePrompt));
    if (p.subduePrompt) setKeyed(this.subdue, p.subduePrompt);
    const { shout, tie, silencer, smoke } = this.stealthSlots;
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
    const home = s.currentMap === 'home';
    const holding = p.lootBag.length > 0;
    const dirty = p.dirtyCash > 0;
    setText(this.bagValue, money(p.lootValue));
    setText(this.bagWeight, `${Math.round(p.lootWeight)} / ${p.maxLootWeight} kg`);
    setVar(this.bagBar, '--v', pct(p.lootWeight, p.maxLootWeight));
    const load = p.maxLootWeight > 0 ? p.lootWeight / p.maxLootWeight : 0;
    toggle(this.bag, 'is-heavy', load >= 0.7);
    toggle(this.bag, 'is-idle', !holding);
    toggle(this.bag, 'is-live', holding);
    setText(this.bagNote, load >= 0.98 ? '満杯！' : load >= 0.7 ? '重い！ 移動低下' : holding ? (home ? '街の $ で売却' : '$ の印へ') : 'まだ空っぽ');
    this.updateChips(p);

    setText(this.dirty, money(p.dirtyCash));
    toggle(this.dirtyCard, 'is-idle', !dirty);
    toggle(this.dirtyCard, 'is-live', dirty);
    setText(this.dirtyNote, dirty ? (home ? '街の 洗 で洗浄しよう' : 'まだ使えない。洗 の印へ') : '盗品を売ると入る');
    setText(this.clean, money(p.cleanCash));
    setText(this.cleanNote, home ? '装備と車の強化に使える' : '自由に使える');

    for (const [id, el] of this.targetRows) {
      toggle(el, 'is-done', s.stats.buildingsHit[id]);
      toggle(el, 'is-alarm', s.alarms[id]);
      toggle(el, 'is-here', p.activeBuildingId === id);
    }
  }

  /** Bag contents grouped by category, e.g. 宝飾品 ×3. */
  private updateChips(p: PlayerState): void {
    const key = p.lootBag.map((i) => i.nodeId).join('|');
    if (key === this.bagKey) return;
    this.bagKey = key;
    const groups = new Map<LootCategory, number>();
    for (const i of p.lootBag) groups.set(i.category, (groups.get(i.category) ?? 0) + 1);
    this.bagItems.replaceChildren(...[...groups].map(([c, n]) => h('span', `is-${c}`, n > 1 ? `${LOOT_LABEL[c]} ×${n}` : LOOT_LABEL[c])));
    show(this.bagItems, groups.size > 0);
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
    const showClerks = live && p.isMasked && clerks > 0 && !p.inVehicleId;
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
    show(this.vehiclePrompt, live && Boolean(s.vehiclePrompt));
    if (s.vehiclePrompt) setKeyed(this.vehiclePrompt, s.vehiclePrompt);
  }

  /** Shows the batch being counted out at a fence or laundry. Returns whether the badge is up. */
  private updateExchange(s: GameSnapshot, a: ActiveInteraction | null, dt: number): boolean {
    const p = s.player;
    this.paidFor = Math.max(0, this.paidFor - dt);
    const type = a && a.status !== 'blocked' ? s.nodes.find((n) => n.id === a.nodeId)?.type : undefined;
    const fence = type === 'fence' || type === 'fence_premium';
    const active = a !== null && (fence || type === 'launder_fast' || type === 'launder_risky');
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

    let total = p.dirtyCash;
    if (fence) {
      total = 0;
      for (const i of p.lootBag) total += Math.round(i.value * (type === 'fence_premium' && PREMIUM_GOODS.has(i.category) ? PREMIUM_RATE : 1));
    }
    const batch = Math.min(EXCHANGE_BATCH, total);
    const done = counting ? Math.max(0, Math.min(1, a.progress)) : 0;
    setText(this.exchangeTag, fence ? (counting ? '現金カウント中' : '盗品を換金') : counting ? '資金洗浄中' : '資金を洗浄');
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
    const car = p.inVehicleId ? s.vehicles.find((v) => v.id === p.inVehicleId) : undefined;
    show(this.speedo, Boolean(car));
    show(this.weapon, !car);
    if (car) {
      const kmh = Math.abs(car.speed) * 3.6;
      setText(this.speed, String(Math.round(kmh)));
      setVar(this.speedBar, '--v', pct(kmh, [80, 104, 134][car.tuning.engineTier]));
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
    setKeyed(this.weaponHint, w.reloading ? 'リロード中…' : p.equippedWeapon === 'smg' ? '[R] リロード　[V] 一人称ADS' : '[R] リロード');
  }

  private updateShop(s: GameSnapshot): void {
    const p = s.player;
    const garage = s.shopMode === 'garage';
    setText(this.shopTitle, garage ? 'ガレージ整備台' : 'レニーの闇市場');
    setText(this.shopLine, garage ? '工具は揃ってる。部品代はクリーン資金で' : 'lenny@blackmarket:~$ 支払いはクリーン資金のみ');
    setText(this.shopCash, money(p.cleanCash));
    const have = new Set<string>([...p.ownedTools, ...p.ownedWeapons, ...p.upgrades]);
    for (const { item, root, buy, stock, hint } of this.cards) {
      const charges = item.id === 'zip_ties' ? p.zipTieCount : item.id === 'smoke_grenade' ? p.smokeCount : null;
      const cap = item.maxCharges ?? 0;
      const owned = !item.repeatable && (have.has(item.id) || (item.id === 'bag_mk2' && p.maxLootWeight >= 85));
      const full = charges !== null ? charges >= cap : item.id === 'armor_vest' && p.armor >= p.maxArmor;
      const missing = owned ? undefined : item.requires?.find((r) => !have.has(r));
      // Parts are fitted at the bench, everything else ships through the laptop
      const elsewhere = !owned && (item.category === 'vehicle') !== garage;
      const affordable = p.cleanCash >= item.price;
      const locked = Boolean(missing) || elsewhere;
      toggle(root, 'is-owned', owned);
      toggle(root, 'is-locked', locked);
      toggle(root, 'is-poor', !owned && !full && !affordable);
      if (stock) setText(stock, charges !== null ? `所持 ${charges}/${cap}` : `${Math.round(p.armor)}/${p.maxArmor}`);
      const need = missing ? `${REQUIRE_LABEL[missing] ?? SHOP_CATALOG.find((c) => c.id === missing)?.name ?? missing}が必要` : elsewhere ? (garage ? 'ノートPCで購入できる' : 'ガレージ整備台で取付') : '';
      show(hint, need !== '');
      if (need) setText(hint, need);
      setText(buy, owned ? '所持済み' : missing ? 'ロック中' : elsewhere ? 'ここでは買えない' : full ? '満タン' : affordable ? '購入する' : `あと ${money(item.price - p.cleanCash)}`);
      const disabled = owned || full || locked || !affordable;
      if (buy.disabled !== disabled) buy.disabled = disabled;
    }
  }

  private updateCaught(s: GameSnapshot): void {
    const o = s.caughtOffer;
    if (!o) return;
    setText(this.caughtLoot, money(o.lootAtRiskValue));
    setText(this.caughtDirty, money(o.dirtyCashAtRisk));
    setText(this.caughtTime, `残り ${Math.max(0, o.timeRemainingSec).toFixed(1)} 秒`);
    setVar(this.caughtBar, '--v', pct(o.timeRemainingSec, o.totalTimeSec));
    setText(this.bribeCost, o.canAffordBribe ? `${money(o.bribeCost)} で見逃してもらう` : `${money(o.bribeCost)} 必要（資金不足）`);
    if (this.bribeBtn.disabled === o.canAffordBribe) this.bribeBtn.disabled = !o.canAffordBribe;
  }

  dispose(): void {
    window.clearTimeout(this.resetArmed);
    window.removeEventListener('keydown', this.onEscape);
    this.titlePanel.dispose();
    this.pausePanel.dispose();
    this.minimap.dispose();
    this.root.remove();
  }
}

export function createHudController(container: HTMLElement, callbacks: HudCallbacks): IHudController {
  return new HudController(container, callbacks);
}
