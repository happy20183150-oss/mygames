import { P, box, frame, ditherRect, ditherGlow, stamp, spark, type Pen } from './pixel';
import { shield, crystal } from './pixelSprites';

export const fire = [
  `
......o.....
.....oR.....
..R..ogR..o.
..oR.ogo.Ro.
.RogRoyoRoR.
.Roogyggggo.
RogygyyyogoR
RogygyyyggoR
.RogyyyygoR.
..RRgooooR..`,
  `
....o.......
....oo...R..
.R..og...o..
.oR.ogR.Ro..
.ooRoyoRgo..
RogooygggoR.
RogggyygoooR
RogygyyygooR
.RoyyyyggoR.
..RooooooR..`,
];
export const wheel = `
.......kkkkkk.......
.....kkgyyyygkk.....
...kkgyaggaaaygkk...
..kgyaakkggkkmagyk..
..kgaakkkggkkkmaak..
.kygkkgakggkagkkgyk.
.kgakkgakggkagkkagk.
kyakkkkaggggakkkkagk
kgakkkkgyyyygkkkkagk
kygggggygmmgygggggyk
kygaaaaygmmgyaaaagyk
kgakkkkgyyyygkkkkagk
kaakkmkaggggakmkkagk
.kgakagakggkagakagk.
.kagkkmakggkamkkgak.
..kgamkkkggkkkmagk..
..kagmakmggmkamagk..
...kkagaaaaaagakk...
.....kkaaaaaakk.....
.......kkkkkk.......`;
export const scales = `
...........kk...........
..........kyyk..........
..........kggk..........
..kkkkkkkkkyykkkkkkkkk..
.kgggggggggyygggggggggk.
..kkgkkkkkkggkkkkkkgkk..
...a.a.....gg.....a.a...
...a.a.....gg.....a.a...
..a...a....gg....a...a..
..a...a....gg....a...a..
.a.....a...gg...a.....a.
.a.....a...gg...a.....a.
kyyyyyyyk..gg..kyyyyyyyk
.kgggggk...gg...kgggggk.
..kaaak...kggk...kaaak..
.........kgyygk.........
........kkgaagkk........
......kkgggyygggkk......
......kaaaaaaaaaak......
......kkkkkkkkkkkk......`;
export const scope = `
.................kkkk...
...............kkgggCk..
.............kkgggaaCk..
...........kkgggaabbCk..
.........kkgggaabbkkk...
.......kkgggaabbkk......
.....kkgggaabbkk........
...kkgggaabbkk..........
.kkgggaabbkkk...........
.kgaabbkkgggk...........
.kabbkk.kgkak...........
..kk...kakkkak..........
......kak.a.kak.........
......kak.a.kak.........
.....kak..a..kak........
.....kak..a..kak........
....kak...a...kak.......
....kak...a...kak.......
...kak....a....kak......
...kk..........kk.......`;
export const poster = `
wwwwwwwwwwwwwwww
wRggggggggggggRw
wggggggggggggggw
wwwwwwwwwwwwwwww
wwwwwsssssswwwww
wwwwsllllllswwww
wwwwsllllllswwww
wwwsssssssssswww
wwwwskhkkhkswwww
wwwwwskkkkswwwww
wwwwllssssllwwww
wwwsllsggsllswww
wwwsssssssssswww
wwwwwwwwwwwwwwww
wwbbbbbbbbbbwwww
wwwbbbbbbwwwRRww
wwwwwwwwwwwRoRww
whhhwwwwwwwwRrww`;
export function timber(p: Pen, x: number, y: number, w: number, h: number) {
  box(p, P.b, x, y, w, h);
  frame(p, P.k, x, y, w, h);
  box(p, P.a, x + 1, y + 1, w - 2);
  box(p, P.m, x + 1, y + 2, w - 2, Math.max(1, h - 4));
  for (let i = 3; i < w - 5; i += 11) box(p, P.b, x + i, y + Math.min(h - 2, 3 + (i % 3)), 4);
  for (const u of [x + 2, x + w - 4]) {
    box(p, P.k, u, y + 2, 2, 2);
    box(p, P.h, u, y + 2);
  }
}
export function block(p: Pen, x: number, y: number, w: number, h: number, col = P.s) {
  box(p, col, x, y, w, h);
  frame(p, P.k, x, y, w, h);
  box(p, P.l, x + 1, y + 1, w - 2);
  box(p, P.d, x + 1, y + h - 2, w - 2);
  box(p, P.h, x + 2, y + 1, 3);
  box(p, P.d, x + w - 3, y + h - 3, 2);
}
export function torch(p: Pen, x: number, y: number, t: number) {
  ditherGlow(p, P.b, x, y, 14);
  ditherGlow(p, P.m, x, y, 9);
  stamp(p, 'kkkkkkk kggaagk .kmmmk. ..kak.. ..kmk.. ..kbk.. ..kkk..', x - 3, y + 3);
  stamp(p, fire[t % 2], x - 6, y - 6);
  box(p, P.g, x + (t % 3) - 2, y - 7 - (t % 4));
  box(p, P.o, x + 3, y - 10 + (t % 3));
}
export function hearth(p: Pen, x: number, y: number, t: number) {
  box(p, P.k, x, y, 62, 52);
  for (let i = 0; i < 4; i++) for (const u of [x, x + 51]) block(p, u, y + 9 + i * 10, 11, 11);
  for (let j = 0; j < 5; j++) block(p, x + j * 12, y, 13, 12);
  for (let j = 0; j < 3; j++) block(p, x + j * 20, y + 45, 21, 8);
  box(p, P.r, x + 11, y + 13, 40, 31);
  ditherRect(p, P.k, x + 11, y + 13, 40, 14);
  for (let i = 0; i < 3; i++)
    stamp(p, fire[(i + t) % 2], x + 11 + i * 8, y + 23 + (i === 1 ? -4 : 1), 2);
  for (let i = 0; i < 5; i++) {
    box(p, P.k, x + 13 + i * 8, y + 37, 2, 8);
    box(p, P.l, x + 13 + i * 8, y + 37, 1, 6);
  }
  box(p, P.k, x + 12, y + 40, 38, 2);
  box(p, P.g, x + 13, y + 40, 36);
  for (let i = 0; i < 6; i++) box(p, P.g, x + 14 + i * 5, y + 27 - ((i * 3 + t) % 13));
}
export function board(p: Pen, x: number, y: number, market = false) {
  box(p, P.b, x, y, 56, 42);
  frame(p, P.k, x, y, 56, 42);
  for (let i = 0; i < 4; i++) timber(p, x + 1, y + 1 + 10 * i, 54, 11);
  for (let i = 0; i < 3; i++) {
    const X = x + 5 + 16 * i,
      Y = y + 5 + [3, 0, 6][i];
    box(p, P.k, X + 1, Y + 2, 14, 23);
    box(p, i === 1 ? P.y : P.w, X, Y, 14, 23);
    box(p, P.R, X + 6, Y + 1, 2, 2);
    for (let j = 0; j < 4; j++) box(p, P.m, X + 2, Y + 5 + j * 3, 10 - ((i + j) % 4));
    if (market) {
      for (let j = 0; j < 4; j++)
        box(p, i === 1 ? P.R : P.e, X + 2 + j * 3, Y + 20 - (i === 1 ? 4 - j : j), 2, 2);
    } else box(p, P.R, X + 8, Y + 17, 4, 4);
  }
}
export function desk(p: Pen, x: number, y: number, w: number) {
  for (const u of [x + 3, x + w - 10]) timber(p, u, y + 4, 8, 23);
  timber(p, x + 4, y + 7, w - 8, 12);
  timber(p, x, y, w, 8);
  for (let i = 0; i < 2; i++) {
    const X = x + 8 + i * Math.floor((w - 15) / 2);
    frame(p, P.b, X, y + 9, Math.floor((w - 15) / 2), 8);
    box(p, P.g, X + w / 5, y + 11, 4, 2);
  }
}
export function banner(p: Pen, x: number, y: number, blue = false) {
  for (let j = 0; j < 22; j++) {
    const h = 38 + Math.min(j, 21 - j);
    const c =
      j === 1 || j === 20
        ? P.g
        : [0, 4, 5, 16, 17, 21].includes(j)
          ? blue
            ? P.c
            : P.r
          : blue
            ? P.t
            : P.R;
    box(p, P.k, x + j, y, 1, h + 1);
    box(p, c, x + j, y, 1, h);
    box(p, P.g, x + j, y + h - 3, 1, 2);
  }
  stamp(p, blue ? crystal : shield, x + 3, y + 13);
  timber(p, x - 3, y - 2, 28, 5);
}
export function vista(
  p: Pen,
  x: number,
  y: number,
  w: number,
  h: number,
  t: number,
  night = false,
) {
  box(p, night ? P.v : P.t, x, y, w, h);
  ditherRect(p, night ? P.n : P.c, x, y, w, 10);
  for (let i = 0; i < 14; i++)
    box(p, night ? P.V : P.C, x + ((i * 17) % (w - 8)), y + 5 + ((i * 31) % 18), night ? 1 : 7);
  stamp(
    p,
    '...yyyy... .yyyyyyyy. yyyyyyyyyy yyyyyyyyyy yyyyyyyyyy yyyyyyyyyy .yyyyyyyy. ...yyyy...',
    x + 10,
    y + 11,
    1,
    night ? { y: P.w } : {},
  );
  for (let i = 0; i < w; i++) {
    const top = Math.floor(h * 0.34) + Math.floor(Math.abs(((i + 9) % 36) - 18) * 0.86);
    box(p, night ? P.d : P.c, x + i, y + top, 1, h - top);
    if (top < h * 0.48) box(p, night ? P.l : P.C, x + i, y + top, 1, 1 + ((i * 7) % 3));
    const ridge = Math.floor(h * 0.64) + Math.floor(Math.abs((i % 25) - 12) * 0.5);
    box(p, night ? P.n : P.f, x + i, y + ridge, 1, h - ridge);
  }
  const X = x + Math.floor(w * 0.63),
    Y = y + Math.floor(h * 0.31);
  box(p, P.s, X, Y, 13, y + h - Y);
  box(p, P.d, X + 9, Y, 4, y + h - Y);
  box(p, P.k, X - 2, Y, 17, 3);
  for (let i = 0; i < 4; i++) box(p, P.d, X - 2 + i * 5, Y - 3, 3, 4);
  for (let i = 0; i < 2; i++) box(p, P.y, X + 2 + i * 6, Y + 6, 2, 4);
  box(p, P.k, X + 6, Y - 13, 1, 13);
  box(p, P.R, X + 7, Y - 13, 8, 5);
  box(p, P.r, X + 15, Y - 12 + (t % 2), 4, 4);
  box(p, P.k, x, y + h - 5, w, 5);
  for (let i = 0; i < w - 4; i += 6) box(p, P.k, x + i, y + h - 8, 4, 3);
}
export function arch(p: Pen, x: number, y: number, w: number, h: number, t: number, night = false) {
  block(p, x - 5, y - 5, w + 10, h + 10);
  vista(p, x, y, w, h, t, night);
  for (let j = 0; j < 11; j++) {
    const len = 13 - j - Math.floor(j / 3);
    for (const u of [x, x + w - len]) box(p, P.s, u, y + j, len);
    box(p, P.k, x + len, y + j);
    box(p, P.k, x + w - len - 1, y + j);
  }
  for (let j = 13; j < h; j += 10) for (const u of [x - 6, x + w - 1]) block(p, u, y + j, 7, 11);
  timber(p, x - 8, y + h, w + 16, 6);
}
export function glimmer(p: Pen, x: number, y: number, t: number) {
  if (t % 4 === 0) spark(p, x, y, P.y, 3);
  else if (t % 4 === 1) spark(p, x, y, P.w, 1);
}
