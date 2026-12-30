import { useEffect, useRef } from 'react';
import type { ActId, GameSnapshot, StageId } from '../shared';
import { STAGE_PALETTES, withAlpha } from '../render/palette';
import type { ActPalette } from '../render/palette';
import { ellipse, glow, makeCanvas, rrect, starPath } from '../render/draw';
import type { Ctx } from '../render/draw';

const FRAME_MS = 32;
const CORNER = 9;
/** Hero this close to the world's top-left corner stands behind the map, so it turns to glass. */
const UNDER_MAP = 90;

/** Tinted gingham card, baked once per stage, act and size. */
function bakeCard(pal: ActPalette, night: boolean, w: number, h: number, dpr: number): HTMLCanvasElement {
  const [canvas, c] = makeCanvas(w * dpr, h * dpr);
  c.scale(dpr, dpr);
  rrect(c, 0, 0, w, h, CORNER);
  c.clip();
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, night ? pal.floorCheck : pal.floorA);
  g.addColorStop(1, night ? pal.floorB : pal.floorCheck);
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  // Gingham hem
  const cell = 4;
  c.fillStyle = withAlpha(pal.ribbon, night ? 0.5 : 0.42);
  for (let y = 0; y * cell < h; y++) {
    for (let x = 0; x * cell < w; x++) {
      const hem = x === 0 || y === 0 || (x + 1) * cell >= w || (y + 1) * cell >= h;
      if (hem && (x + y) % 2 === 0) c.fillRect(x * cell, y * cell, cell, cell);
    }
  }
  return canvas;
}

function dot(c: Ctx, x: number, y: number, r: number, fill: string, rim: string, lw = 1): void {
  ellipse(c, x, y, r, r);
  c.fillStyle = fill;
  c.fill();
  c.lineWidth = lw;
  c.strokeStyle = rim;
  c.stroke();
}

function paintMap(c: Ctx, snap: Readonly<GameSnapshot>, w: number, h: number, night: boolean, t: number): void {
  const kx = w / snap.worldWidth;
  const ky = h / snap.worldHeight;
  const px = (x: number, pad: number): number => Math.max(pad, Math.min(w - pad, x * kx));
  const py = (y: number, pad: number): number => Math.max(pad, Math.min(h - pad, y * ky));
  const beat = 0.5 + 0.5 * Math.sin(t * 5);

  // Camera window
  const l = Math.max(1.5, (snap.camera.x - snap.viewportWidth / 2) * kx);
  const r = Math.min(w - 1.5, (snap.camera.x + snap.viewportWidth / 2) * kx);
  const top = Math.max(1.5, (snap.camera.y - snap.viewportHeight / 2) * ky);
  const b = Math.min(h - 1.5, (snap.camera.y + snap.viewportHeight / 2) * ky);
  if (r > l && b > top) {
    rrect(c, l, top, r - l, b - top, 4);
    c.fillStyle = night ? 'rgba(255,255,255,.16)' : 'rgba(255,255,255,.55)';
    c.fill();
    c.lineWidth = 1.3;
    c.strokeStyle = night ? 'rgba(255,255,255,.75)' : 'rgba(150,84,120,.6)';
    c.stroke();
  }

  // Quiet things first, so the ones worth chasing stay on top.
  c.fillStyle = night ? '#ff86ae' : '#e2487d';
  for (const e of snap.enemies) {
    if (e.hp <= 0 || e.isElite || e.kind === 'pinata_cake') continue;
    ellipse(c, px(e.x, 2), py(e.y, 2), 1.45, 1.45);
    c.fill();
  }
  for (const e of snap.enemies) {
    if (e.hp <= 0 || !e.isElite || e.kind === 'pinata_cake') continue;
    const x = px(e.x, 4);
    const y = py(e.y, 4);
    glow(c, x, y, 6.5, '#ffcf4a', 0.85);
    dot(c, x, y, 2.4, '#9a55ea', '#ffe58a', 1.1);
  }
  for (const q of snap.pickups) {
    if (q.kind !== 'chest') continue;
    const x = px(q.x, 5);
    const y = py(q.y, 5);
    const s = 2.7 + beat * 0.8;
    glow(c, x, y, 7.5, '#ffd34e', 0.55 + beat * 0.4);
    rrect(c, x - s, y - s * 0.85, s * 2, s * 1.7, 1.2);
    c.fillStyle = '#ffc531';
    c.fill();
    c.lineWidth = 1.1;
    c.strokeStyle = '#8a4b1c';
    c.stroke();
  }
  for (const e of snap.enemies) {
    if (e.hp <= 0 || e.kind !== 'pinata_cake') continue;
    const x = px(e.x, 5);
    const y = py(e.y, 5);
    glow(c, x, y, 8, '#fff06a', 0.8);
    starPath(c, x, y, 4.2 + beat * 0.9, 4, 0.42, t * 1.4);
    c.fillStyle = '#ffe23d';
    c.fill();
    c.lineWidth = 1;
    c.strokeStyle = '#a8620f';
    c.stroke();
  }
  if (snap.boss) {
    const x = px(snap.boss.x, 6);
    const y = py(snap.boss.y, 6);
    c.globalAlpha = 0.7 * (1 - ((t * 1.4) % 1));
    ellipse(c, x, y, 5 + ((t * 1.4) % 1) * 7, 5 + ((t * 1.4) % 1) * 7);
    c.lineWidth = 1.8;
    c.strokeStyle = '#ff2f6d';
    c.stroke();
    c.globalAlpha = 1;
    dot(c, x, y, 4.7 + beat * 0.6, '#f52f68', '#ffffff', 1.8);
  }

  // You
  const p = snap.player;
  c.save();
  c.translate(px(p.x, 6), py(p.y, 6));
  c.save();
  c.rotate(p.facingAngle);
  c.beginPath();
  c.moveTo(8, 0);
  c.lineTo(3, -3.7);
  c.lineTo(3, 3.7);
  c.closePath();
  c.lineJoin = 'round';
  c.lineWidth = 2;
  c.strokeStyle = '#ffffff';
  c.stroke();
  c.fillStyle = '#d61f74';
  c.fill();
  c.restore();
  ellipse(c, 0, 0, 5, 5);
  c.fillStyle = '#5c3348';
  c.fill();
  dot(c, 0, 0, 3.2, '#ff3f94', '#ffffff', 1.7);
  c.restore();
}

/** Live 3:4 candy-framed map of the whole field. Purely informative: never takes a touch. */
export function Minimap({ snap }: { snap: Readonly<GameSnapshot> }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const latest = useRef(snap);
  latest.current = snap;

  useEffect(() => {
    const box = boxRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!box || !canvas || !ctx) return;
    let raf = 0;
    let last = -FRAME_MS;
    let w = 0;
    let h = 0;
    let dpr = 0;
    let card: { stage: StageId; act: ActId; canvas: HTMLCanvasElement } | null = null;

    const fit = (): void => {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      card = null;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(canvas);

    const frame = (now: number): void => {
      raf = requestAnimationFrame(frame);
      if (now - last < FRAME_MS - 4 || !w || !h) return;
      last = now;
      const s = latest.current;
      const ratio = Math.min(3, window.devicePixelRatio || 1);
      if (ratio !== dpr || canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
        dpr = ratio;
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        card = null;
      }
      const act = Math.min(2, Math.round(s.actId + s.actBlend)) as ActId;
      const night = act === 2;
      if (!card || card.stage !== s.stageId || card.act !== act) {
        card = { stage: s.stageId, act, canvas: bakeCard(STAGE_PALETTES[s.stageId][act], night, w, h, dpr) };
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(card.canvas, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      paintMap(ctx, s, w, h, night, now / 1000);
      box.classList.toggle('is-glass', s.player.x < UNDER_MAP && s.player.y < UNDER_MAP);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, []);

  return (
    <div ref={boxRef} className="minimap" data-testid="minimap" role="img" aria-label="ミニマップ">
      <canvas ref={canvasRef} aria-hidden="true" />
    </div>
  );
}
