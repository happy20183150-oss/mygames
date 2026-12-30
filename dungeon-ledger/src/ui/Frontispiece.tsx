import { useRef, useLayoutEffect } from 'react';
import { P, box, stamp, ditherGlow, ditherRect, spark, type Pen, pen } from './pixel';
import { actor, book, chest, crystal, starCoin, sword } from './pixelSprites';
import { torch, block, timber, glimmer, wheel, banner, desk } from './roomSprites';

function tower(p: Pen, x: number, y: number, w: number, h: number, t: number) {
  box(p, P.k, x, y, w, h);
  box(p, P.d, x + 1, y + 1, w - 4, h - 2);
  box(p, P.n, x + w - 8, y, 8, h);
  box(p, P.s, x + 1, y, 3, h);
  for (let i = 0; i < w + 3; i += 5) box(p, P.k, x - 2 + i, y - 5, 3, 6);
  box(p, P.k, x - 2, y, w + 4, 5);
  box(p, P.l, x - 2, y, w + 4);
  box(p, P.s, x - 2, y + 1, w + 4);
  box(p, P.s, x, y + 6, w);
  for (let i = 0; i < 4; i++)
    box(p, P.s, x + 3 + ((i * 11) % Math.max(1, w - 9)), y + 7 + i * 6, 4);
  for (let i = 5; i < w - 3; i += 7) {
    box(p, P.k, x + i - 1, y + 11, 4, 7);
    box(p, (i + t) % 5 ? P.g : P.y, x + i, y + 12, 2, 4);
  }
}
function skyline(p: Pen, t: number) {
  box(p, P.n, 0, 0, 240, 100);
  box(p, P.c, 0, 24, 240, 65);
  ditherRect(p, P.c, 0, 11, 240, 13);
  box(p, P.t, 0, 49, 240, 40);
  ditherRect(p, P.t, 0, 35, 240, 14);
  for (let i = 0; i < 63; i++) {
    const x = (i * 137) % 240,
      y = (i * i * 7 + i * 31) % 43;
    if ((i + t) % 17 === 0) spark(p, x, y, P.w, 1);
    else box(p, i % 3 ? P.h : P.C, x, y);
  }
  ditherGlow(p, P.t, 163, 28, 24);
  for (let j = -13; j <= 13; j++) {
    const r = Math.floor(Math.sqrt(184 - j * j));
    box(p, P.w, 163 - r, 28 + j, 2 * r + 1);
  }
  for (let i = 0; i < 20; i++) {
    const x = (i * 37) % 237,
      y = 35 + ((i * 41) % 29);
    box(p, P.C, x, y, 9 + (i % 4) * 6);
    box(p, P.C, x + 5, y - 1, 6);
  }
  for (let i = 0; i < 240; i++) {
    const peak = Math.abs(((i + 12) % 63) - 31),
      top = 41 + Math.floor(peak * 0.92) + Math.floor((i % 5) / 3);
    box(p, P.c, i, top, 1, 93 - top);
    if (peak < 11) box(p, P.h, i, top, 1, Math.floor((11 - peak) / 2) + 1 + (i % 3));
    const ridge = 58 + Math.floor(Math.abs((i % 43) - 21) * 0.8);
    box(p, P.d, i, ridge, 1, 97 - ridge);
    if (i % 4 === 0)
      for (let j = 0; j < 4; j++) box(p, P.d, i - j, ridge - 6 + j * 2, j * 2 + 1, 2);
  }
  for (const [x, y, w] of [
    [84, 49, 19],
    [137, 48, 19],
    [97, 36, 17],
    [126, 34, 17],
    [108, 25, 24],
    [90, 60, 60],
    [77, 56, 18],
    [145, 55, 18],
  ])
    tower(p, x, y, w, 98 - y, t);
  box(p, P.k, 119, 5, 1, 20);
  box(p, P.g, 118, 4, 3, 2);
  box(p, P.R, 120, 7, 9, 8);
  box(p, P.r, 129, 8 + (t % 2), 7, 7);
  box(p, P.R, 134, 8 + (t % 2), 5, 3);
  stamp(p, crystal, 112, 34);
  banner(p, 92, 54);
  banner(p, 127, 54);
  box(p, P.k, 114, 69, 12, 25);
  box(p, P.k, 111, 73, 18, 20);
  box(p, P.c, 115, 72, 10, 20);
  box(p, P.c, 113, 75, 14, 20);
  ditherGlow(p, P.t, 120, 84, 8);
  for (let i = 0; i < 240; i++) {
    const y = 86 - Math.floor(Math.abs(i - 120) * 0.13) - Math.floor((i % 17) / 3);
    if (i < 112 || i > 128) box(p, P.k, i, y, 1, 102 - y);
  }
  for (let i = 0; i < 18; i++) {
    const x = 11 + Math.floor(i / 2) * 9;
    for (const dx of [x, 240 - x]) {
      const y = 68 + Math.floor(x * 0.15) - (i % 2) * 5;
      for (let j = 0; j < 6; j++) box(p, P.k, dx - j, y - 15 + j * 3, 2 * j + 1, 3);
    }
  }
}
function title(p: Pen, t: number) {
  box(p, P.k, 0, 0, 240, 180);
  skyline(p, t);
  for (const x of [0, 210]) {
    for (let j = 0; j < 10; j++) block(p, x, j * 17, 30, 18, P.d);
    for (let j = 0; j < 4; j++) block(p, x - 2, 42 + j * 32, 34, 8);
    torch(p, x + 15, 60, t);
    torch(p, x + 15, 124, t + 1);
  }
  for (let j = 0; j < 11; j++)
    for (const x of [0, 181 + j * 3]) block(p, x, j * 4 - 4, 59 - j * 3, 6, P.d);
  for (let j = 0; j < 6; j++)
    for (const x of [0, 207 - j * 8]) block(p, x, 148 + j * 6, 33 + j * 8, 8, P.d);
  for (const x of [35, 189]) {
    stamp(p, crystal, x, 150);
    glimmer(p, x + 7, 151, t);
  }
  for (let j = 0; j < 14; j++)
    box(p, j % 2 ? P.t : P.C, 36 + ((j * 17) % 168), 96 + ((j * 23 - (t % 6)) % 53));
}
function story(p: Pen, scene: number, t: number) {
  if (scene === 0) {
    skyline(p, t);
    torch(p, 76, 70, t);
    torch(p, 164, 70, t + 1);
    return;
  }
  box(p, P.k, 0, 0, 240, 96);
  for (let j = 0; j < 8; j++)
    for (let i = (-j % 2) * 12; i < 240; i += 24) block(p, i, j * 11, 25, 12, P.d);
  if (scene === 1) {
    block(p, 38, 8, 69, 78);
    block(p, 43, 12, 59, 70, P.d);
    stamp(p, wheel, 52, 21, 2);
    stamp(p, chest, 48, 54, 2);
    actor(p, 'artisan', 112, 27, 0, 3);
    desk(p, 107, 68, 106);
    stamp(p, book, 156, 44, 2);
    stamp(p, starCoin, 118, 61);
    glimmer(p, 57, 62, t);
  } else {
    banner(p, 49, 0);
    banner(p, 169, 0);
    box(p, P.k, 79, 0, 82, 96);
    ditherGlow(p, P.c, 120, 38, 37);
    stamp(p, crystal, 96, 12, 3);
    glimmer(p, 114, 28, t);
    for (let i = 0; i < 4; i++) timber(p, 78 - 5 * i, 60 + i * 9, 84 + i * 10, 10);
    actor(p, 'artisan', 147, 37, 0, 3);
    stamp(p, sword, 123, 54, 2);
    actor(p, 'defender', 52, 45, 0, 2);
  }
  torch(p, 21, 32, t);
  torch(p, 217, 32, t + 1);
}
function Illustration({ scene }: { scene?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const p = pen(ref.current!);
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let last = -1,
      frame = 0;
    const paint = (now: number) => {
      const tick = motion.matches ? 0 : Math.floor(now / 200);
      if (tick !== last) {
        if (scene === undefined) title(p, tick);
        else story(p, scene, tick);
        last = tick;
      }
      frame = requestAnimationFrame(paint);
    };
    paint(performance.now());
    return () => cancelAnimationFrame(frame);
  }, [scene]);
  return (
    <canvas
      className={scene === undefined ? 'cavern' : 'story-art'}
      ref={ref}
      width={240}
      height={scene === undefined ? 180 : 96}
      aria-hidden
    />
  );
}
export function Cavern() {
  return <Illustration />;
}
export function StoryArt({ scene }: { scene: number }) {
  return <Illustration scene={scene} />;
}
