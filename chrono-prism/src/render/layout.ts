import type { InputChannel } from '../shared/types';

/** World-space stage layout shared by the WebGL and Canvas2D renderers. Judgment line sits at z = 0. */
export const LANE_WIDTH = 1.9;
export const HIGHWAY_HALF = LANE_WIDTH * 2;
/** Distance from spawn horizon (progress 0) to the judgment line (progress 1). */
export const HIGHWAY_LENGTH = 62;
export const RAIL_X = 5.15;
export const RAIL_Y = 1.15;

export const CHANNEL_X: Record<InputChannel, number> = {
  railL: -RAIL_X,
  lane0: LANE_WIDTH * -1.5,
  lane1: LANE_WIDTH * -0.5,
  lane2: LANE_WIDTH * 0.5,
  lane3: LANE_WIDTH * 1.5,
  railR: RAIL_X,
  slam: 0,
};

/** Fixed note colours: readability must not depend on the track palette. */
export const NOTE_COLOR = {
  outer: '#1fe4ff',
  inner: '#c04dff',
  railL: '#ffa62b',
  railR: '#ff3d9a',
  slam: '#ffc23d',
  missed: '#4a5470',
} as const;

export const CHANNEL_COLOR: Record<InputChannel, string> = {
  railL: NOTE_COLOR.railL,
  lane0: NOTE_COLOR.outer,
  lane1: NOTE_COLOR.inner,
  lane2: NOTE_COLOR.inner,
  lane3: NOTE_COLOR.outer,
  railR: NOTE_COLOR.railR,
  slam: NOTE_COLOR.slam,
};

/**
 * Hint the UI places on the canvas host (`data-stage-focus`): the horizontal screen
 * fraction left open for the centrepiece on the current screen.
 */
export const STAGE_FOCUS_ATTR = 'stageFocus';

export function readStageFocus(host: HTMLElement | null, fallback = 0.6): number {
  const v = Number.parseFloat(host?.dataset[STAGE_FOCUS_ATTR] ?? '');
  return Number.isFinite(v) ? Math.min(0.95, Math.max(0.05, v)) : fallback;
}

export const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
/** Frame-rate independent smoothing factor. */
export const damp = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
