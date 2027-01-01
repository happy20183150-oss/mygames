import { useEffect, useRef, useState } from 'react';
import { ChevronRight, ChevronsRight, FileUp, Play, Radio, RotateCcw, Shield, X } from 'lucide-react';
import { CAREER_SAVE_VERSION, CAREER_STORAGE_KEY } from '../shared/careerApi';
import type { CareerActionResult, CareerState } from '../shared/careerTypes';
import { money, phaseLabel } from './careerCommon';

interface TitleProps {
  canResume: boolean;
  onResume: () => void;
  onContinue: (json: string) => CareerActionResult;
  onNew: () => void;
  onQuickStart: () => void;
  onSandbox: () => void;
}

function readPreview() {
  try {
    const json = window.localStorage.getItem(CAREER_STORAGE_KEY);
    if (!json) return;
    const save: CareerState = JSON.parse(json);
    const club = save.clubs?.[save.userClubId];
    if (
      save.saveVersion !== CAREER_SAVE_VERSION ||
      typeof save.userClubId !== 'string' ||
      typeof club?.name !== 'string' ||
      !club.name.trim() ||
      !Number.isFinite(club.cash) ||
      !Number.isInteger(save.season) ||
      !Number.isInteger(save.round)
    )
      return;
    const phase = phaseLabel(save);
    if (typeof phase !== 'string') return;
    return { json, label: `${club.name} ・ Season ${save.season} ${phase} ・ ${money(club.cash)}` };
  } catch {
    // Storage may be unavailable, or contain a partial or malformed save.
    return;
  }
}

function StadiumMotes() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const motes = Array.from({ length: 54 }, (_, i) => ({
      x: Math.random(),
      y: Math.random(),
      size: 0.5 + Math.random() * 1.4,
      color: i % 3 ? '#7df6ff' : '#ffca6f',
    }));
    let frame = 0;
    let width = 0;
    let height = 0;
    function paint(time: number) {
      if (!ctx) return;
      ctx.clearRect(0, 0, width, height);
      const seconds = time / 1000;
      for (const { x, y, size, color } of motes) {
        const distance = seconds * size * 11;
        ctx.globalAlpha = 0.42 + Math.sin(seconds * size + x * 50) * 0.32;
        ctx.shadowBlur = 6;
        ctx.shadowColor = ctx.fillStyle = color;
        ctx.beginPath();
        ctx.ellipse(
          (x * width + distance * 0.65) % width,
          height - ((y * height + distance) % height),
          size * 0.65,
          size * 1.8,
          0.72,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
      if (!motion.matches) frame = requestAnimationFrame(paint);
    }
    function resize() {
      cancelAnimationFrame(frame);
      const ratio = Math.min(devicePixelRatio, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
      paint(0);
    }
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    motion.addEventListener('change', resize);
    return () => {
      observer.disconnect();
      motion.removeEventListener('change', resize);
      cancelAnimationFrame(frame);
    };
  }, []);
  return <canvas ref={ref} className="stadium-motes" aria-hidden="true" />;
}

function StrikeLogo() {
  return (
    <h1 className="strike-logo">
      <span>STRIKE CLASH</span>
      <svg viewBox="0 0 485 186" aria-hidden="true">
        <defs>
          <linearGradient id="strike-ice" x2="0" y2="1">
            <stop stopColor="#fff" />
            <stop offset=".58" stopColor="#f3fcff" />
            <stop offset="1" stopColor="#b3d8ec" />
          </linearGradient>
          <linearGradient id="clash-blue" x2="0" y2="1">
            <stop stopColor="#a6ffff" />
            <stop offset=".35" stopColor="#31efff" />
            <stop offset="1" stopColor="#00a9ed" />
          </linearGradient>
          <path id="strike-s" d="M12 0H66V17H21V28H55L66 39V62L54 74H0V57H45V45H11L0 34V12Z" />
        </defs>
        <g transform="translate(43 12) skewX(-13)" fillRule="evenodd">
          <g transform="scale(.935 1)" fill="url(#strike-ice)">
            <use href="#strike-s" />
            <path d="M70 0H134V18H113V74H91V18H70Z" />
            <path d="M138 0H192L204 12V39L192 50L208 74H182L168 51H159V74H138ZM159 17V34H183V17Z" />
            <path d="M211 0H233V74H211Z" />
            <path d="M239 0H260V29L283 0H309L279 36L308 74H281L260 44V74H239Z" />
            <path d="M311 0H395L386 17H332V28H372L363 45H332V57H365L356 74H311Z" />
          </g>
          <g transform="translate(0 80) scale(1.07 1.08)" fill="url(#clash-blue)">
            <path d="M12 0H65V18H22V56H65V74H12L0 62V12Z" />
            <path d="M70 0H92V56H125L120 74H70Z" />
            <path d="M125 74L143 0H185L202 74H180L177 60H150L147 74ZM154 43H173L167 17H160Z" />
            <use href="#strike-s" x="206" />
            <path d="M278 0H299V28H321V0H342V74H321V46H299V74H278Z" />
          </g>
        </g>
        <path fill="#ffcf58" d="M427 3L485 3L426 68H469L364 185L404 94H361Z" />
        <path fill="#fff7c8" d="M431 9H471L381 86Z" />
        <path fill="#ff9427" d="M414 88L459 73L378 163Z" />
      </svg>
    </h1>
  );
}

export function TitleScreen({ canResume, onResume, onContinue, onNew, onQuickStart, onSandbox }: TitleProps) {
  const [preview, setPreview] = useState(readPreview);
  const dialog = useRef<HTMLDialogElement>(null);
  const [json, setJson] = useState('');
  const [error, setError] = useState('');
  const [importError, setImportError] = useState('');
  useEffect(() => {
    const refresh = () => setPreview(readPreview());
    // A player can return to the title during the existing 150 ms autosave debounce.
    const timer = canResume ? window.setTimeout(refresh, 200) : undefined;
    window.addEventListener('storage', refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('storage', refresh);
    };
  }, [canResume]);

  function load(data: string) {
    const result = onContinue(data);
    if (!result.ok) {
      if (dialog.current?.open) setImportError(result.message);
      else setError(result.message);
    }
  }

  return (
    <main className="cinema title-screen" data-testid="title-screen">
      <img className="cinema-art" src="./art/title-hero.png" alt="" />
      <StadiumMotes />
      <div className="title-content">
        <div className="title-badge">4v4 ・ FLY PASS ・ DIRECT VOLLEY</div>
        <StrikeLogo />
        <div className="title-sub">格闘サッカーeスポーツ チーム経営シミュレーション</div>
        <div className="title-menu">
          {canResume && (
            <button className="menu-action" data-testid="title-resume-btn" onClick={onResume}>
              <RotateCcw size={19} /> 現在のクラブへ戻る <ChevronRight />
            </button>
          )}
          {preview && (
            <button
              className="menu-action luminous"
              data-testid="title-continue-btn"
              onClick={() => load(preview.json)}
            >
              <Play fill="currentColor" size={19} />
              <span>
                つづきから<span className="save-preview">{preview.label}</span>
              </span>
              <ChevronRight />
            </button>
          )}
          <button
            className={'menu-action' + (preview ? '' : ' luminous')}
            data-testid="title-new-btn"
            onClick={onNew}
          >
            <Shield size={21} /> はじめから <ChevronRight />
          </button>
          <button
            className="menu-action quick-start"
            data-testid="title-quick-start-btn"
            onClick={onQuickStart}
          >
            <ChevronsRight size={20} /> 序章をスキップしてすぐ始める
          </button>
          {preview && <div className="overwrite-hint">すぐ始めると現在のセーブを上書きします。</div>}
          <div className="title-tools">
            <button data-testid="title-sandbox-btn" onClick={onSandbox}>
              <Radio size={17} /> 観戦・サンドボックスラボ
            </button>
            <button
              data-testid="title-import-btn"
              onClick={() => {
                setError('');
                dialog.current?.showModal();
              }}
            >
              <FileUp size={16} /> JSON読込
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
        </div>
      </div>
      <dialog
        className="cinema-glass import-dialog"
        ref={dialog}
        aria-label="JSON読込"
        onClose={() => setImportError('')}
      >
        <div className="spread">
          <h2>
            <FileUp /> JSON読込
          </h2>
          <button aria-label="閉じる" onClick={() => dialog.current?.close()}>
            <X size={18} />
          </button>
        </div>
        <p>読み込むと現在のセーブを上書きします。</p>
        <textarea
          aria-label="セーブJSON"
          placeholder="セーブデータ（JSON）を貼り付け"
          value={json}
          onChange={(e) => {
            setImportError('');
            setJson(e.target.value);
          }}
        />
        {importError && <p role="alert">{importError}</p>}
        <button className="luminous" disabled={!json.trim()} onClick={() => load(json)}>
          JSONを読み込む <ChevronRight size={18} />
        </button>
      </dialog>
    </main>
  );
}
