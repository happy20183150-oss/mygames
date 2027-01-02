import { createSoundEngine } from './audio/soundEngine';
import { createGameSimulation } from './simulation/gameSimulation';
import type {
  GameEvent,
  GamePhase,
  GraphicsQuality,
  HudCallbacks,
  IGameSimulation,
  IHudController,
  ISoundEngine,
  IWorldRenderer,
  InputState,
  KeyAction,
  KeybindMap,
  MapId
} from './types/contracts';
import { createHudController } from './ui/hudController';
import { createWorldRenderer } from './visuals/worldRenderer';

const BASE_MOUSE_SENSITIVITY = 0.0016;
const BASE_AIM_MOUSE_SENSITIVITY = 0.0010;
const ARROW_YAW_SPEED = 1.9;
const ARROW_PITCH_SPEED = 1.3;
const POINTER_LOCK_GRACE_MS = 900;

const PREVENT_DEFAULT_CODES = new Set([
  'Tab',
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight'
]);

const LOADING_TIPS: readonly string[] = [
  '設定の「キー配置」タブから、キーボードだけでなく左右クリック・武器ホイール・銃の出し入れまで自由に変更できます。',
  '警察の前で銃を出したままにすると即座に手配されます。[N] または武器ホイール（[B]長押し）で素手に切り替えて歩きましょう。',
  'カジノのメダル入りドル箱はそのまま換金不可。店内のメダル計数機でレシートを発行し、景品交換所で金景品に変えて街の質屋へ！',
  'ガラスを撃つ・車で突入すると即侵入できますが警報リスク大。裏口ピッキングなら無音で潜入可能です。',
  '深夜0時になると自宅に襲撃隊が来ます。現金は金庫へ預け、バリケードとタレットで備えましょう。',
  '重く感じる場合は設定の「グラフィック品質」を「高画質」または「標準」に切り替えてください。'
];

const MAP_LOAD_LABEL: Record<MapId, [string, string]> = {
  city: ['PALM BAY へ移動中…', '街並み・交通・照明データを展開しています'],
  home: ['おうちへ帰還中…', '隠れ家とガレージを読み込んでいます'],
  casino: ['GOLDEN PALM カジノへ入場中…', 'スロット・ジャグラー・テーブルを準備中']
};

const QUALITY_LABEL: Record<GraphicsQuality, string> = {
  ultra: 'ウルトラ (超高精細)',
  high: '高画質',
  standard: '標準'
};

const viewportEl = document.getElementById('viewport');
const hudRootEl = document.getElementById('hud-root');

if (!viewportEl || !hudRootEl) {
  throw new Error('Missing #viewport or #hud-root container in index.html');
}

const viewport: HTMLElement = viewportEl;
const hudRoot: HTMLElement = hudRootEl;

let sim: IGameSimulation;
let renderer: IWorldRenderer;
let sound: ISoundEngine;
let hud: IHudController;

const heldKeys = new Set<string>();
let pendingLookDeltaYaw = 0;
let pendingLookDeltaPitch = 0;
let pendingInteractPressed = false;
let pendingVehicleTogglePressed = false;
let pendingMaskTogglePressed = false;
let pendingShoutPressed = false;
let pendingSubduePressed = false;
let pendingSuppressorTogglePressed = false;
let pendingSmokePressed = false;
let pendingMedkitPressed = false;
let pendingMeleePunchPressed = false;
let pendingMeleeKickPressed = false;
let pendingJugglerInsertPressed = false;
let pendingFirePressed = false;
let pendingReloadPressed = false;
let pendingFirstPersonTogglePressed = false;
let pendingWeaponSlotPressed: 1 | 2 | 3 | 4 | null = null;
let suppressPointerLockPause = false;
let pointerLockGraceUntil = 0;
let prevPhase: GamePhase = 'title';
let rafId = 0;
let lastTime = performance.now();
let isLoading = false;
let tipIndex = 0;

function nextTip(): string {
  const tip = LOADING_TIPS[tipIndex % LOADING_TIPS.length];
  tipIndex = (tipIndex + 1) % LOADING_TIPS.length;
  return tip;
}

function nextFrames(count = 2): Promise<void> {
  return new Promise((resolve) => {
    let remaining = Math.max(1, count);
    const stepFrame = () => {
      remaining -= 1;
      if (remaining <= 0) resolve();
      else window.requestAnimationFrame(stepFrame);
    };
    window.requestAnimationFrame(stepFrame);
  });
}

function clearHeldInputs(): void {
  heldKeys.clear();
  hud?.setWeaponWheelOpen?.(false);
  pendingLookDeltaYaw = 0;
  pendingLookDeltaPitch = 0;
  pendingInteractPressed = false;
  pendingVehicleTogglePressed = false;
  pendingMaskTogglePressed = false;
  pendingShoutPressed = false;
  pendingSubduePressed = false;
  pendingSuppressorTogglePressed = false;
  pendingSmokePressed = false;
  pendingMedkitPressed = false;
  pendingMeleePunchPressed = false;
  pendingMeleeKickPressed = false;
  pendingJugglerInsertPressed = false;
  pendingFirePressed = false;
  pendingReloadPressed = false;
  pendingFirstPersonTogglePressed = false;
  pendingWeaponSlotPressed = null;
}

function requestLock(): void {
  if (document.pointerLockElement === viewport) return;
  try {
    const maybePromise = viewport.requestPointerLock?.() as unknown as Promise<void> | undefined;
    if (maybePromise && typeof maybePromise.catch === 'function') {
      maybePromise.catch(() => {
        // Pointer lock may be unavailable or denied in sandboxed/automated browsers.
      });
    }
  } catch {
    // Ignore unsupported pointer lock errors gracefully.
  }
}

function returnToPlayLock(): void {
  if (sim.getPhase() !== 'playing') return;
  pointerLockGraceUntil = performance.now() + POINTER_LOCK_GRACE_MS;
  requestLock();
}

function releaseLockWithoutPause(): void {
  if (!document.pointerLockElement) return;
  suppressPointerLockPause = true;
  try {
    document.exitPointerLock?.();
  } catch {
    suppressPointerLockPause = false;
  }
}

function isFallbackFree(code: string, kb: KeybindMap): boolean {
  for (const bound of Object.values(kb)) {
    if (bound === code) return false;
  }
  return true;
}

function matchesBind(code: string, action: KeyAction, kb: KeybindMap): boolean {
  if (code === kb[action]) return true;
  if (action === 'sprint' && kb.sprint === 'ShiftLeft' && code === 'ShiftRight' && isFallbackFree('ShiftRight', kb)) {
    return true;
  }
  if (action === 'crouch' && kb.crouch === 'KeyC' && code === 'ControlLeft' && isFallbackFree('ControlLeft', kb)) {
    return true;
  }
  if (action === 'firstPerson' && kb.firstPerson === 'KeyV' && code === 'KeyB' && isFallbackFree('KeyB', kb)) {
    return true;
  }
  if (action === 'inventory' && kb.inventory === 'Tab' && code === 'KeyI' && isFallbackFree('KeyI', kb)) {
    return true;
  }
  return false;
}

function isActionHeld(action: KeyAction, kb: KeybindMap): boolean {
  for (const code of heldKeys) {
    if (matchesBind(code, action, kb)) return true;
  }
  return false;
}

async function runWithLoading(
  title: string,
  detail: string,
  work: () => void,
  pendingEvents: GameEvent[] = [],
  reacquireLock = false
): Promise<void> {
  if (isLoading) return;
  isLoading = true;
  const tip = nextTip();
  clearHeldInputs();
  hud.setLoading?.({ visible: true, title, detail, progress: 32, tip });
  try {
    await nextFrames(2);
    work();
    const snap = sim.getSnapshot();
    prevPhase = snap.phase;
    renderer.prepareView?.(snap);
    hud.update(snap, pendingEvents, sound.isMuted());
    sound.update(snap, pendingEvents, 0);
    hud.setLoading?.({ visible: true, title, detail: '準備完了', progress: 100, tip });
    await nextFrames(1);
  } finally {
    hud.setLoading?.({ visible: false });
    lastTime = performance.now();
    isLoading = false;
  }
  if (reacquireLock && sim.getPhase() === 'playing') {
    returnToPlayLock();
  }
}

function makeEmptyInput(): InputState {
  return {
    forward: 0,
    right: 0,
    sprint: false,
    crouch: false,
    jump: false,
    handbrake: false,
    interactHeld: false,
    interactPressed: false,
    vehicleTogglePressed: false,
    maskTogglePressed: false,
    shoutPressed: false,
    subduePressed: false,
    suppressorTogglePressed: false,
    smokePressed: false,
    medkitPressed: false,
    meleePunchPressed: false,
    meleeKickPressed: false,
    jugglerInsertHeld: false,
    jugglerInsertPressed: false,
    fireHeld: false,
    firePressed: false,
    aimHeld: false,
    reloadPressed: false,
    firstPersonTogglePressed: false,
    weaponSlotPressed: null,
    lookDeltaYaw: 0,
    lookDeltaPitch: 0
  };
}

function consumePendingPresses(): void {
  pendingLookDeltaYaw = 0;
  pendingLookDeltaPitch = 0;
  pendingInteractPressed = false;
  pendingVehicleTogglePressed = false;
  pendingMaskTogglePressed = false;
  pendingShoutPressed = false;
  pendingSubduePressed = false;
  pendingSuppressorTogglePressed = false;
  pendingSmokePressed = false;
  pendingMedkitPressed = false;
  pendingMeleePunchPressed = false;
  pendingMeleeKickPressed = false;
  pendingJugglerInsertPressed = false;
  pendingFirePressed = false;
  pendingReloadPressed = false;
  pendingFirstPersonTogglePressed = false;
  pendingWeaponSlotPressed = null;
}

function buildInput(dt: number, phase: GamePhase): InputState {
  const kb = sim.getSettings().keybinds;

  if (phase === 'casino') {
    const input = makeEmptyInput();
    input.jugglerInsertHeld = isActionHeld('jugglerInsertMedal', kb);
    input.jugglerInsertPressed = pendingJugglerInsertPressed;
    consumePendingPresses();
    return input;
  }

  if (phase === 'looting') {
    const forward = (isActionHeld('moveForward', kb) ? 1 : 0) - (isActionHeld('moveBack', kb) ? 1 : 0);
    const right = (isActionHeld('moveRight', kb) ? 1 : 0) - (isActionHeld('moveLeft', kb) ? 1 : 0);
    const input = makeEmptyInput();
    input.forward = forward;
    input.right = right;
    input.medkitPressed = pendingMedkitPressed;
    consumePendingPresses();
    return input;
  }

  if (phase !== 'playing') {
    consumePendingPresses();
    return makeEmptyInput();
  }

  const arrowScale = Math.max(0.5, sim.getSettings().mouseSensitivity);
  let lookDeltaYaw = pendingLookDeltaYaw;
  let lookDeltaPitch = pendingLookDeltaPitch;
  if (heldKeys.has('ArrowLeft')) lookDeltaYaw += ARROW_YAW_SPEED * arrowScale * dt;
  if (heldKeys.has('ArrowRight')) lookDeltaYaw -= ARROW_YAW_SPEED * arrowScale * dt;
  if (heldKeys.has('ArrowUp')) lookDeltaPitch += ARROW_PITCH_SPEED * arrowScale * dt;
  if (heldKeys.has('ArrowDown')) lookDeltaPitch -= ARROW_PITCH_SPEED * arrowScale * dt;

  const wheelOpen = Boolean(hud?.isWeaponWheelOpen?.());
  const forward = (isActionHeld('moveForward', kb) ? 1 : 0) - (isActionHeld('moveBack', kb) ? 1 : 0);
  const right = (isActionHeld('moveRight', kb) ? 1 : 0) - (isActionHeld('moveLeft', kb) ? 1 : 0);
  const input: InputState = {
    forward,
    right,
    sprint: isActionHeld('sprint', kb),
    crouch: isActionHeld('crouch', kb),
    jump: isActionHeld('jump', kb),
    handbrake: isActionHeld('jump', kb),
    interactHeld: isActionHeld('interact', kb),
    interactPressed: pendingInteractPressed,
    vehicleTogglePressed: pendingVehicleTogglePressed,
    maskTogglePressed: pendingMaskTogglePressed,
    shoutPressed: pendingShoutPressed,
    subduePressed: pendingSubduePressed,
    suppressorTogglePressed: pendingSuppressorTogglePressed,
    smokePressed: pendingSmokePressed,
    medkitPressed: pendingMedkitPressed,
    meleePunchPressed: wheelOpen ? false : pendingMeleePunchPressed,
    meleeKickPressed: wheelOpen ? false : pendingMeleeKickPressed,
    jugglerInsertHeld: false,
    jugglerInsertPressed: false,
    fireHeld: wheelOpen ? false : isActionHeld('fire', kb),
    firePressed: wheelOpen ? false : pendingFirePressed,
    aimHeld: wheelOpen ? false : isActionHeld('aim', kb),
    reloadPressed: wheelOpen ? false : pendingReloadPressed,
    firstPersonTogglePressed: wheelOpen ? false : pendingFirstPersonTogglePressed,
    weaponSlotPressed: wheelOpen ? null : pendingWeaponSlotPressed,
    lookDeltaYaw: wheelOpen ? 0 : lookDeltaYaw,
    lookDeltaPitch: wheelOpen ? 0 : lookDeltaPitch
  };

  consumePendingPresses();
  return input;
}

const callbacks: HudCallbacks = {
  onStartNewGame: () => {
    sound.unlock();
    clearHeldInputs();
    if (sim.getSnapshot().currentMap !== 'home') {
      void runWithLoading('おうちへ移動中…', '新規ゲームの隠れ家を準備しています', () => {
        sim.startNewGame();
      }, [], true);
      return;
    }
    sim.startNewGame();
    returnToPlayLock();
  },
  onContinueGame: () => {
    sound.unlock();
    clearHeldInputs();
    if (!sim.hasSaveData()) return;
    void runWithLoading('セーブデータを読み込み中…', 'マップとシェーダーを復元しています', () => {
      sim.continueGame();
    }, [], true);
  },
  onResume: () => {
    sound.unlock();
    clearHeldInputs();
    sim.setPaused(false);
    returnToPlayLock();
  },
  onTogglePause: () => {
    sound.unlock();
    const before = sim.getPhase();
    sim.togglePause();
    const after = sim.getPhase();
    if (before === 'playing' && after === 'paused') {
      clearHeldInputs();
      releaseLockWithoutPause();
    } else if (before === 'paused' && after === 'playing') {
      clearHeldInputs();
      returnToPlayLock();
    }
  },
  onManualSave: () => {
    sound.unlock();
    sim.manualSave();
  },
  onReturnToTitle: () => {
    sound.unlock();
    clearHeldInputs();
    releaseLockWithoutPause();
    if (sim.getSnapshot().currentMap !== 'home') {
      void runWithLoading('タイトルへ戻っています…', 'シーンを切り替えています', () => {
        sim.returnToTitle();
      }, [], false);
      return;
    }
    sim.returnToTitle();
  },
  onCloseShop: () => {
    sound.unlock();
    clearHeldInputs();
    sim.closeShop();
    returnToPlayLock();
  },
  onBuyItem: (itemId) => {
    sound.unlock();
    sim.buyItem(itemId);
  },
  onOpenInventory: () => {
    sound.unlock();
    clearHeldInputs();
    releaseLockWithoutPause();
    sim.openInventory();
  },
  onCloseInventory: () => {
    sound.unlock();
    clearHeldInputs();
    sim.closeInventory();
    returnToPlayLock();
  },
  onEquipWeapon: (id) => {
    sound.unlock();
    sim.equipWeapon(id);
  },
  onToggleHolster: () => {
    sound.unlock();
    sim.toggleHolster();
  },
  onToggleSuppressor: () => {
    sound.unlock();
    sim.toggleSuppressor();
  },
  onUseMedkit: () => {
    sound.unlock();
    sim.useMedkit();
  },
  onDropLootItem: (itemId) => {
    sound.unlock();
    sim.dropLootItem(itemId);
  },
  onStashLootItem: (itemId) => {
    sound.unlock();
    sim.stashLootItem(itemId);
  },
  onTakeStashItem: (itemId) => {
    sound.unlock();
    sim.takeStashItem(itemId);
  },
  onDepositVault: (amount) => {
    sound.unlock();
    sim.depositVault(amount);
  },
  onWithdrawVault: (amount) => {
    sound.unlock();
    sim.withdrawVault(amount);
  },
  onTakeContainerSlot: (slotId) => {
    sound.unlock();
    sim.takeContainerSlot(slotId);
    returnToPlayLock();
  },
  onTakeAllRevealed: () => {
    sound.unlock();
    sim.takeAllRevealed();
    returnToPlayLock();
  },
  onCloseContainer: () => {
    sound.unlock();
    clearHeldInputs();
    sim.closeContainer();
    returnToPlayLock();
  },
  onRepairBarricade: () => {
    sound.unlock();
    sim.repairBarricade();
  },
  onSleepToHour: (hour) => {
    sound.unlock();
    sim.sleepToHour(hour);
  },
  onCloseCasino: () => {
    sound.unlock();
    clearHeldInputs();
    sim.closeCasino();
    returnToPlayLock();
  },
  onPlaySlots: (bet) => {
    sound.unlock();
    sim.playSlots(bet);
  },
  onJugglerCashIn: (amount) => {
    sound.unlock();
    sim.jugglerCashIn(amount);
  },
  onJugglerDispenseMedals: () => {
    sound.unlock();
    sim.jugglerDispenseMedals();
  },
  onJugglerEjectCard: () => {
    sound.unlock();
    sim.jugglerEjectCard();
  },
  onJugglerInsertMedalStep: () => {
    sound.unlock();
    sim.jugglerInsertMedalStep();
  },
  onJugglerBet: (medals) => {
    sound.unlock();
    sim.jugglerBet(medals);
  },
  onJugglerLever: () => {
    sound.unlock();
    sim.jugglerLever();
  },
  onJugglerStop: (reelIndex) => {
    sound.unlock();
    sim.jugglerStop(reelIndex);
  },
  onJugglerEjectCredits: () => {
    sound.unlock();
    sim.jugglerEjectCredits();
  },
  onJugglerTransferTrayToDolubako: (machineId) => {
    sound.unlock();
    sim.jugglerTransferTrayToDolubako(machineId);
  },
  onJugglerPickupDolubako: (machineId) => {
    sound.unlock();
    sim.jugglerPickupDolubako(machineId);
  },
  onJugglerPourDolubakoToTray: (dolubakoId) => {
    sound.unlock();
    sim.jugglerPourDolubakoToTray(dolubakoId);
  },
  onJugglerCollectTray: (machineId) => {
    sound.unlock();
    sim.jugglerCollectTray(machineId);
  },
  onPlayRoulette: (bet, betType) => {
    sound.unlock();
    sim.playRoulette(bet, betType);
  },
  onBjStart: (bet) => {
    sound.unlock();
    sim.bjStart(bet);
  },
  onBjHit: () => {
    sound.unlock();
    sim.bjHit();
  },
  onBjStand: () => {
    sound.unlock();
    sim.bjStand();
  },
  onBjDouble: () => {
    sound.unlock();
    sim.bjDouble();
  },
  onPokerStart: (ante) => {
    sound.unlock();
    sim.pokerStart(ante);
  },
  onPokerCheckCall: () => {
    sound.unlock();
    sim.pokerCheckCall();
  },
  onPokerRaise: (amount) => {
    sound.unlock();
    sim.pokerRaise(amount);
  },
  onPokerFold: () => {
    sound.unlock();
    sim.pokerFold();
  },
  onBaccaratPlay: (bet, side) => {
    sound.unlock();
    sim.baccaratPlay(bet, side);
  },
  onCloseExchange: () => {
    sound.unlock();
    clearHeldInputs();
    sim.closeExchange();
    returnToPlayLock();
  },
  onCountDolubakoToReceipt: (dolubakoId) => {
    sound.unlock();
    sim.countDolubakoToReceipt(dolubakoId);
  },
  onExchangeReceiptsForPrizes: () => {
    sound.unlock();
    sim.exchangeReceiptsForPrizes();
  },
  onExchangeMedalsForPrizes: (denom) => {
    sound.unlock();
    sim.exchangeMedalsForPrizes(denom);
  },
  onExchangePrizesForCash: () => {
    sound.unlock();
    sim.exchangePrizesForCash();
  },
  onSettleIcCard: () => {
    sound.unlock();
    sim.settleIcCard();
  },
  onConfrontPersuade: () => {
    sound.unlock();
    clearHeldInputs();
    sim.confrontPersuade();
    returnToPlayLock();
  },
  onConfrontBribe: (amount) => {
    sound.unlock();
    clearHeldInputs();
    sim.confrontBribe(amount);
    returnToPlayLock();
  },
  onConfrontFight: () => {
    sound.unlock();
    clearHeldInputs();
    sim.confrontFight();
    returnToPlayLock();
  },
  onCloseConfrontation: () => {
    sound.unlock();
    clearHeldInputs();
    sim.closeConfrontation();
    returnToPlayLock();
  },
  onStreetConfrontExtort: () => {
    sound.unlock();
    clearHeldInputs();
    sim.streetConfrontExtort();
    returnToPlayLock();
  },
  onGirlsBarSelectGirl: (girlId) => {
    sound.unlock();
    sim.girlsBarSelectGirl(girlId);
  },
  onGirlsBarChoose: (choiceId) => {
    sound.unlock();
    sim.girlsBarChoose(choiceId);
  },
  onGirlsBarOrderDrink: (drinkId) => {
    sound.unlock();
    sim.girlsBarOrderDrink(drinkId);
  },
  onGirlsBarInviteAfter: () => {
    sound.unlock();
    clearHeldInputs();
    sim.girlsBarInviteAfter();
    returnToPlayLock();
  },
  onCloseGirlsBar: () => {
    sound.unlock();
    clearHeldInputs();
    sim.closeGirlsBar();
    returnToPlayLock();
  },
  onCloseWantedBoard: () => {
    sound.unlock();
    clearHeldInputs();
    sim.closeWantedBoard();
    returnToPlayLock();
  },
  onCaughtChoice: (choice) => {
    sound.unlock();
    clearHeldInputs();
    sim.resolveCaught(choice);
    returnToPlayLock();
  },
  onUpdateSettings: (patch) => {
    sound.unlock();
    if (
      patch.graphicsQuality !== undefined &&
      patch.graphicsQuality !== sim.getSettings().graphicsQuality
    ) {
      const nextQuality = patch.graphicsQuality;
      void runWithLoading(
        'グラフィック品質を変更中…',
        `${QUALITY_LABEL[nextQuality]} のシェーダーを再構築しています`,
        () => {
          sim.updateSettings(patch);
          if (typeof patch.masterVolume === 'number') {
            sound.setVolume(patch.masterVolume);
          }
        },
        [],
        false
      );
      return;
    }
    sim.updateSettings(patch);
    if (typeof patch.masterVolume === 'number') {
      sound.setVolume(patch.masterVolume);
    }
  },
  onToggleMute: () => {
    sound.unlock();
    sound.toggleMute();
  },
  onResetSave: () => {
    sound.unlock();
    sim.resetSave();
  }
};

function canOpenWeaponWheel(): boolean {
  if (sim.getPhase() !== 'playing') return false;
  const snap = sim.getSnapshot();
  return !snap.player.inVehicleId && snap.currentMap !== 'casino';
}

function handlePlayingActionPress(code: string, kb: KeybindMap): void {
  if (matchesBind(code, 'holster', kb)) {
    callbacks.onToggleHolster();
    return;
  }
  if (matchesBind(code, 'fire', kb)) pendingFirePressed = true;
  if (matchesBind(code, 'meleePunch', kb)) pendingMeleePunchPressed = true;
  if (matchesBind(code, 'meleeKick', kb)) pendingMeleeKickPressed = true;
  if (matchesBind(code, 'interact', kb)) pendingInteractPressed = true;
  if (matchesBind(code, 'vehicle', kb)) pendingVehicleTogglePressed = true;
  if (matchesBind(code, 'mask', kb)) pendingMaskTogglePressed = true;
  if (matchesBind(code, 'shout', kb)) pendingShoutPressed = true;
  if (matchesBind(code, 'subdue', kb)) pendingSubduePressed = true;
  if (matchesBind(code, 'suppressor', kb)) pendingSuppressorTogglePressed = true;
  if (matchesBind(code, 'smoke', kb)) pendingSmokePressed = true;
  if (matchesBind(code, 'medkit', kb)) pendingMedkitPressed = true;
  if (matchesBind(code, 'reload', kb)) pendingReloadPressed = true;
  if (matchesBind(code, 'firstPerson', kb)) pendingFirstPersonTogglePressed = true;
  if (matchesBind(code, 'weapon1', kb)) pendingWeaponSlotPressed = 1;
  else if (matchesBind(code, 'weapon2', kb)) pendingWeaponSlotPressed = 2;
  else if (matchesBind(code, 'weapon3', kb)) pendingWeaponSlotPressed = 3;
  else if (matchesBind(code, 'weapon4', kb)) pendingWeaponSlotPressed = 4;
}

function handleCasinoActionPress(code: string, kb: KeybindMap): boolean {
  if (matchesBind(code, 'casinoLeave', kb)) {
    callbacks.onCloseCasino();
    return true;
  }
  if (sim.getSnapshot().casino.activeGame !== 'juggler') return false;

  if (matchesBind(code, 'jugglerInsertMedal', kb)) {
    pendingJugglerInsertPressed = true;
    return true;
  }
  if (matchesBind(code, 'jugglerLever', kb)) {
    callbacks.onJugglerLever();
    return true;
  }
  if (matchesBind(code, 'jugglerStop1', kb)) {
    callbacks.onJugglerStop(0);
    return true;
  }
  if (matchesBind(code, 'jugglerStop2', kb)) {
    callbacks.onJugglerStop(1);
    return true;
  }
  if (matchesBind(code, 'jugglerStop3', kb)) {
    callbacks.onJugglerStop(2);
    return true;
  }
  if (matchesBind(code, 'jugglerMaxBet', kb)) {
    callbacks.onJugglerBet(3);
    return true;
  }
  if (matchesBind(code, 'jugglerSingleBet', kb)) {
    callbacks.onJugglerBet(1);
    return true;
  }
  if (matchesBind(code, 'jugglerEject', kb)) {
    callbacks.onJugglerEjectCredits();
    return true;
  }
  if (matchesBind(code, 'jugglerCashIn1k', kb)) {
    callbacks.onJugglerCashIn(1000);
    return true;
  }
  if (matchesBind(code, 'jugglerCashIn10k', kb)) {
    callbacks.onJugglerCashIn(10000);
    return true;
  }
  if (matchesBind(code, 'jugglerDispense', kb)) {
    callbacks.onJugglerDispenseMedals();
    return true;
  }
  if (matchesBind(code, 'jugglerCardEject', kb)) {
    callbacks.onJugglerEjectCard();
    return true;
  }
  return false;
}

function onKeyDown(e: KeyboardEvent): void {
  sound.unlock();
  if (isLoading || hud.isCapturingKeybind?.()) return;

  const kb = sim.getSettings().keybinds;
  const phase = sim.getPhase();

  // Let HUD handle Escape and 1-5 choices on Wave 1/2 overlay screens cleanly.
  if (
    phase === 'confront' ||
    phase === 'exchange' ||
    phase === 'settlement' ||
    phase === 'girls_bar' ||
    phase === 'wanted_board'
  ) {
    if (!e.repeat && matchesBind(e.code, 'mute', kb)) {
      sound.toggleMute();
    }
    return;
  }

  if (
    PREVENT_DEFAULT_CODES.has(e.code) ||
    matchesBind(e.code, 'inventory', kb) ||
    matchesBind(e.code, 'jump', kb) ||
    (phase === 'casino' &&
      (matchesBind(e.code, 'jugglerLever', kb) || matchesBind(e.code, 'jugglerInsertMedal', kb)))
  ) {
    e.preventDefault();
  }

  if (!e.repeat && matchesBind(e.code, 'mute', kb)) {
    sound.toggleMute();
    return;
  }

  if (!e.repeat && matchesBind(e.code, 'inventory', kb)) {
    if (phase === 'playing') {
      e.preventDefault();
      clearHeldInputs();
      releaseLockWithoutPause();
      sim.openInventory();
      return;
    }
    if (phase === 'inventory') {
      e.preventDefault();
      clearHeldInputs();
      sim.closeInventory();
      returnToPlayLock();
      return;
    }
  }

  if (!e.repeat && (e.code === 'Escape' || (e.code === 'KeyP' && isFallbackFree('KeyP', kb)))) {
    if (e.code === 'Escape' && hud.isWeaponWheelOpen?.()) {
      e.preventDefault();
      hud.setWeaponWheelOpen?.(false);
      return;
    }
    // Standing up from casino uses the dedicated casinoLeave key, never Escape.
    if (phase === 'casino') {
      return;
    }
    if (phase === 'shop') {
      e.preventDefault();
      clearHeldInputs();
      sim.closeShop();
      returnToPlayLock();
      return;
    }
    if (phase === 'inventory') {
      e.preventDefault();
      clearHeldInputs();
      sim.closeInventory();
      returnToPlayLock();
      return;
    }
    if (phase === 'looting') {
      e.preventDefault();
      clearHeldInputs();
      sim.closeContainer();
      returnToPlayLock();
      return;
    }
    if (phase === 'playing' || phase === 'paused') {
      e.preventDefault();
      callbacks.onTogglePause();
      return;
    }
  }

  if (phase === 'casino') {
    if (!e.repeat) {
      if (handleCasinoActionPress(e.code, kb)) {
        e.preventDefault();
      }
    }
    if (matchesBind(e.code, 'jugglerInsertMedal', kb)) {
      heldKeys.add(e.code);
    }
    return;
  }

  if (phase === 'looting') {
    if (!e.repeat && (matchesBind(e.code, 'interact', kb) || e.code === 'Space')) {
      sim.takeAllRevealed();
      if (sim.getPhase() === 'playing') {
        clearHeldInputs();
        returnToPlayLock();
      }
      return;
    }
    if (!e.repeat && matchesBind(e.code, 'medkit', kb)) {
      pendingMedkitPressed = true;
      return;
    }
    if (
      matchesBind(e.code, 'moveForward', kb) ||
      matchesBind(e.code, 'moveBack', kb) ||
      matchesBind(e.code, 'moveLeft', kb) ||
      matchesBind(e.code, 'moveRight', kb)
    ) {
      heldKeys.add(e.code);
    }
    return;
  }

  if (phase !== 'playing') return;

  if (!e.repeat && matchesBind(e.code, 'weaponWheel', kb) && canOpenWeaponWheel()) {
    e.preventDefault();
    hud.setWeaponWheelOpen?.(true);
    heldKeys.add(e.code);
    return;
  }

  if (hud.isWeaponWheelOpen?.()) {
    e.preventDefault();
    return;
  }

  if (!e.repeat) {
    handlePlayingActionPress(e.code, kb);
  }

  heldKeys.add(e.code);
}

function onKeyUp(e: KeyboardEvent): void {
  heldKeys.delete(e.code);
  const kb = sim.getSettings().keybinds;
  if (hud.isWeaponWheelOpen?.() && matchesBind(e.code, 'weaponWheel', kb)) {
    hud.confirmWeaponWheel?.();
  }
}

function onMouseMove(e: MouseEvent): void {
  if (isLoading || sim.getPhase() !== 'playing') return;
  if (document.pointerLockElement !== viewport) return;
  if (hud.isWeaponWheelOpen?.()) {
    hud.moveWeaponWheel?.(e.movementX, e.movementY);
    return;
  }
  const settings = sim.getSettings();
  const aiming = isActionHeld('aim', settings.keybinds);
  const sens = (aiming ? BASE_AIM_MOUSE_SENSITIVITY : BASE_MOUSE_SENSITIVITY) * settings.mouseSensitivity;
  pendingLookDeltaYaw -= e.movementX * sens;
  pendingLookDeltaPitch -= e.movementY * sens;
}

function onMouseDown(e: MouseEvent): void {
  sound.unlock();
  if (isLoading || hud.isCapturingKeybind?.()) return;

  const kb = sim.getSettings().keybinds;
  const phase = sim.getPhase();
  const code = `Mouse${e.button}`;

  if (phase === 'casino') {
    if (e.button === 1 || e.button === 3 || e.button === 4) {
      e.preventDefault();
    }
    if (e.button === 0 && renderer.pickCasinoObject) {
      const rect = viewport.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        const hit = renderer.pickCasinoObject(ndcX, ndcY);
        if (hit?.kind === 'dolubako') {
          hud.openDolubakoPrompt?.(hit.machineId);
          return;
        }
        if (hit?.kind === 'juggler_eject') {
          callbacks.onJugglerEjectCredits();
          return;
        }
      }
    }
    handleCasinoActionPress(code, kb);
    if (matchesBind(code, 'jugglerInsertMedal', kb)) {
      heldKeys.add(code);
    }
    return;
  }

  if (phase !== 'playing') return;

  if (e.button === 1 || e.button === 3 || e.button === 4) {
    e.preventDefault();
  }

  if (document.pointerLockElement !== viewport) {
    requestLock();
    return;
  }

  if (hud.isWeaponWheelOpen?.()) {
    if (e.button === 0) {
      e.preventDefault();
      hud.confirmWeaponWheel?.();
    }
    return;
  }

  if (matchesBind(code, 'weaponWheel', kb) && canOpenWeaponWheel()) {
    e.preventDefault();
    hud.setWeaponWheelOpen?.(true);
    heldKeys.add(code);
    return;
  }

  if (e.button === 0 && sim.getSnapshot().currentMap === 'casino' && renderer.pickCasinoObject) {
    const hit = renderer.pickCasinoObject(0, 0);
    if (hit?.kind === 'dolubako') {
      const machine = sim.getSnapshot().casino.jugglerMachines.find((m) => m.id === hit.machineId);
      if (machine && machine.dolubakoMedals > 0) {
        callbacks.onJugglerPickupDolubako(hit.machineId);
        return;
      }
    }
  }

  heldKeys.add(code);
  handlePlayingActionPress(code, kb);
}

function onMouseUp(e: MouseEvent): void {
  const code = `Mouse${e.button}`;
  heldKeys.delete(code);
  const kb = sim.getSettings().keybinds;
  if (hud.isWeaponWheelOpen?.() && matchesBind(code, 'weaponWheel', kb)) {
    hud.confirmWeaponWheel?.();
  }
}

function onContextMenu(e: MouseEvent): void {
  e.preventDefault();
}

function onPointerLockChange(): void {
  const locked = document.pointerLockElement === viewport;
  if (!locked) {
    clearHeldInputs();
    const inGrace = performance.now() < pointerLockGraceUntil;
    if (!suppressPointerLockPause && !inGrace && !isLoading && sim.getPhase() === 'playing') {
      sim.setPaused(true);
    }
    suppressPointerLockPause = false;
  }
}

function onWindowBlur(): void {
  clearHeldInputs();
}

function onResize(): void {
  renderer?.resize(window.innerWidth, window.innerHeight);
}

function tick(now: number): void {
  if (isLoading) {
    rafId = window.requestAnimationFrame(tick);
    return;
  }

  const rawDt = (now - lastTime) / 1000;
  lastTime = now;
  const dt = Number.isFinite(rawDt) ? Math.min(Math.max(rawDt, 0), 0.05) : 0;

  const phase = sim.getPhase();
  const input = buildInput(dt, phase);
  const events = sim.step(dt, input);
  const snapshot = sim.getSnapshot();

  // Always free the cursor immediately when leaving active play for any modal/overlay.
  if (prevPhase === 'playing' && snapshot.phase !== 'playing') {
    clearHeldInputs();
    releaseLockWithoutPause();
  }
  prevPhase = snapshot.phase;

  const mapChanged = events.find(
    (e): e is Extract<GameEvent, { type: 'map_changed' }> => e.type === 'map_changed'
  );
  if (mapChanged) {
    const [title, detail] = MAP_LOAD_LABEL[mapChanged.map];
    void runWithLoading(title, detail, () => undefined, events, snapshot.phase === 'playing');
    rafId = window.requestAnimationFrame(tick);
    return;
  }

  renderer.update(snapshot, events, dt);
  hud.update(snapshot, events, sound.isMuted());
  sound.update(snapshot, events, dt);

  rafId = window.requestAnimationFrame(tick);
}

function dispose(): void {
  window.cancelAnimationFrame(rafId);
  viewport.removeEventListener('mousedown', onMouseDown);
  viewport.removeEventListener('contextmenu', onContextMenu);
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('keyup', onKeyUp);
  window.removeEventListener('mousemove', onMouseMove);
  window.removeEventListener('mouseup', onMouseUp);
  window.removeEventListener('blur', onWindowBlur);
  window.removeEventListener('resize', onResize);
  document.removeEventListener('pointerlockchange', onPointerLockChange);
  hud?.dispose();
  renderer?.dispose();
  sound?.dispose();
}

async function boot(): Promise<void> {
  const bootLoader = document.getElementById('boot-loader');
  const bootBar = document.getElementById('boot-loader-bar');
  const bootText = document.getElementById('boot-loader-text');
  const setBoot = (progress: number, text: string): void => {
    if (bootBar) bootBar.style.width = `${progress}%`;
    if (bootText) bootText.textContent = text;
  };

  setBoot(18, 'ゲームエンジンを初期化しています…');
  await nextFrames(1);

  sim = createGameSimulation();
  sound = createSoundEngine();
  sound.setVolume(sim.getSettings().masterVolume);
  hud = createHudController(hudRoot, callbacks);
  renderer = createWorldRenderer(viewport);

  setBoot(68, 'シェーダーとマップをコンパイル中…');
  await nextFrames(1);

  const initialSnapshot = sim.getSnapshot();
  prevPhase = initialSnapshot.phase;
  renderer.prepareView?.(initialSnapshot);
  hud.update(initialSnapshot, [], sound.isMuted());
  sound.update(initialSnapshot, [], 0);

  setBoot(100, '準備完了');
  await nextFrames(1);

  viewport.addEventListener('mousedown', onMouseDown);
  viewport.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('blur', onWindowBlur);
  window.addEventListener('resize', onResize);
  document.addEventListener('pointerlockchange', onPointerLockChange);
  window.addEventListener('beforeunload', dispose);

  if (bootLoader) {
    bootLoader.classList.add('is-done');
    window.setTimeout(() => bootLoader.remove(), 460);
  }

  lastTime = performance.now();
  rafId = window.requestAnimationFrame(tick);
}

void boot();
