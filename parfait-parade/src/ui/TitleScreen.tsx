import { useEffect, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Lock, Trophy, Volume2, VolumeX } from 'lucide-react';
import type { GameEngineAPI, SaveData, StageId } from '../shared';
import { CHARACTERS, STAGES, WEAPON_BY_ID } from '../shared';
import { CandyButton, CoinAmount, claimableCount } from './common';
import type { PlaySound } from './common';
import { SpriteIcon } from './SpriteIcon';

export type SheetId = 'atelier' | 'encyclopedia' | 'missions';

const LINE_1 = [...'ふわもこ★'];
const LINE_2 = [...'パフェパレード！'];
const TINTS = ['pink', 'peach', 'mint', 'sky', 'gold'] as const;

interface Glyph {
  ch: string;
  x: number;
  y: number;
  size: number;
  fill: string;
  rot: number;
}

const GLYPHS: Glyph[] = [
  ...LINE_1.map((ch, i) => ({
    ch, x: 63 + i * 58, y: 60 + Math.abs(i - 2) * 4.4, size: ch === '★' ? 54 : 58, fill: `url(#logo-${TINTS[i]})`, rot: (i - 2) * 3.2,
  })),
  ...LINE_2.map((ch, i) => ({
    ch, x: 30 + i * 43.2, y: 119 + (i - 3.5) ** 2 * 0.62, size: 45, fill: 'url(#logo-berry)', rot: (i - 3.5) * 1.8,
  })),
];

const GRADIENTS: Array<[string, string, string]> = [
  ['pink', '#ffe3ee', '#ff78a9'], ['peach', '#fff1dc', '#ffac5f'], ['mint', '#e8fff4', '#5fd3a4'],
  ['sky', '#e8f8ff', '#62bdf6'], ['gold', '#fffbd2', '#ffb930'], ['berry', '#fff6fa', '#ff6ba2'],
];

/** Lettering is stacked in full-line layers so no outline ever covers its neighbour. */
function Logo() {
  const layers = [
    { key: 'halo', stroke: '#ffffff', width: 19, dy: 0, fill: '#ffffff' },
    { key: 'base', stroke: '#c94f83', width: 11, dy: 4, fill: '#c94f83' },
    { key: 'ink', stroke: '#5c3348', width: 9.4, dy: 0, fill: '#5c3348' },
    { key: 'face', stroke: 'none', width: 0, dy: 0, fill: null },
  ];
  return (
    <h1 className="logo">
      <span className="sr-only">ふわもこ★パフェパレード！</span>
      <svg viewBox="0 0 360 156" aria-hidden="true">
        <defs>
          {GRADIENTS.map(([id, a, b]) => (
            <linearGradient key={id} id={`logo-${id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0.12" stopColor={a} />
              <stop offset="0.9" stopColor={b} />
            </linearGradient>
          ))}
        </defs>
        {layers.map((l) => (
          <g key={l.key} strokeLinejoin="round" stroke={l.stroke} strokeWidth={l.width}>
            {GLYPHS.map((g, i) => (
              <g key={i} className="logo-glyph" style={{ animationDelay: `${i * -0.19}s` }}>
                <text
                  x={g.x} y={g.y + l.dy} fontSize={g.size} fontWeight={900} textAnchor="middle"
                  fill={l.fill ?? g.fill} transform={`rotate(${g.rot} ${g.x} ${g.y})`}
                >
                  {g.ch}
                </text>
              </g>
            ))}
          </g>
        ))}
      </svg>
    </h1>
  );
}

function StageSelector({ save, onPick }: { save: Readonly<SaveData>; onPick: (id: StageId) => void }) {
  return (
    <div className="stages" role="group" aria-label="ステージ選択" data-testid="stage-selector">
      {STAGES.map((s) => {
        const selected = save.selectedStage === s.id;
        const cleared = save.clearedStages.includes(s.id);
        return (
          <button
            key={s.id} type="button" className={`stage-pill${selected ? ' is-selected' : ''}`} data-testid={`stage-${s.id}`}
            style={{ '--stage': s.primaryColor, '--stage-deep': s.accentColor } as React.CSSProperties}
            aria-pressed={selected} aria-label={`${s.name} むずかしさ${s.difficulty}${cleared ? ' クリアずみ' : ''}`}
            onClick={() => onPick(s.id)}
          >
            <span className="stage-top">
              <SpriteIcon sprite={{ type: 'stage', id: s.id }} size={21} />
              <span className="stage-stars">{'★'.repeat(s.difficulty)}</span>
            </span>
            <span className="stage-name">{s.shortName}</span>
            {cleared && <span className="stage-crown" data-testid={`stage-crown-${s.id}`}>👑</span>}
          </button>
        );
      })}
    </div>
  );
}

interface TitleScreenProps {
  engine: GameEngineAPI;
  save: Readonly<SaveData>;
  play: PlaySound;
  onOpen: (sheet: SheetId) => void;
}

export function TitleScreen({ engine, save, play, onOpen }: TitleScreenProps) {
  const [index, setIndex] = useState(() => Math.max(0, CHARACTERS.findIndex((c) => c.id === save.selectedCharacter)));
  const [shake, setShake] = useState(0);
  const swipe = useRef<number | null>(null);
  const char = CHARACTERS[index];
  const unlocked = save.unlockedCharacters.includes(char.id);
  const selected = save.selectedCharacter === char.id;
  const affordable = save.coins >= char.unlockCost;
  const claimable = claimableCount(save);

  useEffect(() => {
    if (!shake) return;
    const id = window.setTimeout(() => setShake(0), 420);
    return () => window.clearTimeout(id);
  }, [shake]);

  const browse = (next: number): void => {
    const i = (next + CHARACTERS.length) % CHARACTERS.length;
    if (i === index) return;
    setIndex(i);
    play('boop');
    // Friends you already own join the parade as soon as you land on them.
    if (save.unlockedCharacters.includes(CHARACTERS[i].id)) engine.selectCharacter(CHARACTERS[i].id);
  };

  const unlock = (): void => {
    if (engine.unlockCharacter(char.id)) {
      engine.selectCharacter(char.id);
      play('jackpot1');
    } else {
      play('deny');
      setShake((n) => n + 1);
    }
  };

  return (
    <div className="title" data-testid="title-screen">
      <div className="title-top">
        <span className="pill" data-testid="title-coins"><CoinAmount value={save.coins} /></span>
        <span className="pill pill-best">
          <Trophy size={15} strokeWidth={2.8} aria-hidden="true" />
          <span className="sr-only">ベストスコア</span>
          <b>{save.bestScore.toLocaleString('ja-JP')}</b>
        </span>
        <button
          type="button" className="round-btn round-sm" data-testid="mute-button"
          aria-label={save.soundMuted ? '音をオンにする' : '音をオフにする'} aria-pressed={save.soundMuted}
          onClick={() => { engine.toggleMute(); play('boop'); }}
        >
          {save.soundMuted ? <VolumeX size={20} strokeWidth={2.8} /> : <Volume2 size={20} strokeWidth={2.8} />}
        </button>
      </div>

      <Logo />
      <div className="title-gap" />

      <section
        className="char-card" aria-label="キャラクター選択"
        onPointerDown={(e) => { swipe.current = e.clientX; }}
        onPointerUp={(e) => {
          const from = swipe.current;
          swipe.current = null;
          if (from === null) return;
          const d = e.clientX - from;
          if (Math.abs(d) > 44) browse(index + (d < 0 ? 1 : -1));
        }}
        onPointerCancel={() => { swipe.current = null; }}
      >
        <button type="button" className="char-arrow" onClick={() => browse(index - 1)} aria-label="前のキャラクター">
          <ChevronLeft size={22} strokeWidth={3.6} />
        </button>
        <div className="char-main" key={char.id}>
          <div className={`char-portrait${unlocked ? '' : ' is-locked'}`} style={{ background: `radial-gradient(circle at 38% 28%, #fff 8%, ${char.secondaryColor} 45%, ${char.primaryColor})` }}>
            <SpriteIcon sprite={{ type: 'character', id: char.id }} size={92} animate label={char.name} />
            {!unlocked && <span className="char-lock"><Lock size={15} strokeWidth={3.2} /></span>}
          </div>
          <div className="char-info">
            <p className="char-title">{char.title}</p>
            <h2>
              {char.name}
              {selected && <span className="badge-selected"><Check size={12} strokeWidth={4.4} />えらび中</span>}
            </h2>
            <p className="char-desc">{char.description}</p>
            {unlocked ? (
              <p className="char-weapon">
                <SpriteIcon sprite={{ type: 'weapon', id: char.starterWeapon }} size={23} />
                {WEAPON_BY_ID[char.starterWeapon].name}
              </p>
            ) : (
              <CandyButton
                tone={affordable ? 'lemon' : 'cream'} size="sm" className={shake ? 'is-shaking' : ''}
                onClick={unlock} data-testid="unlock-button"
              >
                <CoinAmount value={char.unlockCost} size={18} />
                {affordable ? 'なかまにする' : `あと${char.unlockCost - save.coins}まい`}
              </CandyButton>
            )}
          </div>
        </div>
        <button type="button" className="char-arrow" onClick={() => browse(index + 1)} aria-label="次のキャラクター">
          <ChevronRight size={22} strokeWidth={3.6} />
        </button>
        <div className="char-dots">
          {CHARACTERS.map((c, i) => (
            <button
              key={c.id} type="button" onClick={() => browse(i)} aria-label={c.name} aria-current={i === index}
              className={`char-dot${i === index ? ' on' : ''}`} style={{ '--dot': c.primaryColor } as React.CSSProperties}
            />
          ))}
        </div>
      </section>

      <StageSelector
        save={save}
        onPick={(id) => {
          play('boop');
          engine.selectStage(id);
        }}
      />

      <button
        type="button" className="cta" data-testid="start-button"
        onClick={() => { play('start'); engine.startRun(save.selectedCharacter, save.selectedStage); }}
      >
        <span>✨ パレード出発！</span>
      </button>

      <nav className="dock" aria-label="メニュー">
        <CandyButton tone="cream" onClick={() => { play('boop'); onOpen('atelier'); }} data-testid="open-atelier">
          <SpriteIcon sprite={{ type: 'weapon', id: 'pudding_bomb' }} size={30} />アトリエ
        </CandyButton>
        <CandyButton tone="cream" onClick={() => { play('boop'); onOpen('encyclopedia'); }} data-testid="open-encyclopedia">
          <SpriteIcon sprite={{ type: 'enemy', id: 'donut' }} size={30} />ずかん
        </CandyButton>
        <CandyButton tone="cream" onClick={() => { play('boop'); onOpen('missions'); }} data-testid="open-missions">
          <SpriteIcon sprite={{ type: 'pickup', id: 'chest' }} size={30} />ミッション
          {claimable > 0 && <span className="dot-badge" data-testid="missions-badge">{claimable}<span className="sr-only">件受け取れます</span></span>}
        </CandyButton>
      </nav>
    </div>
  );
}
