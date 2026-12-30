import type { GameState } from '../shared/types';
import {
  P,
  box,
  frame,
  ditherRect,
  ditherGlow,
  line,
  stamp,
  digit,
  spark,
  type Pen,
} from './pixel';
import {
  actor,
  book,
  chest,
  anvil,
  crate,
  barrel,
  sword,
  shield,
  items,
  crystal,
  flask,
  starCoin,
} from './pixelSprites';
import {
  timber,
  block,
  board,
  banner,
  arch,
  hearth,
  desk,
  torch,
  scales,
  scope,
  poster,
  wheel,
  glimmer,
} from './roomSprites';
import { bedPosition, staffPosition, shelfPosition } from './roomFx';

export type Interior = 'vault' | 'workshop' | 'market' | 'quarters' | 'farm' | 'shop';
export type Hotspot = {
  id: string;
  page: string;
  x: number;
  y: number;
  w: number;
  h: number;
  focus?: string;
  name?: string;
};
function spot(
  id: string,
  page: string,
  x: number,
  y: number,
  w: number,
  h: number,
  focus?: string,
  name?: string,
): Hotspot {
  return { id, page, x, y, w, h, focus, name };
}
export function landmarks(room: Interior, s: GameState): Hotspot[] {
  switch (room) {
    case 'vault':
      return [
        spot('treasury', '金庫・見込み', 10, 23, 94, 122),
        spot('ledger', '日次帳簿', 111, 85, 119, 65),
        spot('goals', '目標', 163, 26, 61, 48),
      ];
    case 'workshop':
      return [
        spot('storage', '戦利品蔵', 131, 28, 98, 116),
        spot('bench', '作業台', 10, 30, 114, 119),
      ];
    case 'market':
      return [
        spot('normal', '表市場', 73, 64, 91, 84),
        spot('black', '裏取引', 9, 29, 56, 87),
        spot('board', '相場板', 169, 26, 61, 48),
        spot('materials', '資材屋', 166, 81, 66, 67),
      ];
    case 'quarters':
      return [
        spot('roster', '在籍人材', 80, 29, 71, 56),
        spot('recruit', '雇入れ', 10, 24, 57, 67),
        spot('research', '施設・研究', 157, 27, 75, 67),
        ...s.staff.map((a, i) => {
          const { x, y } = staffPosition(i, s.staff.length);
          return spot('staff-' + a.id, '在籍人材', x - 16, y - 16, 32, 32, a.id, a.name);
        }),
      ];
    case 'farm':
      return [
        ...Array.from({ length: 6 }, (_, i) => {
          const { x, y } = bedPosition(i);
          return spot('plot-' + i, '区画', x - 33, y - 19, 66, 38, String(i), '区画 ' + (i + 1));
        }),
        spot('breed', '品種改良', 15, 17, 84, 62),
        spot('ledger', '収支', 143, 17, 84, 62),
      ];
    case 'shop':
      return [
        spot('floor', '店頭・出品', 94, 24, 92, 120),
        spot('craft', '商品開発', 8, 100, 83, 53),
        spot('location', '立地・収支', 9, 16, 82, 81),
      ];
  }
}

function wall(p: Pen, room: Interior, night: boolean) {
  const floor = room === 'farm' ? 65 : room === 'quarters' ? 86 : 109;
  box(p, P.k, 0, 0, 240, 180);
  for (let j = 0; j < floor; j += 10)
    for (let i = -((j / 10) % 2) * 12; i < 240; i += 24) {
      const variant = (i * 23 + 31 * j) % 19;
      box(p, night ? P.n : variant > 11 ? P.s : P.d, i + 1, j + 1, 23, 9);
      box(p, night ? P.d : variant > 11 ? P.l : P.s, i + 1, j + 1, 22);
      box(p, P.n, i + 2, j + 9, 22);
      box(p, P.n, i + 4 + (variant % 6), j + 5, 3);
      box(p, P.n, i + 6 + (variant % 6), j + 6);
    }
  for (let j = floor; j < 169; j += 11)
    for (let i = -((j - floor) % 2) * 15; i < 240; i += 30) {
      const n = (j * 37 + i * 7) % 23;
      box(p, night ? P.n : room === 'farm' ? P.f : P.d, i, j, 29, 10);
      box(p, night ? P.d : room === 'farm' ? P.e : P.s, i + 1, j, 27);
      box(p, P.n, i + 1, j + 9, 28);
      box(p, P.n, i + n, j + 6, 4);
      if (n > 15) ditherRect(p, P.n, i + 2, j + 1, 7, 4);
    }
  for (const x of [0, 229]) {
    for (let i = 0; i < floor; i += 13) block(p, x, i, 11, 14);
    block(p, x - 3, floor - 6, 17, 9);
  }
  timber(p, 0, 6, 240, 9);
  for (let j = 0; j < 8; j++)
    for (const x of [11, 207]) box(p, P.b, x + (x === 11 ? 0 : j * 2), 15 + j * 2, 22 - 2 * j, 2);
  for (const x of [0, 231]) ditherRect(p, P.k, x, 0, 9, 167);
  ditherRect(p, P.k, 0, 0, 240, 5);
  ditherRect(p, P.k, 0, 159, 240, 10);
}
function carpet(p: Pen, x: number, y: number, w: number, h: number, blue = false) {
  box(p, P.k, x - 1, y - 1, w + 2, h + 2);
  box(p, blue ? P.c : P.r, x, y, w, h);
  frame(p, P.a, x + 2, y + 2, w - 4, h - 4);
  for (let i = 5; i < w - 4; i += 6)
    for (const v of [y + 5, y + h - 6]) spark(p, x + i, v, blue ? P.t : P.R, 1);
}
function vault(p: Pen, s: GameState, t: number) {
  carpet(p, 24, 112, 180, 42);
  for (const x of [19, 118]) torch(p, x, 42, t);
  banner(p, 132, 17);
  board(p, 166, 29);
  block(p, 28, 25, 75, 87);
  block(p, 31, 28, 69, 82, P.d);
  for (let j = 0; j < 2; j++) for (const x of [34, 86]) block(p, x, 41 + 39 * j, 12, 9);
  for (let j = 0; j < 8; j++) for (const x of [35, 94]) box(p, P.h, x, 33 + j * 10, 2, 2);
  for (let j = 0; j < 4; j++) box(p, P.s, 47 + j * 10, 30, 7, 78);
  stamp(p, wheel, 46, 48, 2);
  glimmer(p, 56, 53, t);
  stamp(p, chest, 33, 100, 2);
  for (let i = 0; i < Math.min(12, Math.max(1, s.cash / 60)); i++)
    stamp(p, starCoin, 20 + ((i * 29) % 74), 131 + ((i * 19) % 10));
  glimmer(p, 42, 114, t + 2);
  actor(p, 'clerk', 122, 84, 0, 2);
  desk(p, 113, 121, 113);
  stamp(p, book, 153, 96, 2);
  stamp(p, '...ww ..wh. .wh.. wh... a.... a....', 205, 100, 2);
  box(p, P.k, 198, 114, 10, 7);
  box(p, P.t, 199, 115, 7, 2);
}
function workshop(p: Pen, s: GameState, t: number) {
  box(p, P.d, 36, 0, 48, 57);
  for (let j = 0; j < 5; j++) block(p, 34, j * 10, 52, 11);
  ditherGlow(p, P.r, 60, 78, 50);
  hearth(p, 29, 43, t);
  torch(p, 116, 39, t);
  banner(p, 133, 18, true);
  for (let i = 0; i < 9; i++) timber(p, 157 + 7 * i, 34, 8, 71);
  for (const y of [32, 63, 100]) timber(p, 154, y, 70, 6);
  for (let i = 0; i < 3; i++) stamp(p, sword, 153 + i * 20, 37, 2);
  stamp(p, shield, 173, 65, 2);
  s.inventory.slice(0, 4).forEach((it, i) => stamp(p, items[it.category], 145 + 18 * i, 87));
  stamp(p, crate, 141, 102, 2);
  stamp(p, crate, 168, 113, 2);
  stamp(p, barrel, 195, 109, 2);
  stamp(p, barrel, 15, 108, 2);
  actor(p, 'artisan', 79, 95, 0, 2);
  timber(p, 52, 133, 39, 11);
  stamp(p, anvil, 55, 113, 2);
  const hit = t % 4 === 0;
  stamp(
    p,
    hit
      ? 'kkkkkkk. khhhlsk. klllsakk kssssmaa kkkkkkk.'
      : '...kkkkk ..kwhhsk ..kllssk ..kssssk ...kmkkk ...kmk.. ..kak... ..kak... .kak....',
    hit ? 68 : 86,
    hit ? 104 : 88,
    2,
  );
  if (hit || s.workshopJobs.length)
    for (let i = 0; i < 6; i++)
      spark(p, 55 + ((13 * i + 7 * t) % 26), 94 + ((i * 9 + t * 7) % 18), i % 2 ? P.y : P.o, 1);
}
function market(p: Pen, night: boolean, t: number) {
  arch(p, 79, 23, 78, 74, t, night);
  board(p, 172, 29, true);
  block(p, 13, 32, 48, 79);
  box(p, P.k, 18, 38, 38, 74);
  for (let j = 0; j < 6; j++) {
    box(p, P.s, 18, 38 + j * 2, 12 - j * 2, 2);
    box(p, P.s, 44 + j * 2, 38 + j * 2, 12 - j * 2, 2);
  }
  ditherGlow(p, P.v, 36, 83, 18);
  actor(p, 'broker', 21, 79, 0, 2);
  spark(p, 28, 70, P.V, 1 + (t % 2));
  torch(p, 66, 52, t);
  carpet(p, 71, 113, 93, 40, true);
  actor(p, 'merchant', 85, 85, 0, 2);
  desk(p, 75, 118, 87);
  stamp(p, scales, 112, 79, 2);
  for (let i = 0; i < 4; i++) stamp(p, starCoin, 84 + 6 * i, 111 - (i % 2) * 3);
  stamp(p, crate, 177, 88, 2);
  stamp(p, crate, 168, 115, 2);
  stamp(p, barrel, 199, 111, 2);
  if (night) {
    ditherRect(p, P.n, 61, 0, 179, 160, 4);
    ditherGlow(p, P.v, 37, 92, 30);
    actor(p, 'broker', 21, 79, 0, 2);
    glimmer(p, 30, 92, t);
  } else glimmer(p, 137, 82, t);
}
function quarters(p: Pen, s: GameState, t: number) {
  for (let j = 0; j < 6; j++) timber(p, 15 + 8 * j, 26, 9, 62);
  for (const y of [29, 73]) timber(p, 14, y, 51, 6);
  stamp(p, poster, 23, 35, 2);
  box(p, P.g, 55, 64, 4, 5);
  torch(p, 72, 44, t);
  hearth(p, 85, 32, t);
  banner(p, 105, -13);
  arch(p, 167, 22, 52, 40, t, true);
  desk(p, 158, 69, 71);
  box(p, P.t, 164, 62, 27, 12);
  frame(p, P.C, 166, 64, 23, 8);
  line(p, P.w, 167, 71, 180, 64);
  line(p, P.w, 180, 64, 188, 71);
  stamp(p, scope, 181, 31, 2);
  glimmer(p, 220, 38, t);
  carpet(p, 13, 94, 214, 70);
  for (let j = 0; j < s.staff.length; j++) {
    const { x, y } = staffPosition(j, s.staff.length);
    box(p, P.k, x - 12, y + 13, 24, 4);
    actor(p, s.staff[j].role, x - 16, y - 16, 0, 2);
  }
}
function farm(p: Pen, s: GameState, t: number) {
  for (let i = 0; i < 16; i++) {
    const x = 12 + 14 * i,
      len = 6 + ((i * 17) % 20);
    box(p, P.f, x, 4, 2, len);
    for (let j = 0; j < len; j += 5) box(p, j % 2 ? P.e : P.f, x - 2 + (j % 2) * 3, 6 + j, 3, 3);
    const drip = (t + i * 3) % 13;
    if (drip < 6) box(p, P.C, x, 5 + len + 5 * drip, 1, 2);
  }
  arch(p, 107, 21, 26, 39, t, true);
  ditherGlow(p, P.c, 57, 41, 31);
  desk(p, 17, 52, 80);
  stamp(p, crystal, 40, 18, 2);
  stamp(p, flask, 22, 37);
  stamp(p, flask, 72, 36);
  glimmer(p, 51, 25, t);
  board(p, 161, 20);
  stamp(p, barrel, 146, 44, 2);
  stamp(p, barrel, 185, 46, 2);
  for (let i = 0; i < 6; i++) {
    const { x, y } = bedPosition(i);
    const plot = s.farm.plots[i];
    block(p, x - 32, y - 13, 64, 30);
    box(p, plot ? P.b : P.d, x - 28, y - 10, 56, 19);
    for (let j = 0; j < 5; j++) {
      block(p, x - 32 + j * 13, y + 9, 12, 8);
      box(p, plot ? P.m : P.s, x - 24 + j * 11, y - 9, 3, 17);
    }
    if (!plot) {
      ditherRect(p, P.n, x - 28, y - 10, 56, 19);
      stamp(p, '..hhh.. .h...h. .h...h. ggggggg gagkgag gagkgag aaaaaaa', x - 7, y - 7, 2);
    } else if (plot.cropType) {
      const stage = plot.readyToHarvest ? 2 : plot.daysGrown * 2 >= plot.daysRequired ? 1 : 0;
      for (let j = 0; j < 4; j++) {
        const X = x - 23 + j * 13,
          Y = y + 2 + (j % 2) * 4;
        stamp(
          p,
          [
            '.GG... ..e.G. ...e.. ...f..',
            '....GG. .G.Ge.. .eee... ..f.GG. ..ee... ..f....',
            '..ooo.. .oyyoo. oooyooo .ooooo. ...e..G GG.e.Ge .Geeee. ..ee... ...f...',
          ][stage],
          X,
          Y - 3 * stage - 3,
          1,
          plot.cropType === 'azure_bloom'
            ? { o: P.t, y: P.C }
            : plot.cropType === 'shadow_moss'
              ? { o: P.e, y: P.G }
              : {},
        );
        if (stage > 0) glimmer(p, X + 2, Y - 11, t + j);
      }
    }
    box(p, P.k, x - 27, y + 8, 9, 9);
    digit(p, i + 1, x - 24, y + 10);
  }
  for (let i = 0; i < 15; i++)
    box(p, i % 2 ? P.G : P.C, (i * 43 + (t % 4)) % 239, 24 + ((i * 29 - (t % 6)) % 49));
}
function shop(p: Pen, s: GameState, t: number) {
  const { isOpen, listings, locationId } = s.shop;
  arch(p, 17, 27, 66, 63, t, locationId === 'black_alley');
  p.save();
  p.beginPath();
  p.rect(17, 43, 66, 46);
  p.clip();
  for (let i = 0; i < 2; i++)
    actor(
      p,
      locationId === 'military_road' ? 'defender' : i ? 'merchant' : 'farmer',
      1 + ((t * 3 + 47 * i) % 84),
      72,
      t % 2,
    );
  p.restore();
  for (const x of [38, 61]) box(p, P.b, x, 28, 2, 62);
  box(p, P.b, 17, 62, 66, 2);
  for (const x of [30, 58]) box(p, P.g, x, 8, 2, 18);
  timber(p, 23, 23, 44, 26);
  stamp(p, shield, 37, 28);
  glimmer(p, 40, 29, t);
  desk(p, 10, 122, 77);
  stamp(p, crate, 11, 108, 2);
  stamp(p, flask, 46, 107);
  stamp(p, anvil, 64, 111);
  for (const x of [96, 177]) timber(p, x, 26, 8, 88);
  for (const y of [26, 54, 80, 106]) timber(p, 95, y, 91, 6);
  for (let i = 0; i < 12; i++) {
    const { x, y } = shelfPosition(i);
    const item = listings[i];
    if (item || i % 3 === 0)
      stamp(p, item ? items[item.category] : i % 2 ? sword : flask, x - 8, y - 8);
  }
  if (!isOpen) {
    for (let i = 0; i < 6; i++) timber(p, 96, 26 + 9 * i, 89, 10);
    box(p, P.k, 128, 55, 26, 18);
    stamp(p, '..hhh.. .h...h. .h...h. ggggggg gagkgag gagkgag aaaaaaa', 134, 57, 2);
  }
  desk(p, 95, 116, 91);
  stamp(p, book, 123, 102);
  torch(p, 209, 43, t);
  banner(p, 198, 65, true);
  stamp(p, barrel, 195, 116, 2);
}
export function interior(p: Pen, room: Interior, s: GameState, t: number, night: boolean) {
  wall(p, room, night);
  switch (room) {
    case 'vault':
      vault(p, s, t);
      break;
    case 'workshop':
      workshop(p, s, t);
      break;
    case 'market':
      market(p, night, t);
      break;
    case 'quarters':
      quarters(p, s, t);
      break;
    case 'farm':
      farm(p, s, t);
      break;
    case 'shop':
      shop(p, s, t);
      break;
  }
  for (let i = 0; i < 9; i++)
    box(p, night ? P.V : P.l, 12 + i * 25, 20 + ((i * 37 + Math.floor(t / 2)) % 126));
}
