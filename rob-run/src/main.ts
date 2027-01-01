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

const PREVENT_DEFAULT_CODES = new Set([
  'Tab',
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight'
]);

const LOADING_TIPS: readonly string[] = [
  '右上のターゲット名（ハーバー社など）をクリックすると、レーダーに方向と距離をピン留めできます。',
  'ジャグラー通常時は左リールに BAR を狙ってチェリーをフォロー。ペカッたら 1枚掛けで 7揃い目押し！',
  '設定の「キー配置」タブから、移動・アクション・ジャグラー停止ボタンまで自由に変更できます。',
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
let mouseLeftHeld = false;
let mouseRightHeld = false;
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
let pendingFirePressed = false;
let pendingReloadPressed = false;
let pendingFirstPersonTogglePressed = false;
let pendingWeaponSlotPressed: 1 | 2 | 3 | 4 | null = null;
let suppressPointerLockPause = false;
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
  mouseLeftHeld = false;
  mouseRightHeld = false;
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
    requestLock();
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
  pendingFirePressed = false;
  pendingReloadPressed = false;
  pendingFirstPersonTogglePressed = false;
  pendingWeaponSlotPressed = null;
}

function buildInput(dt: number, phase: GamePhase): InputState {
  const kb = sim.getSettings().keybinds;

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
    fireHeld: mouseLeftHeld,
    firePressed: pendingFirePressed,
    aimHeld: mouseRightHeld,
    reloadPressed: pendingReloadPressed,
    firstPersonTogglePressed: pendingFirstPersonTogglePressed,
    weaponSlotPressed: pendingWeaponSlotPressed,
    lookDeltaYaw,
    lookDeltaPitch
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
    requestLock();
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
    requestLock();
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
      requestLock();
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
    if (sim.getPhase() === 'playing') requestLock();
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
    if (sim.getPhase() === 'playing') requestLock();
  },
  onEquipWeapon: (id) => {
    sound.unlock();
    sim.equipWeapon(id);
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
    if (sim.getPhase() === 'playing') requestLock();
  },
  onTakeAllRevealed: () => {
    sound.unlock();
    sim.takeAllRevealed();
    if (sim.getPhase() === 'playing') requestLock();
  },
  onCloseContainer: () => {
    sound.unlock();
    clearHeldInputs();
    sim.closeContainer();
    if (sim.getPhase() === 'playing') requestLock();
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
    if (sim.getPhase() === 'playing') requestLock();
  },
  onSelectCasinoGame: (game) => {
    sound.unlock();
    sim.selectCasinoGame(game);
  },
  onPlaySlots: (bet) => {
    sound.unlock();
    sim.playSlots(bet);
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
  onJugglerSetCoinValue: (value) => {
    sound.unlock();
    sim.jugglerSetCoinValue(value);
  },
  onJugglerSetMode: (mode) => {
    sound.unlock();
    sim.jugglerSetMode(mode);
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
  onCaughtChoice: (choice) => {
    sound.unlock();
    clearHeldInputs();
    sim.resolveCaught(choice);
    if (sim.getPhase() === 'playing') requestLock();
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

function onKeyDown(e: KeyboardEvent): void {
  sound.unlock();
  if (isLoading || hud.isCapturingKeybind?.()) return;

  const kb = sim.getSettings().keybinds;
  const phase = sim.getPhase();

  if (
    PREVENT_DEFAULT_CODES.has(e.code) ||
    matchesBind(e.code, 'inventory', kb) ||
    matchesBind(e.code, 'jump', kb) ||
    (phase === 'casino' && matchesBind(e.code, 'jugglerLever', kb))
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
      if (sim.getPhase() === 'playing') requestLock();
      return;
    }
  }

  if (!e.repeat && (e.code === 'Escape' || (e.code === 'KeyP' && isFallbackFree('KeyP', kb)))) {
    if (phase === 'shop') {
      e.preventDefault();
      clearHeldInputs();
      sim.closeShop();
      if (sim.getPhase() === 'playing') requestLock();
      return;
    }
    if (phase === 'inventory') {
      e.preventDefault();
      clearHeldInputs();
      sim.closeInventory();
      if (sim.getPhase() === 'playing') requestLock();
      return;
    }
    if (phase === 'looting') {
      e.preventDefault();
      clearHeldInputs();
      sim.closeContainer();
      if (sim.getPhase() === 'playing') requestLock();
      return;
    }
    if (phase === 'casino') {
      e.preventDefault();
      clearHeldInputs();
      sim.closeCasino();
      if (sim.getPhase() === 'playing') requestLock();
      return;
    }
    if (phase === 'playing' || phase === 'paused') {
      e.preventDefault();
      callbacks.onTogglePause();
      return;
    }
  }

  if (phase === 'casino' && sim.getSnapshot().casino.activeGame === 'juggler') {
    if (!e.repeat) {
      if (matchesBind(e.code, 'jugglerLever', kb)) {
        e.preventDefault();
        callbacks.onJugglerLever();
        return;
      }
      if (matchesBind(e.code, 'jugglerStop1', kb)) {
        e.preventDefault();
        callbacks.onJugglerStop(0);
        return;
      }
      if (matchesBind(e.code, 'jugglerStop2', kb)) {
        e.preventDefault();
        callbacks.onJugglerStop(1);
        return;
      }
      if (matchesBind(e.code, 'jugglerStop3', kb)) {
        e.preventDefault();
        callbacks.onJugglerStop(2);
        return;
      }
      if (e.code === 'Digit1') {
        callbacks.onJugglerBet(1);
        return;
      }
      if (e.code === 'Digit3') {
        callbacks.onJugglerBet(3);
        return;
      }
    }
    return;
  }

  if (phase === 'looting') {
    if (!e.repeat && (matchesBind(e.code, 'interact', kb) || e.code === 'Space')) {
      sim.takeAllRevealed();
      if (sim.getPhase() === 'playing') {
        clearHeldInputs();
        requestLock();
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

  if (!e.repeat) {
    if (matchesBind(e.code, 'interact', kb)) pendingInteractPressed = true;
    else if (matchesBind(e.code, 'vehicle', kb)) pendingVehicleTogglePressed = true;
    else if (matchesBind(e.code, 'mask', kb)) pendingMaskTogglePressed = true;
    else if (matchesBind(e.code, 'shout', kb)) pendingShoutPressed = true;
    else if (matchesBind(e.code, 'subdue', kb)) pendingSubduePressed = true;
    else if (matchesBind(e.code, 'suppressor', kb)) pendingSuppressorTogglePressed = true;
    else if (matchesBind(e.code, 'smoke', kb)) pendingSmokePressed = true;
    else if (matchesBind(e.code, 'medkit', kb)) pendingMedkitPressed = true;
    else if (matchesBind(e.code, 'reload', kb)) pendingReloadPressed = true;
    else if (matchesBind(e.code, 'firstPerson', kb)) pendingFirstPersonTogglePressed = true;
    else if (matchesBind(e.code, 'weapon1', kb)) pendingWeaponSlotPressed = 1;
    else if (matchesBind(e.code, 'weapon2', kb)) pendingWeaponSlotPressed = 2;
    else if (matchesBind(e.code, 'weapon3', kb)) pendingWeaponSlotPressed = 3;
    else if (matchesBind(e.code, 'weapon4', kb)) pendingWeaponSlotPressed = 4;
  }

  heldKeys.add(e.code);
}

function onKeyUp(e: KeyboardEvent): void {
  heldKeys.delete(e.code);
}

function onMouseMove(e: MouseEvent): void {
  if (isLoading || sim.getPhase() !== 'playing') return;
  if (document.pointerLockElement !== viewport) return;
  const userSens = sim.getSettings().mouseSensitivity;
  const sens = (mouseRightHeld ? BASE_AIM_MOUSE_SENSITIVITY : BASE_MOUSE_SENSITIVITY) * userSens;
  pendingLookDeltaYaw -= e.movementX * sens;
  pendingLookDeltaPitch -= e.movementY * sens;
}

function onMouseDown(e: MouseEvent): void {
  sound.unlock();
  if (isLoading || sim.getPhase() !== 'playing') return;

  if (document.pointerLockElement !== viewport) {
    requestLock();
    return;
  }

  if (e.button === 0) {
    mouseLeftHeld = true;
    pendingFirePressed = true;
  } else if (e.button === 2) {
    mouseRightHeld = true;
  }
}

function onMouseUp(e: MouseEvent): void {
  if (e.button === 0) mouseLeftHeld = false;
  else if (e.button === 2) mouseRightHeld = false;
}

function onContextMenu(e: MouseEvent): void {
  e.preventDefault();
}

function onPointerLockChange(): void {
  const locked = document.pointerLockElement === viewport;
  if (!locked) {
    clearHeldInputs();
    if (!suppressPointerLockPause && !isLoading && sim.getPhase() === 'playing') {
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
