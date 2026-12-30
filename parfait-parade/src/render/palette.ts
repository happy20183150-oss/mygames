import type { ActId, CharacterId, StageId, WeaponId } from '../shared';

/** Warm cocoa-berry outline family. Pure black never appears in this game. */
export const INK = '#5c3348';
export const INK_DEEP = '#4a2840';
export const INK_SOFT = '#8f5b74';

export type Rgb = readonly [number, number, number];

const rgbCache = new Map<string, Rgb>();

export function hexToRgb(hex: string): Rgb {
  const hit = rgbCache.get(hex);
  if (hit) return hit;
  let h = hex.replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h, 16);
  const rgb: Rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  rgbCache.set(hex, rgb);
  return rgb;
}

/** Linear-light interpolation: keeps pastel midpoints milky instead of muddy. */
export function mixColor(a: string, b: string, t: number): string {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  const ch = (i: 0 | 1 | 2): number => {
    const la = (A[i] / 255) ** 2.2;
    const lb = (B[i] / 255) ** 2.2;
    return Math.round((la + (lb - la) * t) ** (1 / 2.2) * 255);
  };
  return `#${((1 << 24) | (ch(0) << 16) | (ch(1) << 8) | ch(2)).toString(16).slice(1)}`;
}

export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

export const lighten = (hex: string, t: number): string => mixColor(hex, '#ffffff', t);
export const darken = (hex: string, t: number): string => mixColor(hex, INK_DEEP, t);

export interface ActPalette {
  skyTop: string;
  skyMid: string;
  skyBottom: string;
  floorA: string;
  floorB: string;
  floorCheck: string;
  floorDot: string;
  trim: string;
  trimShade: string;
  ribbon: string;
  ribbonDark: string;
  cloud: string;
  cloudShade: string;
  sparkle: string;
  shadow: string;
  vignette: string;
}

const PROMENADE: Record<ActId, ActPalette> = {
  0: {
    skyTop: '#ffd3e6',
    skyMid: '#ffe6f1',
    skyBottom: '#fff3dc',
    floorA: '#fff5f9',
    floorB: '#ffe6f1',
    floorCheck: '#ffd2e4',
    floorDot: '#ffffff',
    trim: '#fffaf3',
    trimShade: '#ffc9dd',
    ribbon: '#ff8db8',
    ribbonDark: '#ec5f95',
    cloud: '#ffffff',
    cloudShade: '#ffd9e8',
    sparkle: '#ffb84f',
    shadow: '#a34e78',
    vignette: '#ff9fc6',
  },
  1: {
    skyTop: '#b9dcff',
    skyMid: '#e3d3ff',
    skyBottom: '#ffd6c2',
    floorA: '#eef6ff',
    floorB: '#f1e6ff',
    floorCheck: '#cfe3ff',
    floorDot: '#fff3ea',
    trim: '#fff8fd',
    trimShade: '#cdbcf7',
    ribbon: '#8fc6ff',
    ribbonDark: '#6592ec',
    cloud: '#fffafd',
    cloudShade: '#d9cdfb',
    sparkle: '#ff9e7d',
    shadow: '#5f4c9c',
    vignette: '#b18cff',
  },
  2: {
    skyTop: '#1f1a4a',
    skyMid: '#2b235a',
    skyBottom: '#5b3f94',
    floorA: '#3e2f78',
    floorB: '#372a6d',
    floorCheck: '#4b3a8c',
    floorDot: '#6a55b4',
    trim: '#e9dcff',
    trimShade: '#9c84dd',
    ribbon: '#ffcf6b',
    ribbonDark: '#e39a3c',
    cloud: '#8d79d6',
    cloudShade: '#5e4aa6',
    sparkle: '#ffe89a',
    shadow: '#140e38',
    vignette: '#150f3d',
  },
};

/** Creamy matcha and sakura dawn, roasted-tea cafe dusk, moonlit indigo garden. */
const MATCHA: Record<ActId, ActPalette> = {
  0: {
    skyTop: '#cfeac0',
    skyMid: '#eef7dc',
    skyBottom: '#ffe6ee',
    floorA: '#fafdf0',
    floorB: '#eef7dc',
    floorCheck: '#cfe8ba',
    floorDot: '#ffffff',
    trim: '#fffdf3',
    trimShade: '#bfe0ac',
    ribbon: '#f7a8c4',
    ribbonDark: '#de7699',
    cloud: '#ffffff',
    cloudShade: '#d9edc8',
    sparkle: '#f59fbe',
    shadow: '#55794f',
    vignette: '#a5d494',
  },
  1: {
    skyTop: '#f3d7a4',
    skyMid: '#fbe6c3',
    skyBottom: '#f9cfc4',
    floorA: '#fff6e2',
    floorB: '#fbeacb',
    floorCheck: '#efd3a0',
    floorDot: '#fffdf2',
    trim: '#fffaf0',
    trimShade: '#e2bd87',
    ribbon: '#9ccf85',
    ribbonDark: '#6ca35a',
    cloud: '#fffaf0',
    cloudShade: '#efd6b0',
    sparkle: '#f08a4b',
    shadow: '#8a5f35',
    vignette: '#e0a95a',
  },
  2: {
    skyTop: '#14203f',
    skyMid: '#1d3057',
    skyBottom: '#3d6170',
    floorA: '#27406a',
    floorB: '#22385f',
    floorCheck: '#32557c',
    floorDot: '#6fa6a6',
    trim: '#e6f4dd',
    trimShade: '#86b39a',
    ribbon: '#ffb3cd',
    ribbonDark: '#d97a9f',
    cloud: '#6f9fa8',
    cloudShade: '#456f82',
    sparkle: '#fff0b0',
    shadow: '#0b1430',
    vignette: '#0c1733',
  },
};

/** Milk chocolate and berry cream, caramel amber sunset, bitter ganache festival night. */
const CHOCO: Record<ActId, ActPalette> = {
  0: {
    skyTop: '#f3cfae',
    skyMid: '#fbe5d2',
    skyBottom: '#ffdfe6',
    floorA: '#fff7ee',
    floorB: '#fdeadb',
    floorCheck: '#f2cfb0',
    floorDot: '#fffdfa',
    trim: '#fff8ef',
    trimShade: '#dfae88',
    ribbon: '#ff8fae',
    ribbonDark: '#dd5d84',
    cloud: '#ffffff',
    cloudShade: '#f3d3bd',
    sparkle: '#ff8a5c',
    shadow: '#8a5238',
    vignette: '#e3a277',
  },
  1: {
    skyTop: '#ffc98a',
    skyMid: '#ffdcae',
    skyBottom: '#ffb9a0',
    floorA: '#fff0d8',
    floorB: '#ffe2ba',
    floorCheck: '#ffc987',
    floorDot: '#fffaf0',
    trim: '#fff6e6',
    trimShade: '#e8a35f',
    ribbon: '#c9794a',
    ribbonDark: '#95502c',
    cloud: '#fff5e6',
    cloudShade: '#f7c797',
    sparkle: '#ff6f4a',
    shadow: '#8f4a24',
    vignette: '#f08a3c',
  },
  2: {
    skyTop: '#2a1420',
    skyMid: '#3f1f28',
    skyBottom: '#7d3c35',
    floorA: '#5b3331',
    floorB: '#502b2c',
    floorCheck: '#734238',
    floorDot: '#b57a55',
    trim: '#ffe9d2',
    trimShade: '#c98d64',
    ribbon: '#ffb84f',
    ribbonDark: '#dd7f2e',
    cloud: '#a8705a',
    cloudShade: '#7a4a40',
    sparkle: '#ffd27a',
    shadow: '#1e0d14',
    vignette: '#230f18',
  },
};

/** Cotton-candy nebula, aurora mint and rose, deep rainbow milky way. */
const GALAXY: Record<ActId, ActPalette> = {
  0: {
    skyTop: '#d3c2ff',
    skyMid: '#eadcff',
    skyBottom: '#ffdcf0',
    floorA: '#f9f4ff',
    floorB: '#efe5ff',
    floorCheck: '#dccbff',
    floorDot: '#ffffff',
    trim: '#fffaff',
    trimShade: '#c7b0f7',
    ribbon: '#ff9fd6',
    ribbonDark: '#d86bb3',
    cloud: '#ffffff',
    cloudShade: '#ddd0ff',
    sparkle: '#8f7bff',
    shadow: '#6a4aa8',
    vignette: '#b795ff',
  },
  1: {
    skyTop: '#a9ecdf',
    skyMid: '#d3dcff',
    skyBottom: '#ffc6e0',
    floorA: '#eefcf9',
    floorB: '#e4f1ff',
    floorCheck: '#bfeee4',
    floorDot: '#ffe9f5',
    trim: '#fbfffe',
    trimShade: '#9fdcd6',
    ribbon: '#ff9ac4',
    ribbonDark: '#e0639a',
    cloud: '#ffffff',
    cloudShade: '#c4e8ee',
    sparkle: '#ff86c0',
    shadow: '#3f6c8c',
    vignette: '#7fd9cf',
  },
  2: {
    skyTop: '#120f3a',
    skyMid: '#2a1760',
    skyBottom: '#7a2f8c',
    floorA: '#2c1f63',
    floorB: '#261a58',
    floorCheck: '#43297f',
    floorDot: '#8e6ae0',
    trim: '#f6e6ff',
    trimShade: '#b084f0',
    ribbon: '#7fe8ff',
    ribbonDark: '#47a9e0',
    cloud: '#a878e6',
    cloudShade: '#6a47b5',
    sparkle: '#ffe3ff',
    shadow: '#0b0728',
    vignette: '#0f0830',
  },
};

export const STAGE_PALETTES: Record<StageId, Record<ActId, ActPalette>> = {
  parfait_promenade: PROMENADE,
  matcha_garden: MATCHA,
  choco_volcano: CHOCO,
  galaxy_patisserie: GALAXY,
};

/** The default stage's acts, for callers that do not care which world they are in. */
export const ACT_PALETTES = STAGE_PALETTES.parfait_promenade;

/** Tone-on-tone colours for floor props, one set per stage by day and by night. */
export interface DecorPalette {
  main: string;
  light: string;
  edge: string;
  accent: string;
  sprinkleA: string;
  sprinkleB: string;
}

export const STAGE_DECOR: Record<StageId, { day: DecorPalette; night: DecorPalette; haze: string }> = {
  parfait_promenade: {
    day: { main: '#ffc6db', light: '#ffffff', edge: '#ffaccb', accent: '#ffe09a', sprinkleA: '#bfe3ff', sprinkleB: '#c4f0da' },
    night: { main: '#7c67c9', light: '#9d8be0', edge: '#5a479f', accent: '#e6cf8a', sprinkleA: '#79b7dd', sprinkleB: '#79c4a4' },
    haze: '#a58cff',
  },
  matcha_garden: {
    day: { main: '#c3e2ac', light: '#fdfff8', edge: '#a3cc8b', accent: '#ffc3d6', sprinkleA: '#ffd3e0', sprinkleB: '#b5dba0' },
    night: { main: '#5d8f8c', light: '#8dbcb0', edge: '#3a6373', accent: '#f0b3c8', sprinkleA: '#d592ad', sprinkleB: '#7fb795' },
    haze: '#7fc4c0',
  },
  choco_volcano: {
    day: { main: '#e9bf9c', light: '#fff8f0', edge: '#d8a27a', accent: '#ffb3c4', sprinkleA: '#ff9fb4', sprinkleB: '#ffcf8a' },
    night: { main: '#99604c', light: '#c08a68', edge: '#6f4037', accent: '#f0b160', sprinkleA: '#e0798a', sprinkleB: '#e8a552' },
    haze: '#ff9a5c',
  },
  galaxy_patisserie: {
    day: { main: '#d3c1fb', light: '#ffffff', edge: '#bba3f0', accent: '#ffe39a', sprinkleA: '#ffc0e4', sprinkleB: '#aeeae0' },
    night: { main: '#8357cf', light: '#b48bf0', edge: '#553099', accent: '#ffdf94', sprinkleA: '#ff9ad4', sprinkleB: '#7fe0ea' },
    haze: '#e08cff',
  },
};

const PALETTE_KEYS = Object.keys(PROMENADE[0]) as Array<keyof ActPalette>;

/**
 * Continuous act position. `actBlend` (0..1) is how far we have travelled from
 * `actId` towards the next act, so act 0 + blend 0.5 sits between dawn and dusk.
 */
export function actPosition(actId: ActId, actBlend: number): number {
  const blend = Number.isFinite(actBlend) ? Math.max(0, Math.min(1, actBlend)) : 0;
  return Math.min(2, actId + blend);
}

/** Interpolated palette of one stage for a continuous act position in 0..2. */
export function stagePaletteAt(stageId: StageId, position: number): ActPalette {
  const acts = STAGE_PALETTES[stageId];
  const p = Math.max(0, Math.min(2, position));
  const lo = Math.min(1, Math.floor(p)) as 0 | 1;
  const t = p - lo;
  const a = acts[lo];
  const b = acts[(lo + 1) as ActId];
  if (t <= 0.001) return a;
  if (t >= 0.999) return b;
  const out = {} as ActPalette;
  for (const k of PALETTE_KEYS) out[k] = mixColor(a[k], b[k], t);
  return out;
}

export function getStageActPalette(stageId: StageId, actId: ActId, actBlend: number): ActPalette {
  return stagePaletteAt(stageId, actPosition(actId, actBlend));
}

export const paletteAt = (position: number): ActPalette => stagePaletteAt('parfait_promenade', position);

export const getActPalette = (actId: ActId, actBlend: number): ActPalette => paletteAt(actPosition(actId, actBlend));

/** FEVER prism accents, evenly luminous so no single hue shouts. */
export const FEVER_RAINBOW = [
  '#ff8fb8',
  '#ffb380',
  '#ffe37a',
  '#9aebb0',
  '#86dcff',
  '#b8a4ff',
  '#ff9be6',
] as const;

export const CONFETTI = [
  '#ff7fb0',
  '#ffc857',
  '#7fe0c3',
  '#7cc8ff',
  '#c59bff',
  '#ffffff',
] as const;

export function rainbowAt(t: number): string {
  const n = FEVER_RAINBOW.length;
  const p = (((t % 1) + 1) % 1) * n;
  const i = Math.floor(p);
  return mixColor(FEVER_RAINBOW[i % n], FEVER_RAINBOW[(i + 1) % n], p - i);
}

export interface EntityPalette {
  light: string;
  base: string;
  shade: string;
  accent: string;
}

export const CHARACTER_PALETTES: Record<CharacterId, EntityPalette> = {
  milfy: { light: '#ffffff', base: '#fff3f5', shade: '#ffd3e0', accent: '#ff5f96' },
  pomupomu: { light: '#fff6c2', base: '#ffe07a', shade: '#f9b84c', accent: '#a85a26' },
  luna: { light: '#dfe6ff', base: '#b3c1ff', shade: '#8a96ee', accent: '#7be3ff' },
  sugar: { light: '#ffffff', base: '#fbf1ff', shade: '#dcc6fb', accent: '#63e6be' },
};

export const BUDDY_PALETTES: Record<WeaponId, EntityPalette> = {
  strawberry_wand: { light: '#ff9dbb', base: '#ff6b93', shade: '#e83e70', accent: '#6fcf7c' },
  pudding_bomb: { light: '#fff0ac', base: '#ffd45d', shade: '#f2a93b', accent: '#a55a26' },
  macaron_boomerang: { light: '#d6f7e6', base: '#a8e6cf', shade: '#77c9ab', accent: '#ff9ec7' },
  whip_orbit: { light: '#ffffff', base: '#fff5fb', shade: '#ffd0e2', accent: '#ff5f8c' },
  ramune_beam: { light: '#d7f8ff', base: '#8ae6ff', shade: '#4fbdec', accent: '#ffe066' },
  cotton_vortex: { light: '#fbe8ff', base: '#e6c0ff', shade: '#c08df0', accent: '#ffb0dc' },
};
