import type { DungeonMap, FacilityType, TrapType } from '../shared/types';
import { P, box, frame, ditherRect, ditherGlow, stamp, pen, spark, type Pen } from './pixel';
import { crystal, anvil, crate, shield, flask } from './pixelSprites';
import { torch } from './roomSprites';

const rocks = [
  `
...sssssssss....
..sdddddddddss..
.sddnndddddddds.
.snddddddddddds.
.sdddddddddsddd.
.sdddddssddnddn.
.dddddndddnnddn.
sddddndddnnnddn.
sdddnnndnnndddn.
.ddnnnndnnndddn.
.nnndddddndddnn.
..ndddsdnnddnn..
..nddddnnnnnn...
...nnnnnnnn.....
................
................`,
  `
...ssss...ssss..
..sdddds.sdddds.
.sddddddnddddds.
.sddndddndnddds.
.ddnddddnnddddn.
.ndddddnndddnnn.
.ndddnn..nnnnn..
..nnn.sss..sss..
.sss.sddddsddds.
.sddndddddddddd.
.dddnnddddndddn.
.ddnddddddnddnn.
.ndndddddnnnnn..
.nnnnnnndnnnn...
................
................`,
];
export function terrain(map: DungeonMap) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const p = pen(canvas),
    torches: number[][] = [];
  box(p, P.k, 0, 0, 256, 160);
  for (const row of map.tiles)
    for (const a of row) {
      const x = a.x * 16,
        y = a.y * 16;
      const n = ((a.x + 1) * 131 + (a.y + 1) * 479 + a.x * a.y * 17) % 37;
      const open = (i: number, j: number) =>
        map.tiles[a.y + j]?.[a.x + i] && map.tiles[a.y + j][a.x + i].kind !== 'rock';
      if (a.kind === 'rock') {
        const edge = open(0, 1) || open(1, 0) || open(-1, 0) || open(0, -1);
        box(p, P.n, x, y, 15, 15);
        stamp(p, rocks[n % 2], x, y, 1, edge ? { s: P.l, d: P.s, n: P.d } : {});
        if (!edge && n % 5 === 1) ditherRect(p, P.k, x + 1, y + 1, 13, 12, 3);
        if (!edge && n % 9 === 2)
          stamp(
            p,
            '..s.... .hl..l. .ls.shs ..sdsl. lsd.dd. .d.....',
            x + 4,
            y + 4,
            1,
            n % 2 ? { h: P.t, l: P.c, s: P.d } : { h: P.a, l: P.m, s: P.b },
          );
        if (open(0, 1)) {
          box(p, P.k, x, y + 6, 16, 10);
          for (let i = 0; i < 2; i++) {
            box(p, P.s, x + 8 * i, y + 6, 7, 4);
            box(p, P.l, x + 8 * i, y + 6, 7);
            box(p, P.d, x + 8 * i, y + 11, 7, 5);
            box(p, P.s, x + 8 * i, y + 11, 7);
          }
          if (a.x % 4 === 1) torches.push([x + 7, y + 8]);
        }
        if (open(0, -1)) {
          box(p, P.l, x, y, 15);
          box(p, P.s, x, y + 1, 15, 2);
          for (let i = 0; i < 3; i++) box(p, P.s, x + 4 * i, y + 3, 2, 1 + ((n + 3 * i) % 6));
        }
      } else {
        box(p, P.s, x, y, 15, 15);
        for (let j = 0; j < 2; j++)
          for (let i = 0; i < 2; i++) {
            const X = x + i * 8,
              Y = y + j * 8;
            box(p, P.l, X, Y, 7, 7);
            box(p, P.h, X + 1, Y, 5);
            box(p, P.s, X + 3, Y + 3 + ((n + i) % 2), 2);
          }
        if (!open(0, -1)) ditherRect(p, P.d, x, y, 15, 4);
      }
    }
  return { canvas, torches };
}
export { torch };
export function gate(p: Pen, t: number) {
  stamp(
    p,
    `
....kkkkkkkk....
..kkhhhhhhhhkk..
.khllssssssllhk.
.khlskkkkkkslhk.
khllkRrRrRrkllhk
khskRrkRrkrRkshk
klskRrkRrkrRkssk
klskrrkrRkrRkssk
khskrrrrrrrrkshk
klskrrroorrrkssk
klskrroooorrkssk
khskroooyyorkshk
klskrooyyyorkssk
klskrooyyyorkssk
khskrrrrrrrrkshk
kkkkkkkkkkkkkkkk`,
    0,
    0,
  );
  stamp(p, 'y.... yy... yyy.. yyyy. yyy.. yy... y....', 5 + (t % 2), 7);
}
export function core(p: Pen, t: number) {
  ditherGlow(p, P.c, 8, 7, 14);
  stamp(p, crystal, 0, -1);
  spark(p, 5 + (t % 3), 5, P.w, 1 + (t % 2));
}
export function barricade(p: Pen) {
  stamp(
    p,
    `
..h....h....h..
.whl..whl..whl.
.gga..gga..gga.
.gma..gma..gma.
kgggggggggggggk
khlammhlammhlmk
kbbbbbbbbbbbbbk
.gma..gma..gma.
.gma..gma..gma.
kgggggggggggggk
khlammhlammhlmk
kbbbbbbbbbbbbbk
.amb..amb..amb.`,
    0,
    0,
  );
}
const tools: Record<FacilityType, string> = {
  core: crystal,
  warehouse: crate,
  workshop: anvil,
  barracks: shield,
  research_lab: flask,
  maintenance_bay: `
..........kkhk..
.........khhk...
........khhkk.hk
........khhhhhh.
.......kwhhhhhk.
......kwhhkkkk..
.....kwhhk......
....kwhhk.......
...kwhhk........
..kwhhk.........
.kwhhk..........
.khhk...........
..kk............`,
};
export function facility(p: Pen, id: FacilityType) {
  box(p, P.c, 0, 0, 16, 16);
  frame(p, P.t, 0, 0, 16, 16);
  stamp(p, tools[id], 0, id === 'workshop' ? 2 : -1);
}
const traps: Record<TrapType, string> = {
  spike_trap: `
.......k........
......kwk.......
..k...kwk...k...
.kwk..kwhk.kwk..
.kwhk.kwhk.kwhk.
.kwhkkkwhkkkwhk.
kwwhskwwhskwwhsk
kwlhskwlhskwlhsk
khhlskhhlskhhlsk
khllskhllskhllsk
kssssssssssssssk
kgmmmmmmmmmmmmgk
kkkkkkkkkkkkkkkk`,
  tar_pit: `
..kkkkkkkkkkkk..
.kgaaaaaaaaagak.
kagkkkkkkkkkkagk
kakkkkssskkkkkak
kakkksssskkVkkak
kakskkkkkkvkkkak
kakkkvvkkkkkkkak
kakkVvvkksskkkak
kakkvvkkskkkkkak
kakkkkkkkkkkkkak
kgaggggggggggagk
.kmmmmmmmmmmmmk.
..kkkkkkkkkkkk..`,
  dart_turret: `
......kkkk......
.....kgggak.....
....kghhhlak....
...kahsssslmk...
kkkklssssssskkkk
whhhhhhhhhhhhhhl
khhlsssggssslhhk
kkkklssssssskkkk
...kkhlssslkk...
..kgggaaaagggk..
.kmmmmmmmmmmmmk.
.kggggggggggggk.
.kkkkkkkkkkkkkk.`,
  flame_vent: `
......o.........
.....oo....o....
...o.oy...Ro....
..Rooyyo.Roo....
..RooyyooogoR...
.RoogyyyogygoR..
.RogyyyyyyggoR..
.RoogygygygooR..
kkRRoooooooRRkk.
khhhhhhhhhhhhlk.
ksrRosRoRosRrsk.
ksssssssssssssk.
kkkkkkkkkkkkkkk.`,
  shock_coil: `
......CCCC......
.....CwwwwC.....
......CwwC......
....kkkCCkkk....
...kttttttttk...
..kCwwwwwwCCtk..
...kkkvVVkkk....
..kCwwwwwwCCtk..
...kkkvVVkkk....
..kCwwwwwwCCtk..
...kkkvVVkkk....
..kllllllllllk..
.kssssssssssssk.`,
  aegis_node: shield,
};
export function trap(p: Pen, id: TrapType) {
  box(p, P.k, 0, 1, 16, 14);
  stamp(
    p,
    traps[id],
    0,
    id === 'aegis_node' ? -1 : 0,
    1,
    id === 'aegis_node' ? { t: P.v, c: P.V } : {},
  );
}
