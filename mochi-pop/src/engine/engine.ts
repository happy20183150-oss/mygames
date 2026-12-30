import {
  ARENA_FLOOR_Y, ARENA_LEFT, ARENA_RIGHT, COMBO_WINDOW_SEC, DANGER_GRACE_SEC,
  DANGER_LINE_Y, DROP_COOLDOWN_SEC, FEVER_DURATION_SEC, FEVER_MULTIPLIER, FIXED_DT,
  MAX_DT, MAX_SPAWN_TIER, MAX_TIER, MIRACLE_BIG_BANG_SCORE, MIRACLE_BIG_BANG_STARS,
  PHYSICS_SUBSTEPS, RAINBOW_STAR_MAX_CHARGES, RAINBOW_STAR_SCORE_STEP,
  SHAKE_COOLDOWN_DROPS, SHAKE_MAX_CHARGES, SPAWN_Y, SPARKLE_POP_BONUS_STARS,
  SPARKLE_POP_INITIAL_CHARGES, SPARKLE_POP_MAX_TIER, getCritterSpec, getDropRadius,
  type ActiveMission, type DropPreview, type EngineOptions, type GameEvent,
  type GameState, type HatId, type MochiBody, type MochiGameEngine,
  type PersistedProfile, type ThemeId, type TierId,
} from '../shared';
import { Missions } from './missions';
import { Physics, clamp, constrain } from './physics';
import { ProfileStore, drawGacha } from './profile';
import { createRng } from './rng';

type LiveState = GameState & { bodies: MochiBody[] };
const epsilon = 1e-9;
const countdown = (n: number, dt: number) => n - dt < epsilon ? 0 : n - dt;
const center = (ARENA_LEFT + ARENA_RIGHT) / 2;
const earlyOdds = [0.37, 0.66, 0.88, 0.96, 1];
const regularOdds = [0.24, 0.48, 0.70, 0.88, 1];

export class Engine implements MochiGameEngine {
  protected state: LiveState;
  private readonly random: () => number;
  private readonly store: ProfileStore;
  private readonly physics = new Physics();
  private readonly consumed = new Set<number>();
  private missions = new Missions();
  private events: GameEvent[] = [];
  private nextId = 1;
  private accumulator = 0;
  private warningCooldown = 0;

  constructor(options: EngineOptions = {}) {
    this.random = createRng(options.seed ?? Math.floor(Math.random() * 2 ** 32));
    this.store = new ProfileStore(options.storage);
    this.state = this.newState(this.store.load());
  }

  private newState(profile: PersistedProfile): LiveState {
    return {
      phase: 'title', elapsedSec: 0, bodies: [], craneX: center,
      currentDrop: { kind: 'critter', tier: 0 }, nextDrop: { kind: 'critter', tier: 0 },
      dropCooldownSec: 0, comboCount: 0, comboTimerSec: 0,
      feverGauge: 0, feverActive: false, feverRemainingSec: 0, feverBonusPool: 0,
      dangerRatio: 0, dangerLineY: DANGER_LINE_Y,
      skills: {
        rainbowStarCharges: 1, rainbowStarNextScore: RAINBOW_STAR_SCORE_STEP,
        shakeCharges: 1, shakeCooldownDrops: SHAKE_COOLDOWN_DROPS,
        sparklePopCharges: SPARKLE_POP_INITIAL_CHARGES, sparklePopTargeting: false,
      },
      stats: {
        score: 0, displayCombo: 0, maxCombo: 0, totalMerges: 0, totalDrops: 0,
        feverCount: 0, highestTierReached: 0, starsEarnedThisRun: 0, newDiscoveriesThisRun: [],
      },
      missions: this.missions.active, profile,
    };
  }

  getState(): GameState {
    const { currentDrop, nextDrop, skills, stats, profile, missions, bodies } = this.state;
    return {
      ...this.state, currentDrop: { ...currentDrop }, nextDrop: { ...nextDrop }, skills: { ...skills },
      stats: { ...stats, newDiscoveriesThisRun: [...stats.newDiscoveriesThisRun] },
      profile: {
        ...profile, unlockedHats: [...profile.unlockedHats], unlockedThemes: [...profile.unlockedThemes],
        discoveredTiers: [...profile.discoveredTiers],
      },
      missions: missions.map(m => ({ ...m })), bodies: bodies.map(b => ({ ...b })),
    };
  }

  drainEvents(): GameEvent[] {
    const pending = this.events;
    this.events = [];
    return pending;
  }

  startNewGame() {
    this.missions = new Missions();
    const s = this.state = this.newState(this.state.profile);
    this.accumulator = this.warningCooldown = 0;
    s.phase = 'playing';
    s.currentDrop = this.rollDrop();
    s.nextDrop = this.rollDrop();
  }

  returnToTitle() {
    this.state.phase = 'title';
    this.state.skills.sparklePopTargeting = false;
  }

  setPaused(paused: boolean) {
    if (this.state.phase === 'playing' && paused) this.state.phase = 'paused';
    else if (this.state.phase === 'paused' && !paused) this.state.phase = 'playing';
  }

  private rollDrop(): DropPreview {
    const odds = this.state.stats.totalDrops < 12 ? earlyOdds : regularOdds;
    const roll = this.random();
    const tier = Math.min(MAX_SPAWN_TIER, odds.findIndex(limit => roll < limit)) as TierId;
    return { kind: 'critter', tier };
  }

  private get radius() {
    const { kind, tier } = this.state.currentDrop;
    return getDropRadius(kind, tier);
  }

  setCraneX(worldX: number) {
    if (!Number.isFinite(worldX)) return;
    this.state.craneX = clamp(worldX, ARENA_LEFT + this.radius, ARENA_RIGHT - this.radius);
  }

  moveCraneBy(deltaX: number) {
    this.setCraneX(this.state.craneX + deltaX);
  }

  getLandingPreviewY(): number {
    const { bodies, craneX } = this.state;
    const r = this.radius;
    let y = ARENA_FLOOR_Y - r;
    for (const body of bodies) {
      const dx = body.x - craneX, distance = r + body.radius;
      if (Math.abs(dx) > distance || body.y + distance < SPAWN_Y) continue;
      const offsetY = Math.sqrt(distance * distance - dx * dx);
      if (body.y + offsetY >= SPAWN_Y) y = Math.min(y, body.y - offsetY);
    }
    return Math.max(SPAWN_Y, y);
  }

  protected makeBody(drop: DropPreview, x: number, y: number): MochiBody {
    const body: MochiBody = {
      ...drop, id: this.nextId++, radius: getDropRadius(drop.kind, drop.tier),
      x, y, vx: 0, vy: 0, angle: 0, angularVel: 0,
      squashX: 1, squashY: 1, ageSec: 0, justMergedSec: 0,
      hasCollided: false, dangerTimerSec: 0, mood: 'happy', blinkOffset: this.random() * 5,
    };
    constrain(body);
    return body;
  }

  dropCurrent(): boolean {
    const s = this.state;
    if (s.phase !== 'playing' || s.dropCooldownSec > 0) return false;
    const { kind, tier } = s.currentDrop;
    const body = this.makeBody(s.currentDrop, s.craneX, SPAWN_Y);
    s.bodies.push(body);
    this.events.push({ type: 'drop', x: body.x, y: body.y, kind, tier });
    if (kind === 'critter') this.discover(tier);
    s.stats.totalDrops++;
    if (--s.skills.shakeCooldownDrops === 0) {
      s.skills.shakeCharges = Math.min(SHAKE_MAX_CHARGES, s.skills.shakeCharges + 1);
      s.skills.shakeCooldownDrops = SHAKE_COOLDOWN_DROPS;
    }
    s.dropCooldownSec = DROP_COOLDOWN_SEC;
    s.currentDrop = s.nextDrop;
    s.nextDrop = this.rollDrop();
    this.setCraneX(s.craneX);
    return true;
  }

  activateRainbowStar(): boolean {
    const s = this.state;
    if (s.phase !== 'playing' || !s.skills.rainbowStarCharges || s.currentDrop.kind === 'rainbow_star') return false;
    s.skills.rainbowStarCharges--;
    s.currentDrop = { kind: 'rainbow_star', tier: 0 };
    this.setCraneX(s.craneX);
    this.events.push({ type: 'skill_rainbow_armed' });
    this.missions.advance({ kind: 'skill' }, this.awardMission);
    return true;
  }

  activatePuniShake(): boolean {
    const s = this.state;
    if (s.phase !== 'playing' || !s.skills.shakeCharges) return false;
    s.skills.shakeCharges--;
    for (const b of s.bodies) {
      b.vx += (this.random() - 0.5) * 340;
      b.vy = Math.min(0, b.vy) - 110 - this.random() * 150;
      b.angularVel += (this.random() - 0.5) * 8;
      this.physics.squash(b, 0.18);
      constrain(b);
    }
    this.events.push({ type: 'skill_shake' });
    this.missions.advance({ kind: 'skill' }, this.awardMission);
    return true;
  }

  toggleSparklePopMode(): boolean {
    const { phase, skills } = this.state;
    if (phase !== 'playing' || !skills.sparklePopCharges) return false;
    skills.sparklePopTargeting = !skills.sparklePopTargeting;
    return true;
  }

  tryPopAt(worldX: number, worldY: number): boolean {
    const { phase, skills, bodies } = this.state;
    if (phase !== 'playing' || !skills.sparklePopTargeting || !skills.sparklePopCharges) return false;
    let best = Infinity, index = -1;
    bodies.forEach((b, i) => {
      if (b.kind !== 'critter' || b.tier > SPARKLE_POP_MAX_TIER) return;
      const d = Math.hypot(b.x - worldX, b.y - worldY);
      if (d <= b.radius + 10 && d < best) {
        best = d;
        index = i;
      }
    });
    if (index < 0) return false;
    const [{ x, y, tier }] = bodies.splice(index, 1);
    skills.sparklePopCharges--;
    skills.sparklePopTargeting = false;
    this.grantStars(SPARKLE_POP_BONUS_STARS);
    this.events.push({ type: 'skill_pop', x, y, tier, bonusStars: SPARKLE_POP_BONUS_STARS });
    this.missions.advance({ kind: 'skill' }, this.awardMission);
    return true;
  }

  private discover(tier: TierId) {
    const { stats, profile } = this.state;
    if (tier > stats.highestTierReached) stats.highestTierReached = tier;
    if (profile.discoveredTiers.includes(tier)) return;
    profile.discoveredTiers.push(tier);
    stats.newDiscoveriesThisRun.push(tier);
    this.events.push({ type: 'new_discovery', tier });
    this.store.save(profile);
  }

  private grantStars(amount: number) {
    this.state.stats.starsEarnedThisRun += amount;
    this.state.profile.starCandies += amount;
    this.store.save(this.state.profile);
  }

  private awardMission = (m: ActiveMission) => {
    this.grantStars(m.rewardStars);
    this.events.push({ type: 'mission_complete', missionId: m.id, titleJa: m.titleJa, rewardStars: m.rewardStars });
  };

  private addPoints(points: number) {
    const { stats, skills } = this.state;
    stats.score += points;
    while (stats.score >= skills.rainbowStarNextScore) {
      skills.rainbowStarCharges = Math.min(RAINBOW_STAR_MAX_CHARGES, skills.rainbowStarCharges + 1);
      skills.rainbowStarNextScore += RAINBOW_STAR_SCORE_STEP;
    }
  }

  private merge(a: MochiBody, b: MochiBody) {
    const s = this.state;
    const { stats, profile } = s;
    const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
    const isWildcard = a.kind === 'rainbow_star' || b.kind === 'rainbow_star';
    const twoStars = a.kind === 'rainbow_star' && b.kind === 'rainbow_star';
    const fromTier = a.kind === 'critter' ? a.tier : b.tier;
    const spec = getCritterSpec(fromTier);
    const combo = s.comboCount = s.comboTimerSec > 0 ? s.comboCount + 1 : 1;
    s.comboTimerSec = COMBO_WINDOW_SEC;
    stats.displayCombo = combo;
    stats.totalMerges++;
    stats.maxCombo = Math.max(stats.maxCombo, combo);
    profile.bestCombo = Math.max(profile.bestCombo, combo);
    let created: TierId | undefined;
    let points: number;
    if (twoStars || fromTier === MAX_TIER) {
      points = twoStars ? 300 : MIRACLE_BIG_BANG_SCORE;
      const bonusStars = twoStars ? 10 : MIRACLE_BIG_BANG_STARS;
      this.grantStars(bonusStars);
      this.events.push({ type: 'miracle_big_bang', x, y, points, bonusStars });
      for (const other of s.bodies) {
        if (this.consumed.has(other.id)) continue;
        const dx = other.x - x, dy = other.y - y, d = Math.hypot(dx, dy);
        if (d === 0 || d >= 240) continue;
        const impulse = 260 * (1 - d / 240);
        other.vx += impulse * dx / d;
        other.vy += impulse * dy / d;
      }
    } else {
      created = (fromTier + 1) as TierId;
      const body = this.makeBody({ kind: 'critter', tier: created }, x, y);
      body.vy = -90;
      body.squashX = 1.28;
      body.squashY = 0.76;
      body.justMergedSec = 0.45;
      body.hasCollided = true;
      body.mood = 'bliss';
      s.bodies.push(body);
      points = Math.round(spec.mergeScore * (1 + 0.35 * (combo - 1)) * (s.feverActive ? FEVER_MULTIPLIER : 1));
      this.events.push({
        type: 'merge', x: body.x, y: body.y, fromTier, toTier: created,
        points, combo, isFever: s.feverActive, isWildcard,
      });
      this.discover(created);
    }
    this.addPoints(points);
    let startedFever = false;
    if (s.feverActive) {
      s.feverBonusPool += Math.round(points * 0.2);
    } else {
      s.feverGauge = Math.min(100, s.feverGauge + (twoStars ? 25 : spec.feverGain + 2 * (combo - 1)));
      if (s.feverGauge === 100) {
        startedFever = s.feverActive = true;
        s.feverRemainingSec = FEVER_DURATION_SEC;
        stats.feverCount++;
        this.events.push({ type: 'fever_start', durationSec: FEVER_DURATION_SEC });
      }
    }
    this.missions.advance({ kind: 'merge', combo, created, startedFever, score: stats.score }, this.awardMission);
  }

  private endFever() {
    const s = this.state;
    const bonusPoints = s.feverBonusPool, bonusStars = Math.max(8, Math.round(bonusPoints / 120));
    s.feverActive = false;
    s.feverGauge = s.feverBonusPool = 0;
    this.addPoints(bonusPoints);
    this.grantStars(bonusStars);
    this.events.push({ type: 'fever_end', bonusPoints, bonusStars });
    this.missions.advance({ kind: 'bonus', score: s.stats.score }, this.awardMission);
  }

  private simulate(dt: number) {
    const { bodies } = this.state;
    this.consumed.clear();
    for (const b of bodies) this.physics.integrate(b, dt);
    // Children are appended beyond this fixed limit. They first interact next substep.
    const count = bodies.length;
    for (let i = 0; i < count; i++) {
      const a = bodies[i];
      if (this.consumed.has(a.id)) continue;
      for (let j = i + 1; j < count; j++) {
        const b = bodies[j];
        if (this.consumed.has(b.id)) continue;
        if (this.physics.contact(a, b, this.state.feverActive, dt)) {
          this.consumed.add(a.id);
          this.consumed.add(b.id);
          this.merge(a, b);
          break;
        }
      }
    }
    if (this.consumed.size) this.state.bodies = bodies.filter(b => !this.consumed.has(b.id));
    for (const b of this.state.bodies) this.physics.boundaries(b, dt);
  }

  private updateDangerAndMood() {
    const s = this.state;
    let maxTimer = 0;
    for (const b of s.bodies) {
      const top = b.y - b.radius;
      if (b.hasCollided && b.ageSec > 0.6 && top < DANGER_LINE_Y) {
        b.dangerTimerSec += FIXED_DT;
      } else {
        b.dangerTimerSec = Math.max(0, b.dangerTimerSec - FIXED_DT * 1.8);
      }
      maxTimer = Math.max(maxTimer, b.dangerTimerSec);
      if (s.feverActive || b.justMergedSec > 0) b.mood = 'bliss';
      else if (b.hasCollided && top < DANGER_LINE_Y + 26) b.mood = 'nervous';
      else if (s.bodies.some(other => {
        if (other === b || (other.kind === 'critter' && b.kind === 'critter' && b.tier !== other.tier)) return false;
        const range = b.radius + other.radius + 38;
        return (b.x - other.x) ** 2 + (b.y - other.y) ** 2 <= range * range;
      })) b.mood = 'excited';
      else b.mood = 'happy';
    }
    const previous = s.dangerRatio;
    s.dangerRatio = maxTimer + epsilon >= DANGER_GRACE_SEC ? 1 : maxTimer / DANGER_GRACE_SEC;
    this.warningCooldown = countdown(this.warningCooldown, FIXED_DT);
    if (s.dangerRatio > 0.35 && s.dangerRatio > previous && !this.warningCooldown) {
      this.events.push({ type: 'danger_warning', ratio: s.dangerRatio });
      this.warningCooldown = 1;
    }
    if (s.dangerRatio >= 1) {
      const { stats, profile } = s;
      s.phase = 'gameover';
      s.skills.sparklePopTargeting = false;
      const isNewBest = stats.score > profile.bestScore;
      profile.bestScore = Math.max(profile.bestScore, stats.score);
      profile.lifetimeGames++;
      profile.lifetimeMerges += stats.totalMerges;
      profile.bestCombo = Math.max(profile.bestCombo, stats.maxCombo);
      this.grantStars(Math.max(5, Math.floor(stats.score / 250)));
      this.events.push({ type: 'game_over', score: stats.score, isNewBest, starsEarned: stats.starsEarnedThisRun });
    }
  }

  private tick() {
    const s = this.state;
    s.elapsedSec += FIXED_DT;
    s.dropCooldownSec = countdown(s.dropCooldownSec, FIXED_DT);
    s.comboTimerSec = countdown(s.comboTimerSec, FIXED_DT);
    if (!s.comboTimerSec) s.comboCount = s.stats.displayCombo = 0;
    if (s.feverActive) {
      s.feverRemainingSec = countdown(s.feverRemainingSec, FIXED_DT);
      if (!s.feverRemainingSec) this.endFever();
    }
    for (let i = 0; i < PHYSICS_SUBSTEPS; i++) this.simulate(FIXED_DT / PHYSICS_SUBSTEPS);
    this.updateDangerAndMood();
  }

  step(dtSec: number): GameEvent[] {
    if (this.state.phase === 'playing' && dtSec > 0 && Number.isFinite(dtSec)) {
      this.accumulator += Math.min(MAX_DT, dtSec);
      while (this.accumulator + epsilon >= FIXED_DT && this.state.phase === 'playing') {
        this.accumulator = Math.max(0, this.accumulator - FIXED_DT);
        this.tick();
      }
      const bounce = this.physics.takeBounce();
      if (bounce) this.events.push(bounce);
    }
    // Include pending input events unless a caller already drained them.
    return this.drainEvents();
  }

  rollGacha() {
    const result = drawGacha(this.state.profile, this.random);
    if (result.ok) this.store.save(this.state.profile);
    return result;
  }

  selectTheme(themeId: ThemeId) {
    const { profile } = this.state;
    if (!profile.unlockedThemes.includes(themeId)) return false;
    profile.selectedTheme = themeId;
    this.store.save(profile);
    return true;
  }

  selectHat(hatId: HatId) {
    const { profile } = this.state;
    if (!profile.unlockedHats.includes(hatId)) return false;
    profile.selectedHat = hatId;
    this.store.save(profile);
    return true;
  }

  setAudioSettings({ muted, bgmEnabled }: { muted?: boolean; bgmEnabled?: boolean }) {
    const { profile } = this.state;
    if (muted !== undefined) profile.muted = muted;
    if (bgmEnabled !== undefined) profile.bgmEnabled = bgmEnabled;
    this.store.save(profile);
  }
}
