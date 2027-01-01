import { TOUCH_PANEL_PROMPTS } from '../shared/catalog';
import type { TouchPanelButton, TouchPanelState } from '../shared/types';
import type { Random } from './rng';
import { clamp } from './stats';

const targets = ['はい（20歳以上）', '本当に38歳です', '購入確定する！'];
const decoys = [
  { label: 'いいえ（実は中2）', decoyKind: 'minor' },
  { label: 'おつかいボタン', decoyKind: 'errand' },
  { label: '母さん呼ぶ！', decoyKind: 'mom' },
] as const;

export function buildPanel(
  stage: number, difficulty: number, durationMs: number, stepIndex: number, random: Random,
): TouchPanelState {
  const target = random.pick([1, 2, 3, 4] as const);
  const speed = stage === 1 ? 0 : 0.06 + 0.105 * difficulty + 0.02 * stepIndex;
  const velocity = () => speed * random.pick([-1, 1]) * (0.7 + 0.3 * random.next());
  let decoyIndex = 0;
  const buttons = ([1, 2, 3, 4] as const).map((slotIndex): TouchPanelButton => {
    const isTarget = slotIndex === target;
    return {
      id: 'panel-' + stepIndex + '-' + slotIndex, slotIndex, isTarget,
      ...(isTarget ? { label: targets[stepIndex] } : decoys[decoyIndex++]),
      x: slotIndex % 2 ? 0.055 : 0.545, y: slotIndex <= 2 ? 0.135 : 0.625,
      w: 0.4, h: 0.24, vx: speed ? velocity() : 0, vy: speed ? velocity() : 0,
      exhaustedMs: 0, dodgeCharges: isTarget ? Math.min(2, Math.floor(stage / 2)) : 0,
    };
  });
  return {
    kind: 'touchpanel', promptTitle: TOUCH_PANEL_PROMPTS[stepIndex], stepIndex,
    totalSteps: stage === 1 ? 1 : stage <= 3 ? 2 : 3,
    buttons, durationMs, timeLeftMs: durationMs, lastFeedback: null,
  };
}

function confine(button: TouchPanelButton) {
  const right = 0.98 - button.w;
  const bottom = 0.96 - button.h;
  if (button.x < 0.02) button.vx = Math.abs(button.vx);
  if (button.x > right) button.vx = -Math.abs(button.vx);
  if (button.y < 0.04) button.vy = Math.abs(button.vy);
  if (button.y > bottom) button.vy = -Math.abs(button.vy);
  button.x = clamp(button.x, 0.02, right);
  button.y = clamp(button.y, 0.04, bottom);
}

function separate(a: TouchPanelButton, b: TouchPanelButton) {
  const dx = a.w + 0.012 - Math.abs(a.x - b.x);
  const dy = a.h + 0.012 - Math.abs(a.y - b.y);
  if (dx <= 0 || dy <= 0) return;
  const axis = dx < dy ? 'x' : 'y';
  const velocity = dx < dy ? 'vx' : 'vy';
  const [first, second] = a[axis] < b[axis] ? [a, b] : [b, a];
  const shift = Math.min(dx, dy) / 2;
  first[axis] -= shift;
  second[axis] += shift;
  first[velocity] = -Math.abs(first[velocity]);
  second[velocity] = Math.abs(second[velocity]);
  confine(first);
  confine(second);
}

export function movePanel(buttons: TouchPanelButton[], dt: number, realMs: number) {
  for (const button of buttons) {
    if (button.exhaustedMs > 0) {
      button.exhaustedMs = Math.max(0, button.exhaustedMs - realMs);
      continue;
    }
    button.x += button.vx * dt;
    button.y += button.vy * dt;
    confine(button);
  }
  for (let i = 0; i < buttons.length; i++) {
    for (let j = i + 1; j < buttons.length; j++) separate(buttons[i], buttons[j]);
  }
}

export function dodgePointer(panel: TouchPanelState, x: number, y: number) {
  const target = panel.buttons.find(button => button.isTarget)!;
  if (!target.dodgeCharges || target.exhaustedMs > 0 || !Number.isFinite(x + y)) return;
  const distance = (b: TouchPanelButton) =>
    Math.hypot(Math.max(0, Math.abs(x - b.x - b.w / 2) - b.w / 2),
               Math.max(0, Math.abs(y - b.y - b.h / 2) - b.h / 2));
  if (distance(target) > 0.045) return;
  // Swapping equal-size rectangles preserves spacing and keyboard identities.
  const far = panel.buttons.reduce((a, b) => distance(a) > distance(b) ? a : b);
  [target.x, far.x] = [far.x, target.x];
  [target.y, far.y] = [far.y, target.y];
  target.dodgeCharges--;
  target.exhaustedMs = 950;
  return target.id;
}
