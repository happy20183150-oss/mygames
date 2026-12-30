import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Compass, Maximize2, Minimize2, Route } from './pixelIcons';
import { TRAP_DEFS } from '../shared/config';
import type { GameState, GridPos } from '../shared/types';
import { P, U, pen, bar, box, corners, digit, frame, stamp, ditherRect, type Pen } from './pixel';
import { actor } from './pixelSprites';
import { barricade, core, facility, gate, terrain, torch, trap } from './art';
import { drawFx, progress, type RoomFxEvent } from './roomFx';
import { battleArt } from './battleArt';
import { gold, type UI } from './common';
import { canPlace, coords, facilityAt, tileAction, tileLabel, toolInfo, type Tool } from './tools';

export type Editor = UI & {
  fx: RoomFxEvent | null;
  paused: boolean;
  tool: Tool;
  choose: (tool: Tool) => void;
  selection: GridPos | null;
  select: (pos: GridPos) => void;
};

function draw(
  p: Pen,
  s: GameState,
  bg: ReturnType<typeof terrain>,
  path: GridPos[],
  tick: number,
  hover: GridPos | null,
  ui: Editor,
) {
  const map = s.dungeon,
    battle = s.phase === 'battle' ? s.battle : null;
  p.drawImage(bg.canvas, 0, 0);
  for (const [x, y] of bg.torches) torch(p, x, y, tick);
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i];
    for (let j = tick % 8; j < U; j += 8) {
      const x = a.x * U + 8 + (b.x - a.x) * j,
        y = a.y * U + 8 + (b.y - a.y) * j;
      box(p, P.b, x - 2, y - 2, 5, 5);
      box(p, P.g, x - 1, y - 1, 3, 3);
      box(p, P.y, x - 1, y - 1, 2);
    }
  }
  for (const row of map.tiles)
    for (const tile of row) {
      const { x, y, kind, trap: d } = tile;
      if (!d && (kind === 'floor' || kind === 'rock')) continue;
      p.save();
      p.translate(x * U, y * U);
      if (kind === 'entrance') gate(p, tick);
      if (kind === 'core') {
        core(p, tick);
        bar(p, s.coreHp, s.coreMaxHp, P.C);
      }
      if (kind === 'barricade') {
        barricade(p);
        bar(p, tile.barricadeHp ?? 0, tile.barricadeMaxHp ?? 1, P.g);
      }
      if (kind === 'facility') {
        const f = facilityAt(s, tile);
        if (f) {
          facility(p, f.type);
          bar(p, f.durability, f.maxDurability, P.G);
          box(p, P.k, 11, 0, 5, 7);
          digit(p, f.level, 12, 1);
        }
      }
      if (d) {
        trap(p, d.type);
        const r = battle?.trapRuntime[x + ',' + y];
        if (r?.activeFlash) ditherRect(p, P.y, 0, 0, 16, 16);
        if (d.durability <= 0) {
          ditherRect(p, tick % 2 ? P.r : P.R, 0, 0, 16, 16);
          stamp(p, 'ww...ww .ww.ww. ..www.. .ww.ww. ww...ww', 4, 5);
        } else if (r?.cooldown) bar(p, r.cooldown, TRAP_DEFS[d.type].cooldown, P.g, 1, 1);
        bar(p, d.durability, d.maxDurability, d.durability < 30 ? P.R : P.G);
      }
      p.restore();
    }
  if (battle) battleArt(p, battle);
  if (s.phase !== 'planning') return;
  const counts = new Map<string, number>();
  for (const a of s.staff) {
    const pos = a.assignment;
    if (pos.kind !== 'tile') continue;
    const id = coords(pos),
      count = (counts.get(id) ?? 0) + 1;
    counts.set(id, count);
    const x = pos.x * 16,
      y = pos.y * 16;
    if (count === 1) actor(p, a.role, x, y);
    else {
      box(p, P.k, x + 6, y, 10, 7);
      if (count >= 10) digit(p, 1, x + 7, y + 1);
      digit(p, count % 10, x + 12, y + 1);
    }
  }
  if (ui.selection) corners(p, P.g, ui.selection.x * U, ui.selection.y * U, 16, 16, 5, 2);
  if (!hover) return;
  const tile = map.tiles[hover.y]?.[hover.x];
  if (!tile) return;
  const valid = canPlace(s, tile, ui.tool),
    info = toolInfo(s, ui.tool);
  const color = ui.tool === 'inspect' ? P.w : valid ? P.G : P.R;
  const range = info.range;
  if (range)
    for (const row of map.tiles)
      for (const { x, y } of row) {
        if (Math.hypot(x - hover.x, y - hover.y) <= range)
          ditherRect(p, color, x * U, y * U, 15, 15, 5);
      }
  p.save();
  p.translate(hover.x * U, hover.y * U);
  const action = tileAction(s, tile, ui.tool);
  if (action?.type === 'PLACE_TRAP') trap(p, action.trapType);
  if (action?.type === 'BUILD_FACILITY') facility(p, action.facilityType);
  if (ui.tool === 'barricade') barricade(p);
  frame(p, color, 0, 0, U, U);
  p.restore();
}

export function DungeonCanvas(ui: Editor) {
  const { state: s, engine, tool, select, send, choose } = ui;
  const ref = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState<GridPos | null>(null);
  const [showPath, togglePath] = useState(true);
  const [large, expand] = useState(false);
  const current = useRef({ ui, hover, showPath });
  useLayoutEffect(() => {
    current.current = { ui, hover, showPath };
  });
  useLayoutEffect(() => {
    const canvas = ref.current!,
      p = pen(canvas);
    let frame = 0,
      last = performance.now(),
      revision: Editor | undefined,
      lastHover: GridPos | null = null,
      lastPose = -1,
      lastEffect = -1,
      layout = '',
      pathVisible = false,
      bg: ReturnType<typeof terrain>,
      path: GridPos[] = [];
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const paint = (now: number) => {
      const s = engine.getState();
      const { ui, hover, showPath } = current.current;
      const f = motion.matches ? 1 : progress(ui.fx, now);
      const pose = motion.matches ? 0 : Math.floor((now * 6) / 1000);
      const effect = Math.floor(f * 12);
      // Still step every battle frame. Idle rooms only need new sprite poses.
      if (
        lastPose !== pose ||
        lastEffect !== effect ||
        s.phase === 'battle' ||
        revision !== ui ||
        showPath !== pathVisible ||
        hover !== lastHover
      ) {
        lastPose = pose;
        lastEffect = effect;
        lastHover = hover;
        if (revision !== ui || showPath !== pathVisible) {
          pathVisible = showPath;
          const key = s.dungeon.tiles
            .map((row) =>
              row.map((t) => (t.kind === 'rock' ? 1 : t.kind === 'facility' ? 2 : 0)).join(''),
            )
            .join('/');
          if (layout !== key) {
            layout = key;
            bg = terrain(s.dungeon);
          }
          path = s.phase === 'planning' && showPath ? engine.getPreviewPath() : [];
          revision = ui;
        }
        draw(p, s, bg, path, pose, hover, ui);
        if (ui.fx && !motion.matches && s.phase === 'planning') drawFx(p, ui.fx, f);
      }
    };
    paint(performance.now());
    const tick = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      const live = engine.getState();
      if (!current.current.ui.paused && live.phase === 'battle' && live.battle?.speed)
        engine.stepBattle(dt);
      if (!current.current.ui.paused) paint(now);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [engine]);
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !e.defaultPrevented &&
        !e.repeat &&
        !document.querySelector('dialog[open]')
      ) {
        expand(false);
        choose('inspect');
      }
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [choose]);
  useEffect(() => {
    if (tool === 'inspect' || large) return;
    const canvas = ref.current;
    if (!canvas) return;
    const bounds = canvas.getBoundingClientRect();
    if (bounds.top < 0 || bounds.bottom > window.innerHeight) {
      canvas.closest('section')?.scrollIntoView({ block: 'nearest' });
    }
  }, [tool, large]);
  const { width, height, tiles } = s.dungeon;
  const pos = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(width - 1, Math.floor(((e.clientX - r.left) * width) / r.width))),
      y: Math.max(0, Math.min(height - 1, Math.floor(((e.clientY - r.top) * height) / r.height))),
    };
  };
  const click = (at: GridPos) => {
    if (s.phase !== 'planning') return;
    if (tool === 'inspect') expand(false);
    select(at);
    const a = tileAction(s, tiles[at.y][at.x], tool);
    if (a) {
      const result = send(a);
      if (result.ok && !ref.current?.matches(':focus-visible')) setHover(null);
      if (result.ok && a.type === 'ASSIGN_STAFF') choose('inspect');
    }
  };
  const h = hover && tiles[hover.y]?.[hover.x],
    info = toolInfo(s, tool),
    b = s.battle;
  return (
    <section className={'map panel' + (large ? ' enlarged' : '')}>
      <div className="map-head">
        <h2>
          <Compass />
          地下防衛図
        </h2>
        <span className="floor">{tool === 'inspect' ? 'B1F' : info.name}</span>
        <span className="spacer" />
        {s.phase === 'planning' ? (
          <button className="flat" aria-pressed={showPath} onClick={() => togglePath(!showPath)}>
            <Route />
            侵攻経路
          </button>
        ) : (
          b && (
            <b>
              撃破 {b.stats.defeated} / {b.stats.totalEnemies}　{Math.floor(b.elapsedSeconds)} 秒
            </b>
          )
        )}
        <button
          className="flat"
          aria-label={large ? '縮小' : '拡大'}
          onClick={() => expand(!large)}
        >
          {large ? <Minimize2 /> : <Maximize2 />}
        </button>
      </div>
      <div className="map-frame">
        <canvas
          data-testid="dungeon-canvas"
          width={256}
          height={160}
          ref={ref}
          aria-label="地下防衛図。方向キーで移動し、Enterで操作"
          tabIndex={0}
          style={{
            aspectRatio: width + '/' + height,
            cursor: tool === 'inspect' ? 'pointer' : 'crosshair',
          }}
          onPointerMove={(e) => {
            if (e.pointerType === 'touch') return;
            const a = pos(e);
            if (a.x !== hover?.x || a.y !== hover?.y) setHover(a);
          }}
          onPointerLeave={() => setHover(null)}
          onClick={(e) => click(pos(e))}
          onContextMenu={(e) => {
            e.preventDefault();
            choose('inspect');
          }}
          onKeyDown={(e) => {
            const a = hover ?? ui.selection ?? s.dungeon.entrance;
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              click(a);
            }
            if (!e.key.startsWith('Arrow')) return;
            e.preventDefault();
            setHover({
              x: Math.max(
                0,
                Math.min(
                  width - 1,
                  a.x + Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft'),
                ),
              ),
              y: Math.max(
                0,
                Math.min(
                  height - 1,
                  a.y + Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp'),
                ),
              ),
            });
          }}
        />
        {s.phase === 'planning' && h && (
          <div
            className={'ghost ' + (canPlace(s, h, tool) ? '' : 'invalid')}
            style={{
              left: Math.min(76, Math.max(24, ((h.x + 0.5) * 100) / width)) + '%',
              top: ((h.y < 2 ? h.y + 1.2 : h.y - 0.12) * 100) / height + '%',
              transform: h.y < 2 ? 'translateX(-50%)' : 'translate(-50%,-100%)',
            }}
          >
            {coords(h)}　{tool === 'inspect' ? tileLabel(s, h) : info.name}
            {!canPlace(s, h, tool) && ' ・ 不可'}
            {info.cost != null && (
              <div>
                {gold(info.cost)}　維持 {gold(info.upkeep ?? 0)}/日
              </div>
            )}
          </div>
        )}
      </div>
      <div className="map-key">
        <span>
          <i className="red" />
          侵入口
        </span>
        <span>
          <i className="blue" />
          蒼脈核
        </span>
        <span>
          <i className="mint" />
          防衛担当
        </span>
        <span>
          <i className="gold" />
          侵攻経路
        </span>
        <span className="spacer" />
        {width} × {height}
      </div>
    </section>
  );
}
