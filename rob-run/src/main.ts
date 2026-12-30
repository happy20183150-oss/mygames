import { createSoundEngine } from './audio/soundEngine';
import { createGameSimulation } from './simulation/gameSimulation';
import type { GamePhase, HudCallbacks, InputState } from './types/contracts';
import { createHudController } from './ui/hudController';
import { createWorldRenderer } from './visuals/worldRenderer';

const BASE_MOUSE_SENSITIVITY = 0.0016;
const BASE_AIM_MOUSE_SENSITIVITY = 0.0010;
const ARROW_YAW_SPEED = 1.9;
const ARROW_PITCH_SPEED = 1.3;

const PREVENT_DEFAULT_CODES = new Set([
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

const sim = createGameSimulation();
const renderer = createWorldRenderer(viewport);
const sound = createSoundEngine();
sound.setVolume(sim.getSettings().masterVolume);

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
let pendingFirePressed = false;
let pendingReloadPressed = false;
let pendingFirstPersonTogglePressed = false;
let pendingWeaponSlotPressed: 1 | 2 | null = null;
let suppressPointerLockPause = false;
let prevPhase: GamePhase = sim.getPhase();
let rafId = 0;
let lastTime = performance.now();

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

function buildInput(dt: number, isPlaying: boolean): InputState {
  if (!isPlaying) {
    pendingLookDeltaYaw = 0;
    pendingLookDeltaPitch = 0;
    pendingInteractPressed = false;
    pendingVehicleTogglePressed = false;
    pendingMaskTogglePressed = false;
    pendingShoutPressed = false;
    pendingSubduePressed = false;
    pendingSuppressorTogglePressed = false;
    pendingSmokePressed = false;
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
  pendingFirePressed = false;
  pendingReloadPressed = false;
  pendingFirstPersonTogglePressed = false;
  pendingWeaponSlotPressed = null;

  return input;
}

const callbacks: HudCallbacks = {
  onStartNewGame: () => {
    sound.unlock();
    clearHeldInputs();
    sim.startNewGame();
    requestLock();
  },
  onContinueGame: () => {
    sound.unlock();
    clearHeldInputs();
    sim.continueGame();
    requestLock();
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
  onCaughtChoice: (choice) => {
    sound.unlock();
    clearHeldInputs();
    sim.resolveCaught(choice);
    if (sim.getPhase() === 'playing') requestLock();
  },
  onUpdateSettings: (patch) => {
    sound.unlock();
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

const hud = createHudController(hudRoot, callbacks);

function onKeyDown(e: KeyboardEvent): void {
  sound.unlock();
  if (PREVENT_DEFAULT_CODES.has(e.code)) e.preventDefault();

  const phase = sim.getPhase();
  if (!e.repeat && e.code === 'KeyU') {
    sound.toggleMute();
    return;
  }

  if (!e.repeat && (e.code === 'Escape' || e.code === 'KeyP')) {
    if (phase === 'shop') {
      e.preventDefault();
      sim.closeShop();
      clearHeldInputs();
      if (sim.getPhase() === 'playing') requestLock();
      return;
    }
    if (phase === 'playing' || phase === 'paused') {
      e.preventDefault();
      callbacks.onTogglePause();
      return;
    }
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
    else if (e.code === 'KeyR') pendingReloadPressed = true;
    else if (e.code === 'KeyV' || e.code === 'KeyB') pendingFirstPersonTogglePressed = true;
    else if (e.code === 'Digit1') pendingWeaponSlotPressed = 1;
    else if (e.code === 'Digit2') pendingWeaponSlotPressed = 2;
  }

  heldKeys.add(e.code);
}

function onKeyUp(e: KeyboardEvent): void {
  heldKeys.delete(e.code);
}

function onMouseMove(e: MouseEvent): void {
  if (sim.getPhase() !== 'playing') return;
  if (document.pointerLockElement !== viewport) return;
  const userSens = sim.getSettings().mouseSensitivity;
  const sens = (mouseRightHeld ? BASE_AIM_MOUSE_SENSITIVITY : BASE_MOUSE_SENSITIVITY) * userSens;
  pendingLookDeltaYaw -= e.movementX * sens;
  pendingLookDeltaPitch -= e.movementY * sens;
}

function onMouseDown(e: MouseEvent): void {
  sound.unlock();
  if (sim.getPhase() !== 'playing') return;

  if (document.pointerLockElement !== viewport) {
    // Clicking the canvas engages pointer lock without discharging a shot.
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
    if (!suppressPointerLockPause && sim.getPhase() === 'playing') {
      sim.setPaused(true);
    }
    suppressPointerLockPause = false;
  }
}

function onWindowBlur(): void {
  clearHeldInputs();
}

function onResize(): void {
  renderer.resize(window.innerWidth, window.innerHeight);
}

viewport.addEventListener('mousedown', onMouseDown);
viewport.addEventListener('contextmenu', onContextMenu);
window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
window.addEventListener('mousemove', onMouseMove);
window.addEventListener('mouseup', onMouseUp);
window.addEventListener('blur', onWindowBlur);
window.addEventListener('resize', onResize);
document.addEventListener('pointerlockchange', onPointerLockChange);

function tick(now: number): void {
  const rawDt = (now - lastTime) / 1000;
  lastTime = now;
  const dt = Number.isFinite(rawDt) ? Math.min(Math.max(rawDt, 0), 0.05) : 0;

  const isPlaying = sim.getPhase() === 'playing';
  const input = buildInput(dt, isPlaying);
  const events = sim.step(dt, input);
  const snapshot = sim.getSnapshot();

  // Always free the cursor immediately when leaving active play for a modal/overlay.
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

// Push initial frame immediately so the live title view renders cleanly.
const initialSnapshot = sim.getSnapshot();
renderer.update(initialSnapshot, [], 0);
hud.update(initialSnapshot, [], sound.isMuted());
sound.update(initialSnapshot, [], 0);
rafId = window.requestAnimationFrame(tick);

function dispose(): void {
  window.cancelAnimationFrame(rafId);
  viewport!.removeEventListener('mousedown', onMouseDown);
  viewport!.removeEventListener('contextmenu', onContextMenu);
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('keyup', onKeyUp);
  window.removeEventListener('mousemove', onMouseMove);
  window.removeEventListener('mouseup', onMouseUp);
  window.removeEventListener('blur', onWindowBlur);
  window.removeEventListener('resize', onResize);
  document.removeEventListener('pointerlockchange', onPointerLockChange);
  hud.dispose();
  renderer.dispose();
  sound.dispose();
}

window.addEventListener('beforeunload', dispose);
