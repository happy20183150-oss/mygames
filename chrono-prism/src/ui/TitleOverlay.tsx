import { ChevronRight, CircleHelp, Eye, SlidersHorizontal } from 'lucide-react';
import type { AppController, UIState } from '../shared/contracts';
import { ALL_CHANNELS, formatKeyCode } from '../shared/constants';
import { TEST_IDS } from '../shared/testids';
import type { InputChannel } from '../shared/types';
import { GlyphText } from './components/primitives';

const STRIP: ReadonlyArray<{ label: string; channels: InputChannel[] }> = [
  { label: 'RAIL', channels: ['railL'] },
  { label: 'LANE', channels: ['lane0', 'lane1'] },
  { label: 'SLAM', channels: ['slam'] },
  { label: 'LANE', channels: ['lane2', 'lane3'] },
  { label: 'RAIL', channels: ['railR'] },
];

export function TitleOverlay({ controller, state }: { controller: AppController; state: UIState }) {
  const charts = state.tracks.reduce((n, t) => n + Object.keys(t.charts).length, 0);
  // showcase the final track: the boss song when the catalogue is ordered by difficulty
  const boss = state.tracks[state.tracks.length - 1]?.track.id;
  return (
    <main className="title" data-testid={TEST_IDS.titleOverlay}>
      <div className="title__main">
        <h1 className="logo">
          <span className="sr-only">CHRONO PRISM // OVERDRIVE</span>
          <GlyphText text="CHRONO" stroke={4.5} gap={20} className="logo__chrono" />
          <span className="logo__prism">
            <GlyphText text="PRISM" stroke={11} gap={24} className="logo__ghost logo__ghost--a" fill="var(--p)" />
            <GlyphText text="PRISM" stroke={11} gap={24} className="logo__ghost logo__ghost--b" fill="var(--s)" />
            <GlyphText text="PRISM" stroke={11} gap={24} className="logo__face" />
          </span>
          <GlyphText text="// OVERDRIVE" stroke={5} gap={22} className="logo__sub" fill="var(--a)" />
        </h1>
        <p className="title__tagline">光の結晶を、叩き割れ。<br />{state.tracks.length}曲{charts}譜面、入門から人間の限界まで。</p>
        <nav className="title__menu" aria-label="メインメニュー">
          <button type="button" className="btn btn--primary btn--xl" onClick={() => controller.goToSelect()} data-testid={TEST_IDS.titleEnterBtn}>
            ENTER TERMINAL <ChevronRight size={22} />
          </button>
          <button
            type="button" className="btn btn--xl" data-testid={TEST_IDS.titleDemoBtn}
            onClick={() => controller.startGame({ trackId: boss, difficulty: 'singularity', autoplay: true })}
          >
            <Eye size={18} /> WATCH SINGULARITY
          </button>
          <div className="title__minor">
            <button type="button" className="btn btn--ghost" onClick={() => controller.openHelp()} data-testid={TEST_IDS.titleHelpBtn}>
              <CircleHelp size={16} /> HOW TO PLAY
            </button>
            <button type="button" className="btn btn--ghost" onClick={() => controller.openSettings()} data-testid={TEST_IDS.titleSettingsBtn}>
              <SlidersHorizontal size={16} /> SETTINGS &amp; CALIBRATE
            </button>
          </div>
        </nav>
      </div>
      <footer className="title__strip" aria-label={`操作キー: ${ALL_CHANNELS.map((c) => formatKeyCode(state.settings.keyBindings[c])).join(' ')}`}>
        {STRIP.map((g, i) => (
          <div key={i} className="strip-group">
            <div className="strip-group__keys">
              {g.channels.map((c) => <kbd key={c} data-ch={c}>{formatKeyCode(state.settings.keyBindings[c])}</kbd>)}
            </div>
            <span>{g.label}</span>
          </div>
        ))}
      </footer>
    </main>
  );
}
