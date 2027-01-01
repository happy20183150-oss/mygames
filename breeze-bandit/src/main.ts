import { createSoundEngine } from './audio/soundEngine';
import { createGameSimulation } from './simulation/gameSimulation';
import type { GameEvent, GamePhase, GameSettings, GameSnapshot, HudCallbacks, InputState, MapId } from './types/contracts';
import { createHudController } from './ui/hudController';
import {
  createLoadingScreen,
  loadingForContinue,
  loadingForMap,
  loadingForQuality,
  nextPaint,
  type LoadingPreset
} from './ui/loadingScreen';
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

const viewport = document.getElementById('viewport');
const hudRoot = document.getElementById('hud-root');

if (!viewport || !hudRoot) {
  throw new Error('Missing #viewport or #hud-root container in index.html');
}

const loading = createLoadingScreen();
let sim!: ReturnType<typeof createGameSimulation>;
let renderer!: ReturnType<typeof createWorldRenderer>;
let sound!: ReturnType<typeof createSoundEngine>;
let hud!: ReturnType<typeof createHudController>;
let initialized = false;
let listenersAttached = false;
let disposed = false;
let transitioning = false;
let transitionToken = 0;
let renderedMap: MapId = 'home';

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

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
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
    const maybePromise = viewport!.requestPointerLock?.() as unknown as Promise<void> | undefined;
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

function buildInput(dt: number, phase: GamePhase): InputState {
  if (phase === 'looting') {
    const forward = (heldKeys.has('KeyW') ? 1 : 0) - (heldKeys.has('KeyS') ? 1 : 0);
    const right = (heldKeys.has('KeyD') ? 1 : 0) - (heldKeys.has('KeyA') ? 1 : 0);
    const input = makeEmptyInput();
    input.forward = forward;
    input.right = right;
    input.medkitPressed = pendingMedkitPressed;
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
    return input;
  }

  if (phase !== 'playing') {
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
    return makeEmptyInput();
  }

  const arrowScale = Math.max(0.5, sim.getSettings().mouseSensitivity);
  let lookDeltaYaw = pendingLookDeltaYaw;
  let lookDeltaPitch = pendingLookDeltaPitch;
  if (heldKeys.has('ArrowLeft')) lookDeltaYaw += ARROW_YAW_SPEED * arrowScale * dt;
  if (heldKeys.has('ArrowRight')) lookDeltaYaw -= ARROW_YAW_SPEED * arrowScale * dt;
  if (heldKeys.has('ArrowUp')) lookDeltaPitch += ARROW_PITCH_SPEED * arrowScale * dt;
  if (heldKeys.has('ArrowDown')) lookDeltaPitch -= ARROW_PITCH_SPEED * arrowScale * dt;

  const forward = (heldKeys.has('KeyW') ? 1 : 0) - (heldKeys.has('KeyS') ? 1 : 0);
  const right = (heldKeys.has('KeyD') ? 1 : 0) - (heldKeys.has('KeyA') ? 1 : 0);
  const input: InputState = {
    forward,
    right,
    sprint: heldKeys.has('ShiftLeft') || heldKeys.has('ShiftRight'),
    crouch: heldKeys.has('KeyC') || heldKeys.has('ControlLeft'),
    jump: heldKeys.has('Space'),
    handbrake: heldKeys.has('Space'),
    interactHeld: heldKeys.has('KeyE'),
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

  return input;
}

async function runMapTransition(
  snapshot: GameSnapshot,
  events: GameEvent[],
  customPreset?: LoadingPreset
): Promise<void> {
  const token = ++transitionToken;
  transitioning = true;
  clearHeldInputs();

  if (snapshot.phase !== 'playing') {
    releaseLockWithoutPause();
  }

  const preset = customPreset ?? loadingForMap(snapshot.currentMap);
  loading.show({ ...preset, progress: 22 });
  await nextPaint(2);
  if (disposed || token !== transitionToken) return;

  try {
    loading.setProgress(
      60,
      snapshot.currentMap === 'city'
        ? '建物・住民・パトロール車両を配置しています…'
        : 'シーンとライティングを準備しています…'
    );
    await nextPaint(1);
    if (disposed || token !== transitionToken) return;

    renderer.update(snapshot, events, 0);
    loading.setProgress(88, 'シェーダーと影を最適化しています…');
    await nextPaint(1);
    if (disposed || token !== transitionToken) return;

    renderer.update(snapshot, [], 0);
    hud.update(snapshot, events, sound.isMuted());
    sound.update(snapshot, events, 0);
    renderedMap = snapshot.currentMap;
    prevPhase = snapshot.phase;
    loading.setProgress(100, '準備完了！');
    await delay(140);
  } finally {
    if (!disposed && token === transitionToken) {
      loading.hide();
      lastTime = performance.now();
      transitioning = false;
    }
  }
}

async function runContinueTransition(): Promise<void> {
  const token = ++transitionToken;
  transitioning = true;
  loading.show({ ...loadingForContinue(), progress: 20 });
  await nextPaint(2);
  if (disposed || token !== transitionToken) return;

  try {
    sim.continueGame();
    const snapshot = sim.getSnapshot();
    if (snapshot.phase !== 'playing') {
      releaseLockWithoutPause();
    }

    loading.setProgress(
      60,
      snapshot.currentMap === 'city'
        ? '建物・住民・パトロール車両を配置しています…'
        : loadingForMap(snapshot.currentMap, true).message
    );
    await nextPaint(1);
    if (disposed || token !== transitionToken) return;

    renderer.update(snapshot, [], 0);
    loading.setProgress(88, 'シェーダーと影を最適化しています…');
    await nextPaint(1);
    if (disposed || token !== transitionToken) return;

    renderer.update(snapshot, [], 0);
    hud.update(snapshot, [], sound.isMuted());
    sound.update(snapshot, [], 0);
    renderedMap = snapshot.currentMap;
    prevPhase = snapshot.phase;
    loading.setProgress(100, '準備完了！');
    await delay(140);
  } finally {
    if (!disposed && token === transitionToken) {
      loading.hide();
      lastTime = performance.now();
      transitioning = false;
    }
  }
}

async function runQualityTransition(patch: Partial<GameSettings>): Promise<void> {
  const token = ++transitionToken;
  transitioning = true;
  clearHeldInputs();
  loading.show({ ...loadingForQuality(patch.graphicsQuality!), progress: 30 });
  await nextPaint(2);
  if (disposed || token !== transitionToken) return;

  try {
    sim.updateSettings(patch);
    if (typeof patch.masterVolume === 'number') {
      sound.setVolume(patch.masterVolume);
    }
    loading.setProgress(75);
    await nextPaint(1);
    if (disposed || token !== transitionToken) return;

    const snapshot = sim.getSnapshot();
    renderer.update(snapshot, [], 0);
    hud.update(snapshot, [], sound.isMuted());
    loading.setProgress(100, '適用完了！');
    await delay(140);
  } finally {
    if (!disposed && token === transitionToken) {
      loading.hide();
      lastTime = performance.now();
      transitioning = false;
    }
  }
}

const callbacks: HudCallbacks = {
  onStartNewGame: () => {
    if (!initialized || transitioning) return;
    sound.unlock();
    clearHeldInputs();
    sim.startNewGame();
    requestLock();
    const snapshot = sim.getSnapshot();
    if (snapshot.currentMap !== renderedMap) {
      void runMapTransition(snapshot, []);
    }
  },
  onContinueGame: () => {
    if (!initialized || transitioning) return;
    sound.unlock();
    clearHeldInputs();
    requestLock();
    if (sim.hasSaveData()) {
      void runContinueTransition();
    } else {
      sim.continueGame();
      const snapshot = sim.getSnapshot();
      if (snapshot.currentMap !== renderedMap) {
        void runMapTransition(snapshot, []);
      }
    }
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
    if (!initialized || transitioning) return;
    sound.unlock();
    if (patch.graphicsQuality && patch.graphicsQuality !== sim.getSettings().graphicsQuality) {
      void runQualityTransition(patch);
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
  if (!initialized || transitioning) return;
  sound.unlock();
  if (PREVENT_DEFAULT_CODES.has(e.code)) e.preventDefault();

  const phase = sim.getPhase();
  if (!e.repeat && e.code === 'KeyU') {
    sound.toggleMute();
    return;
  }

  if (!e.repeat && (e.code === 'Tab' || e.code === 'KeyI')) {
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

  if (!e.repeat && (e.code === 'Escape' || e.code === 'KeyP')) {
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

  if (phase === 'looting') {
    if (!e.repeat && (e.code === 'KeyE' || e.code === 'Space')) {
      sim.takeAllRevealed();
      if (sim.getPhase() === 'playing') {
        clearHeldInputs();
        requestLock();
      }
      return;
    }
    if (!e.repeat && e.code === 'KeyH') {
      pendingMedkitPressed = true;
      return;
    }
    if (e.code === 'KeyW' || e.code === 'KeyA' || e.code === 'KeyS' || e.code === 'KeyD') {
      heldKeys.add(e.code);
    }
    return;
  }

  if (phase !== 'playing') return;

  if (!e.repeat) {
    if (e.code === 'KeyE') pendingInteractPressed = true;
    else if (e.code === 'KeyF') pendingVehicleTogglePressed = true;
    else if (e.code === 'KeyM') pendingMaskTogglePressed = true;
    else if (e.code === 'KeyQ') pendingShoutPressed = true;
    else if (e.code === 'KeyT') pendingSubduePressed = true;
    else if (e.code === 'KeyX') pendingSuppressorTogglePressed = true;
    else if (e.code === 'KeyG') pendingSmokePressed = true;
    else if (e.code === 'KeyH') pendingMedkitPressed = true;
    else if (e.code === 'KeyR') pendingReloadPressed = true;
    else if (e.code === 'KeyV' || e.code === 'KeyB') pendingFirstPersonTogglePressed = true;
    else if (e.code === 'Digit1') pendingWeaponSlotPressed = 1;
    else if (e.code === 'Digit2') pendingWeaponSlotPressed = 2;
    else if (e.code === 'Digit3') pendingWeaponSlotPressed = 3;
    else if (e.code === 'Digit4') pendingWeaponSlotPressed = 4;
  }

  heldKeys.add(e.code);
}

function onKeyUp(e: KeyboardEvent): void {
  heldKeys.delete(e.code);
}

function onMouseMove(e: MouseEvent): void {
  if (!initialized || transitioning) return;
  if (sim.getPhase() !== 'playing') return;
  if (document.pointerLockElement !== viewport) return;
  const userSens = sim.getSettings().mouseSensitivity;
  const sens = (mouseRightHeld ? BASE_AIM_MOUSE_SENSITIVITY : BASE_MOUSE_SENSITIVITY) * userSens;
  pendingLookDeltaYaw -= e.movementX * sens;
  pendingLookDeltaPitch -= e.movementY * sens;
}

function onMouseDown(e: MouseEvent): void {
  if (!initialized || transitioning) return;
  sound.unlock();
  if (sim.getPhase() !== 'playing') return;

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
    if (!suppressPointerLockPause && !transitioning && initialized && sim.getPhase() === 'playing') {
      sim.setPaused(true);
    }
    suppressPointerLockPause = false;
  }
}

function onWindowBlur(): void {
  clearHeldInputs();
}

function onResize(): void {
  if (!initialized) return;
  renderer.resize(window.innerWidth, window.innerHeight);
}

function attachListeners(): void {
  if (listenersAttached) return;
  listenersAttached = true;
  viewport!.addEventListener('mousedown', onMouseDown);
  viewport!.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('blur', onWindowBlur);
  window.addEventListener('resize', onResize);
  document.addEventListener('pointerlockchange', onPointerLockChange);
}

function tick(now: number): void {
  if (disposed) return;
  const rawDt = (now - lastTime) / 1000;
  lastTime = now;

  if (transitioning) {
    rafId = window.requestAnimationFrame(tick);
    return;
  }

  const dt = Number.isFinite(rawDt) ? Math.min(Math.max(rawDt, 0), 0.05) : 0;

  const phase = sim.getPhase();
  const input = buildInput(dt, phase);
  const events = sim.step(dt, input);
  const snapshot = sim.getSnapshot();

  if (snapshot.currentMap !== renderedMap) {
    void runMapTransition(snapshot, events);
    rafId = window.requestAnimationFrame(tick);
    return;
  }

  // Always free the cursor immediately when leaving active play for any modal/overlay.
  if (prevPhase === 'playing' && snapshot.phase !== 'playing') {
    clearHeldInputs();
    releaseLockWithoutPause();
  }
  prevPhase = snapshot.phase;

  renderer.update(snapshot, events, dt);
  hud.update(snapshot, events, sound.isMuted());
  sound.update(snapshot, events, dt);

  rafId = window.requestAnimationFrame(tick);
}

async function boot(): Promise<void> {
  loading.setProgress(12, '南国ベイシティとマテリアルを準備しています…');
  await nextPaint(1);
  if (disposed) return;

  loading.setProgress(35, 'シミュレーションと街データを構築しています…');
  sim = createGameSimulation();
  await nextPaint(1);
  if (disposed) return;

  loading.setProgress(70, '3Dワールドとライティングを生成しています…');
  renderer = createWorldRenderer(viewport!);
  sound = createSoundEngine();
  sound.setVolume(sim.getSettings().masterVolume);
  hud = createHudController(hudRoot!, callbacks);
  initialized = true;
  attachListeners();
  await nextPaint(1);
  if (disposed) return;

  loading.setProgress(92, '初回フレームを描画しています…');
  const initialSnapshot = sim.getSnapshot();
  renderedMap = initialSnapshot.currentMap;
  prevPhase = initialSnapshot.phase;
  renderer.update(initialSnapshot, [], 0);
  hud.update(initialSnapshot, [], sound.isMuted());
  sound.update(initialSnapshot, [], 0);
  loading.setProgress(100, '準備完了！');
  lastTime = performance.now();
  rafId = window.requestAnimationFrame(tick);
  await nextPaint(1);
  if (!disposed) loading.hide();
}

void boot();

function dispose(): void {
  if (disposed) return;
  disposed = true;
  transitionToken++;
  window.cancelAnimationFrame(rafId);
  if (listenersAttached) {
    listenersAttached = false;
    viewport!.removeEventListener('mousedown', onMouseDown);
    viewport!.removeEventListener('contextmenu', onContextMenu);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    window.removeEventListener('blur', onWindowBlur);
    window.removeEventListener('resize', onResize);
    document.removeEventListener('pointerlockchange', onPointerLockChange);
  }
  if (initialized) {
    hud.dispose();
    renderer.dispose();
    sound.dispose();
  }
}

window.addEventListener('beforeunload', dispose);
