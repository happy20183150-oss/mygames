import type { CharacterId, TeamSide } from '../shared/types';
import { CHARACTERS } from '../shared/characters';

export const colors = { A: '#22d3ee', B: '#fb7185' };
export type Pose = 'idle' | 'run1' | 'run2' | 'windup' | 'attack' | 'dodge' | 'down';
const cache = new Map<string, HTMLCanvasElement>();
function bitmap(key: string, size: number, render: (ctx: CanvasRenderingContext2D) => void) {
  const existing = cache.get(key);
  if (existing) return existing;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  render(ctx);
  cache.set(key, canvas);
  return canvas;
}

// Helmets are drawn over an articulated body. X is ink, m/a are chassis colors,
// T is the team light strip, and W is the brightest specular highlight.
const helmets: Record<CharacterId, string[]> = {
  kaze: [
    'XXX..XXXX....',
    'XamXXWaamXX..',
    '.XammWWaammX.',
    'XXmmmmmmmaamX',
    '.XXmTTTTTTTTX',
    '..XDXWWaaaXX.',
    '..XDXaamXXmX.',
    '...XXmmTTTX..',
    '.....XXXXX...',
  ],
  garo: [
    '..XXX.X.X.X..',
    '..XamXmXmXX..',
    '.XXammmammmX.',
    '.XSSXmmmmmmX.',
    '.XTSXXSSSSSX.',
    '.XTSXWTXXWTX.',
    '..XXXDSDSDXX.',
    '...XSmSmSmX..',
    '....XXXXXX...',
  ],
  terra: [
    '.....XXXX....',
    '...XXWaaamX..',
    '..XWaamTTmmX.',
    '.XWammTTTTmmX',
    '.XaammmTTmmmX',
    '.XmmXXXXXXXX.',
    '.XmmXTTTTTTX.',
    '.XXmXDDSSDX..',
    '...XXXXXXX...',
  ],
  pulse: [
    '....XXXXX....',
    '..XXWWaaamX..',
    '.XWaWWaaaamX.',
    '.XWaammmaammX',
    '.XaammXXXXXmX',
    '.XmmTXWaXWaX.',
    '.XmmTXDDDDDX.',
    '.XmmXXaTTaX..',
    '..XX..XXXX...',
  ],
  nyx: [
    '.....XXXX....',
    '...XXammXX...',
    '..XaaammmmX..',
    '.XammmmDDmmX.',
    '.XmmmDDXXXmmX',
    '.XmmDXWaXWaXX',
    '.XmDDXmmDDDX.',
    'XmmDDXTTTmX..',
    'XXXXXXmmXX...',
  ],
  volt: [
    '.....X..X....',
    '..X.XaXXWX.X.',
    '..XaWaaWaaXaX',
    '.XXWammWammX.',
    '.XmaammmmaaX.',
    '.XTTXXXXXXTX.',
    '.XmTXWWTTWX..',
    '..XXDDDSDDX..',
    '....XXXXXX...',
  ],
};
export function sprite(id: CharacterId, team: TeamSide, pose: Pose) {
  return bitmap(id + team + pose, 20, (ctx) => {
    const spec = CHARACTERS[id];
    const palette: Record<string, string> = {
      X: '#040818',
      D: '#192139',
      S: '#566783',
      L: '#9fb6d6',
      W: '#f5ffff',
      T: colors[team],
      m: spec.primaryColor,
      a: spec.accentColor,
      b: spec.secondaryColor,
    };
    const stamp = (x: number, y: number, rows: string[]) =>
      rows.forEach((row, j) => {
        for (let i = 0; i < row.length; i++)
          if (palette[row[i]]) {
            ctx.fillStyle = palette[row[i]];
            ctx.fillRect(x + i, y + j, 1, 1);
          }
      });
    const wind = pose === 'windup',
      punch = pose === 'attack',
      dash = pose === 'dodge';
    const stride = pose === 'run1' || dash,
      step = pose === 'run2';
    const dx = wind ? -2 : punch || dash || stride ? 1 : 0;
    const dy = wind || step ? 1 : dash ? 2 : 0;
    if (pose === 'down') {
      ctx.translate(20, 5);
      ctx.rotate(Math.PI / 2);
      ctx.translate(-1, 0);
    }
    const boot = ['.XXX.', 'XSDX.', 'XTTXX', 'XLLSX', 'XXXXX'];
    if (stride) {
      stamp(2, 14, ['XXXXX', 'XSTDX', 'XLTDX', 'XXX..']);
      stamp(13, 15, boot);
    } else {
      stamp(step ? 9 : 5, 15, boot);
      stamp(step ? 6 : 11, step ? 14 : 15, boot);
    }
    ctx.translate(dx, dy);
    if (id === 'kaze' || id === 'nyx') {
      stamp(0, stride ? 7 : 8, ['TTX.....', 'XTTXX...', '.XWTTXXX', '..XXTTTT', '.TTTTXXX', 'XXX.....']);
    }
    if (id === 'volt')
      for (const x of [1, 15])
        stamp(x, 3, ['.a..', 'aWa.', '.m..', 'XTX.', 'XaX.', 'XTX.', 'XDX.', 'XTX.', 'XDX.', 'XDX.']);
    stamp(5, 10, [
      '..XXXXXX..',
      '.XTTTTTTX.',
      'XWSTWWTaSX',
      'XSDDTmDDSX',
      '.XTTTTTTX.',
      '.XDSLLSDX.',
      '..XXXXXX..',
    ]);
    const fist =
      id === 'garo'
        ? ['.XXXX.', 'XaWWmX', 'XammSX', 'XTTTTX', 'XSLLSX', 'XSDDSX', '.XXXX.']
        : ['.XXX.', 'XWTTX', 'XSmDX', 'XDDX.', '.XX..'];
    stamp(wind ? 2 : stride ? 0 : 2, wind ? 8 : 11, fist);
    stamp(punch ? 14 : wind ? 10 : 13, punch ? 8 : wind ? 12 : 10, fist);
    stamp(4, 2, helmets[id]);
    if (id === 'pulse') stamp(4, 0, ['..aaaaaaaa..', 'aW........Wa', '..ammWmmma..']);
    if (id === 'nyx') {
      stamp(0, 12, ['....XX', '...XaX', '..XWX.', '.XWX..', 'XaX...', 'XX....']);
      stamp(14, punch ? 6 : 10, ['.....W', '....Wa', '...WaX', '..WaX.', '.WaX..', 'XTX...']);
    }
    if (id === 'terra')
      stamp(punch ? 12 : 11, 8, [
        '...XX...',
        '.XXWaXX.',
        'XaWTTamX',
        'XaTTTTmX',
        'XaTWWTmX',
        'XaTWWTmX',
        'XamTTmmX',
        '.XmTTmX.',
        '..XmmX..',
        '...XX...',
      ]);
  });
}

export function ballSprite(frame: number) {
  return bitmap('ball' + (frame % 4), 14, (ctx) => {
    const rows = [
      '....######....',
      '..##wwwwww##..',
      '.#aawwwwwwaa#.',
      '.#aawwwwwwaa#.',
      '#wwwawwwwawww#',
      '#wwww####wwww#',
      '#www######www#',
      '#www######www#',
      '#wwaw####waww#',
      '#aawwwaaww#aa#',
      '.#awwwaawwaa#.',
      '.#aaawwwaaa#.',
      '..##aaaaaa##..',
      '....######....',
    ];
    ctx.translate(7, 7);
    ctx.rotate(((frame % 4) * Math.PI) / 2);
    rows.forEach((row, y) =>
      Array.from(row).forEach((v, x) => {
        if (v === '.') return;
        ctx.fillStyle = v === '#' ? '#0b1535' : v === 'a' ? '#7deaff' : '#ffffff';
        ctx.fillRect(x - 7, y - 7, 1, 1);
      }),
    );
    ctx.fillStyle = '#27eaff';
    ctx.fillRect(-1, -1, 2, 2);
  });
}

export function drawPortrait(
  canvas: HTMLCanvasElement,
  id: CharacterId,
  team: TeamSide,
  pose: Pose = 'idle',
) {
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  if (team === 'B') {
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(sprite(id, team, pose), 0, 0, canvas.width, canvas.height);
  ctx.restore();
}
