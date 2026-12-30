/**
 * Stroke alphabet drawn on a 60-unit cap height. Used for the logotype and grade emblems in both
 * SVG and canvas, so the brand lettering never depends on an installed font.
 */
const GLYPHS: Record<string, { d: string; w: number }> = {
  A: { d: 'M0 60V14L14 0H26L40 14V60M0 38H40', w: 40 },
  B: { d: 'M0 0V60H30L40 50V40L30 30H0M30 30L38 22V9L29 0H0', w: 40 },
  C: { d: 'M40 0H12L0 12V48L12 60H40', w: 40 },
  D: { d: 'M0 0V60H27L40 47V13L27 0Z', w: 40 },
  E: { d: 'M38 0H0V60H38M0 30H29', w: 38 },
  F: { d: 'M38 0H0V60M0 30H29', w: 38 },
  H: { d: 'M0 0V60M40 0V60M0 30H40', w: 40 },
  I: { d: 'M0 0V60', w: 0 },
  M: { d: 'M0 60V0L25 32L50 0V60', w: 50 },
  N: { d: 'M0 60V0L40 60V0', w: 40 },
  O: { d: 'M12 0H28L40 12V48L28 60H12L0 48V12Z', w: 40 },
  P: { d: 'M0 60V0H30L40 10V25L30 35H0', w: 40 },
  R: { d: 'M0 60V0H30L40 10V23L30 33H0M22 33L40 60', w: 40 },
  S: { d: 'M39 0H11L0 11V20L10 30H29L39 40V49L28 60H0', w: 39 },
  V: { d: 'M0 0L20 60L40 0', w: 40 },
  '+': { d: 'M0 30H30M15 15V45', w: 30 },
  '/': { d: 'M0 60L18 0', w: 18 },
};

export interface PlacedGlyph {
  d: string;
  x: number;
}

export function layoutGlyphs(text: string, gap = 18): { glyphs: PlacedGlyph[]; width: number } {
  const glyphs: PlacedGlyph[] = [];
  let x = 0;
  for (const ch of text.toUpperCase()) {
    if (ch === ' ') {
      x += 24;
      continue;
    }
    const g = GLYPHS[ch];
    if (!g) continue;
    glyphs.push({ d: g.d, x });
    x += g.w + gap;
  }
  return { glyphs, width: Math.max(1, x - gap) };
}
