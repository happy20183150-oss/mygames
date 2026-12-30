import { useEffect, useRef } from 'react';
import type { DropPreview, HatId, ThemeId, TierId } from '../../shared';
import { drawCritterIcon, drawRainbowStarIcon, fitCritter } from '../../render/critters';
import type { Ctx } from '../../render/draw-utils';
import { drawThemeAnimated, drawThemePreview, drawThemeStatic } from '../../render/themes';

// One shared requestAnimationFrame drives every little canvas and counter in the UI.
const subscribers = new Set<(now: number) => void>();
let raf = 0;

function pump(now: number): void {
  raf = requestAnimationFrame(pump);
  for (const fn of [...subscribers]) fn(now);
}

export function subscribeFrame(fn: (now: number) => void): () => void {
  subscribers.add(fn);
  if (subscribers.size === 1) raf = requestAnimationFrame(pump);
  return () => {
    subscribers.delete(fn);
    if (subscribers.size === 0) cancelAnimationFrame(raf);
  };
}

interface MiniCanvasProps {
  width: number;
  height: number;
  draw: (ctx: Ctx, w: number, h: number, timeSec: number) => void;
  className?: string;
  /** Frames per second; 0 paints once. */
  fps?: number;
}

/** Fixed logical size, crisp at any DPR; CSS may still scale it. */
export function MiniCanvas({ width, height, draw, className, fps = 30 }: MiniCanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const ratio = Math.min(3, Math.max(2, window.devicePixelRatio || 1));
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const paint = (now: number): void => {
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, width, height);
      drawRef.current(ctx, width, height, now / 1000);
    };
    paint(performance.now());
    if (fps === 0) return;
    let last = 0;
    return subscribeFrame((now) => {
      if (now - last < 1000 / fps - 4) return;
      last = now;
      paint(now);
    });
  }, [width, height, fps]);
  return (
    <canvas ref={ref} className={className} style={{ width, height }} aria-hidden="true" />
  );
}

interface CritterCanvasProps {
  tier: TierId;
  size: number;
  hatId?: HatId;
  silhouette?: boolean;
  className?: string;
}

export function CritterCanvas({ tier, size, hatId = 'none', silhouette = false, className }: CritterCanvasProps) {
  return (
    <MiniCanvas
      key={silhouette ? 'shadow' : 'live'}
      width={size}
      height={size}
      className={className}
      fps={silhouette ? 0 : 30}
      draw={(ctx, w, h, t) => {
        const fit = fitCritter(tier, hatId, size);
        ctx.save();
        ctx.translate(w / 2, h / 2 + fit.offsetY);
        drawCritterIcon(ctx, tier, fit.radius, hatId, t);
        ctx.restore();
        if (silhouette) {
          ctx.save();
          ctx.globalCompositeOperation = 'source-in';
          const g = ctx.createLinearGradient(0, 0, 0, h);
          g.addColorStop(0, '#EBD9F5');
          g.addColorStop(1, '#D9C0E8');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, w, h);
          ctx.restore();
        }
      }}
    />
  );
}

export function RainbowStarCanvas({ size, className }: { size: number; className?: string }) {
  return (
    <MiniCanvas
      width={size}
      height={size}
      className={className}
      draw={(ctx, w, h, t) => {
        ctx.save();
        ctx.translate(w / 2, h / 2);
        drawRainbowStarIcon(ctx, size * 0.34, t);
        ctx.restore();
      }}
    />
  );
}

export function DropCanvas({ drop, size, hatId }: { drop: DropPreview; size: number; hatId: HatId }) {
  if (drop.kind === 'rainbow_star') return <RainbowStarCanvas size={size} />;
  return <CritterCanvas tier={drop.tier} size={size} hatId={hatId} />;
}

export function ThemeCanvas({ themeId, width, height }: { themeId: ThemeId; width: number; height: number }) {
  return (
    <MiniCanvas
      width={width}
      height={height}
      fps={20}
      draw={(ctx, w, h, t) => {
        drawThemePreview(ctx, themeId, w, h, t);
        ctx.save();
        ctx.translate(w / 2, h - 24);
        drawCritterIcon(ctx, 0, 17, 'none', t);
        ctx.restore();
      }}
    />
  );
}

/** Full-stage painted world behind the jar and HUD. */
export function Backdrop({ themeId }: { themeId: ThemeId }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const still = document.createElement('canvas');
    const stillCtx = still.getContext('2d');
    let w = 0;
    let h = 0;
    let ratio = 1;
    const paint = (now: number): void => {
      if (w === 0 || h === 0) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(still, 0, 0);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawThemeAnimated(ctx, themeId, w, h, now / 1000);
    };
    const fit = (): void => {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      ratio = Math.min(2, window.devicePixelRatio || 1);
      still.width = canvas.width = Math.max(1, Math.round(w * ratio));
      still.height = canvas.height = Math.max(1, Math.round(h * ratio));
      if (stillCtx && w > 0 && h > 0) {
        stillCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
        drawThemeStatic(stillCtx, themeId, w, h);
      }
      paint(performance.now());
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(canvas);
    let last = 0;
    const stop = subscribeFrame((now) => {
      if (now - last < 38) return;
      last = now;
      paint(now);
    });
    return () => {
      stop();
      observer.disconnect();
    };
  }, [themeId]);
  return <canvas ref={ref} className="backdrop" aria-hidden="true" />;
}

/** Number that races up to its target instead of jumping. */
export function CountUp({ value, className }: { value: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(value);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const write = (): void => {
      el.textContent = Math.round(shown.current).toLocaleString();
    };
    if (value <= shown.current) {
      shown.current = value;
      write();
      return;
    }
    el.classList.remove('count-pop');
    void el.offsetWidth;
    el.classList.add('count-pop');
    let last = performance.now();
    const stop = subscribeFrame((now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      shown.current += (value - shown.current) * (1 - Math.exp(-dt * 11));
      if (value - shown.current < 0.6) {
        shown.current = value;
        stop();
      }
      write();
    });
    return stop;
  }, [value]);
  return (
    <span ref={ref} className={className}>
      {Math.round(shown.current).toLocaleString()}
    </span>
  );
}
