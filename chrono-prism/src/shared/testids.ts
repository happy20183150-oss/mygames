import type { DifficultyId } from './types';

export const TEST_IDS = {
  // Stage / Canvas
  canvasHost: 'game-canvas-host',
  gameCanvas: 'game-canvas',

  // Title screen
  titleOverlay: 'title-overlay',
  titleEnterBtn: 'title-enter-btn',
  titleDemoBtn: 'title-demo-btn',
  titleHelpBtn: 'title-help-btn',
  titleSettingsBtn: 'title-settings-btn',

  // Song select
  selectOverlay: 'select-overlay',
  selectBackBtn: 'select-back-btn',
  selectSettingsBtn: 'select-settings-btn',
  trackCard: (trackId: string) => `track-card-${trackId}`,
  diffBtn: (difficulty: DifficultyId) => `diff-btn-${difficulty}`,
  selectLevelBadge: 'select-level-badge',
  selectNpsValue: 'select-nps-value',
  selectAutoplayToggle: 'select-autoplay-toggle',
  selectNoFailToggle: 'select-nofail-toggle',
  selectLaunchBtn: 'select-launch-btn',

  // Gameplay HUD
  hudOverlay: 'hud-overlay',
  hudScore: 'hud-score',
  hudCombo: 'hud-combo',
  hudAccuracy: 'hud-accuracy',
  hudGrade: 'hud-grade',
  hudJudgment: 'hud-judgment',
  hudTimingBar: 'hud-timing-bar',
  hudHealth: 'hud-health',
  hudOverdrive: 'hud-overdrive',
  hudSection: 'hud-section',
  hudPauseBtn: 'hud-pause-btn',
  hudKeycap: (channel: string) => `hud-keycap-${channel}`,

  // Pause overlay
  pauseOverlay: 'pause-overlay',
  pauseResumeBtn: 'pause-resume-btn',
  pauseRestartBtn: 'pause-restart-btn',
  pauseSettingsBtn: 'pause-settings-btn',
  pauseQuitBtn: 'pause-quit-btn',

  // Settings / Calibration modal
  settingsModal: 'settings-modal',
  settingsCloseBtn: 'settings-close-btn',
  settingsHiSpeed: 'settings-hispeed',
  settingsOffset: 'settings-offset',
  settingsMusicVol: 'settings-music-vol',
  settingsHitsoundVol: 'settings-hitsound-vol',
  settingsCameraFx: (mode: string) => `settings-camerafx-${mode}`,
  calibStartBtn: 'calib-start-btn',
  calibTapBtn: 'calib-tap-btn',
  calibApplyBtn: 'calib-apply-btn',
  settingsResetKeysBtn: 'settings-reset-keys-btn',

  // Help modal
  helpModal: 'help-modal',
  helpCloseBtn: 'help-close-btn',

  // Result overlay
  resultOverlay: 'result-overlay',
  resultGrade: 'result-grade',
  resultScore: 'result-score',
  resultAccuracy: 'result-accuracy',
  resultMaxCombo: 'result-max-combo',
  resultExportCardBtn: 'result-export-card-btn',
  resultCopyPostBtn: 'result-copy-post-btn',
  resultRetryBtn: 'result-retry-btn',
  resultBackSelectBtn: 'result-back-select-btn',
  resultToast: 'result-toast',
} as const;
