import { JUGGLER_REELS, JUGGLER_REEL_STOPS as count, type GameEvent, type JugglerFlag,
  type JugglerMachineState as Machine, type JugglerMachineSpec, type JugglerSymbol } from '../types/contracts';

type Reel = 0 | 1 | 2;
type Bonus = NonNullable<Machine['pendingBonus']>;
type Setting = 1 | 2 | 3 | 4 | 5 | 6;
type Pattern = readonly [JugglerSymbol, JugglerSymbol, JugglerSymbol];
type Sound = Extract<GameEvent, { type: 'casino_sfx' }>['kind'];
const strips = [JUGGLER_REELS.left, JUGGLER_REELS.center, JUGGLER_REELS.right];
const step = 2 * Math.PI / count;
const lines = [[0, 0, 0], [1, 1, 1], [-1, -1, -1], [1, 0, -1], [-1, 0, 1]];
const patterns: Record<Bonus, Pattern> = { big: ['seven','seven','seven'], reg: ['seven','seven','bar'] };
const premiums = ['rainbow', 'chance_only', 'silent_start', 'late_gako'] as const;
const gross = { big: 294, reg: 112 };
const awards = { grape: 8, replay: 0, bell: 14, pierrot: 10 };

// [BIG, REG, grape, singleCherry (bonus-guaranteed)] denominators for S I'm Juggler EX.
const odds = [
  [273.1, 439.8, 6.02, 2600],
  [269.7, 399.6, 6.02, 2300],
  [269.7, 331.0, 6.02, 1950],
  [259.0, 315.1, 6.02, 1700],
  [259.0, 255.0, 6.02, 1450],
  [255.0, 255.0, 5.78, 1350]
] as const;

export function drawJugglerFlag(level: Setting, pending: boolean, roll = Math.random()): JugglerFlag {
  const [bb, rb, grape, singleDenom] = odds[level - 1];
  const big = 1 / bb, reg = 1 / rb;
  // Partition total bonus probability cleanly without adding extra bonuses:
  // single cherry = 100% bonus-guaranteed (ペカ濃厚) during normal play;
  // double/linked cherry = exact 5% bonus overlap.
  const single = 1 / singleDenom, double = 1 / 35.5;
  const overlap = single + double * 0.05;
  const solo = 1 - overlap / (big + reg);
  if ((roll -= big * solo) < 0) return pending ? 'miss' : 'big_solo';
  if ((roll -= reg * solo) < 0) return pending ? 'miss' : 'reg_solo';
  for (const [kind, probability, rate] of [['single', single, 1.0], ['double', double, 0.05]] as const) {
    if (roll < probability) {
      if (pending || roll >= probability * rate) return `cherry_${kind}`;
      return roll < probability * rate * big / (big + reg) ? `big_cherry_${kind}` : `reg_cherry_${kind}`;
    }
    roll -= probability;
  }
  if ((roll -= 1 / grape) < 0) return 'grape';
  if ((roll -= 1 / 7.298) < 0) return 'replay';
  if ((roll -= 1 / 1092.3) < 0) return 'bell';
  if ((roll -= 1 / 1092.3) < 0) return 'pierrot';
  return 'miss';
}

function draw(level: Setting, pending: boolean): JugglerFlag {
  return drawJugglerFlag(level, pending);
}

export function createInitialJuggler(spec: JugglerMachineSpec): Machine {
  const random = (min: number, range: number) => min + Math.floor(Math.random() * range);
  const prevDay1Peka = random(12, 42), prevDay2Peka = random(12, 42);
  const slumpPoints = [0];
  for (let i = 0; i < 6; i++) slumpPoints.push(slumpPoints[i] + random(-28, 56));
  return {
    ...spec, pos: { ...spec.pos }, seatPos: { ...spec.seatPos },
    phase: 'idle', credit: 0, trayMedals: 0, dolubakoMedals: 0, icCardBalance: 0,
    bonusCountDisplay: 0, payoutDisplay: 0, payoutRemaining: 0,
    betMedals: 0, isReplayBet: false, waitRemainingSec: 0,
    statusLamps: { start: false, wait: false, replay: false, insertMedals: true },
    premiumEffect: 'none', specialBgm: 'none',
    reelAngles: [9 * step, 19 * step, 19 * step], reelStoppedIndex: [9, 19, 19],
    reelSpinning: [false, false, false], reelSlipFrames: [0, 0, 0], buttonPress: [0, 0, 0],
    leverPull: 0, ejectButtonPress: 0, gogoLit: false, gogoPreAnnounced: false, gogoTriggerId: 0,
    pendingBonus: null, activeBonus: null, bonusMedalsRemaining: 0, bonusMedalsWon: 0,
    lastCherryKind: 'none', occupantNpcId: null, playerOwnedMedals: false,
    dataLamp: { totalGames: 0, currentGames: 0, bbCount: 0, rbCount: 0, pekaCount: 0,
      prevDay1Peka, prevDay2Peka, prevDay1Bb: Math.round(prevDay1Peka * 0.55), prevDay2Bb: Math.round(prevDay2Peka * 0.53),
      bonusHistoryBars: Array.from({ length: 4 }, () => random(12, 285)), slumpPoints }
  };
}

export function lamps(j: Machine) {
  const idle = j.phase === 'idle';
  j.statusLamps.start = idle && j.betMedals > 0;
  j.statusLamps.insertMedals = idle && !j.credit && !j.betMedals;
  j.statusLamps.wait = j.phase === 'waiting';
  j.statusLamps.replay = j.isReplayBet;
}

export function sound(j: Machine, events: GameEvent[], kind: Sound) {
  events.push({ type: 'casino_sfx', kind, pos: { ...j.pos } });
}

function bonusFor(flag: JugglerFlag): Bonus | null {
  return flag.startsWith('big_') ? 'big' : flag.startsWith('reg_') ? 'reg' : null;
}

function announce(j: Machine, clock: SpinClock, bonus: Bonus, pre: boolean, events: GameEvent[]) {
  j.premiumEffect = clock.effect ?? 'none';
  j.pendingBonus = bonus;
  j.gogoLit = true;
  j.gogoPreAnnounced = pre;
  j.gogoTriggerId++;
  j.dataLamp.pekaCount++;
  if (pre) return;
  if (j.premiumEffect === 'late_gako') clock.lateGakoSec = 0.45;
  else if (Math.random() < 0.5) sound(j, events, 'juggler_gako');
}

const wrap = (i: number) => ((i % count) + count) % count;
const at = (i: number, stop: number, row: number) => strips[i][wrap(stop + row)];
const rows = [-1, 0, 1];
const anyLeftCherry = (left: number | null) => left !== null && rows.some(row => at(0, left, row) === 'cherry');
const middleLeftCherry = (left: number | null) => left !== null && at(0, left, 0) === 'cherry';
const cornerCherry = (left: number | null) => left !== null &&
  (at(0, left, 1) === 'cherry' || at(0, left, -1) === 'cherry');
const triple = (symbol: JugglerSymbol): Pattern => [symbol, symbol, symbol];

const slips = [0, 1, 2, 3, 4];
const baseIndex = (angle: number) => wrap(Math.ceil(angle / step - 1e-10));

function matches(stops: Machine['reelStoppedIndex'], pattern: Pattern, bases?: number[]) {
  return lines.some(line => stops.every((stop, i) => {
    if (stop !== null) return at(i, stop, line[i]) === pattern[i];
    return !bases || slips.some(slip => {
      const candidate = bases[i] + slip;
      return (i !== 0 || !anyLeftCherry(candidate)) && at(i, candidate, line[i]) === pattern[i];
    });
  }));
}

function smallRole(flag: JugglerFlag) {
  if (flag === 'bonus_grape') return 'grape';
  if (flag.includes('cherry')) return 'cherry';
  if (flag === 'replay' || flag === 'grape' || flag === 'bell' || flag === 'pierrot') return flag;
  return null;
}

function strayWin(stops: Machine['reelStoppedIndex'], target: Pattern | null, bonus: Pattern | null) {
  if (stops.includes(null)) return false;
  return lines.some(line => {
    const row = stops.map((stop, i) => at(i, stop!, line[i]));
    if (row[0] !== row[1] || (row[1] !== row[2] && !(row[0] === 'seven' && row[2] === 'bar'))) return false;
    return ![target, bonus].some(p => p && p.every((symbol, i) => symbol === row[i]));
  });
}

function linkedCherry(left: number | null, center: number) {
  // The middle connects to either corner, even when Center is pressed first.
  return at(1, center, 0) === 'cherry' || (left !== null &&
    [-1, 1].some(row => at(0, left, row) === 'cherry' && at(1, center, row) === 'cherry'));
}

// Five consecutive blocked stops, including across the seam, trap the last button.
// When Center is last the only clean single-cherry stop may itself be a seven.
function trapsLastReel(stops: Machine['reelStoppedIndex'], cherry: 'single' | 'double' | null = null) {
  const last = stops.indexOf(null);
  if (last < 0 || last !== stops.lastIndexOf(null)) return false;
  const trial = [...stops] as Machine['reelStoppedIndex'];
  let blocked = 0;
  for (let i = 0; i < count + 4; i++) {
    trial[last] = i % count;
    const stray = strayWin(trial, null, null);
    // A corner can be the only reachable cherry when Left is pressed last.
    if (cherry && last === 0 && cornerCherry(i) && stray) return true;
    let invalid = !cherry && anyLeftCherry(trial[0]);
    if (cherry && last === 0) invalid = middleLeftCherry(i);
    if (cherry && last === 1) invalid = cherry === 'double'
      ? !linkedCherry(trial[0], i) : rows.some(row => at(1, i, row) === 'cherry');
    if (invalid || stray) blocked++;
    else blocked = 0;
    if (blocked === 5) return true;
  }
  return false;
}

function selectSlip(j: Machine, flag: JugglerFlag, reel: Reel, base: number) {
  const role = smallRole(flag);
  // Pre-announcement also sets pendingBonus. A new overlap must still land as a cherry.
  const eligible = role === 'cherry' ? null : bonusFor(flag) ?? j.pendingBonus;
  const bonus = eligible && patterns[eligible];
  const target = role && role !== 'cherry' ? triple(role) : null;
  const stops = [...j.reelStoppedIndex] as Machine['reelStoppedIndex'];
  const bases = j.reelAngles.map(baseIndex);
  let best = 0, score = -Infinity;
  for (const slip of slips) {
    const candidate = wrap(base + slip);
    stops[reel] = candidate;
    // Hard exclusions outrank even a reachable bonus. Each five-stop window has a clean left stop.
    if (middleLeftCherry(stops[0]) || (role !== 'cherry' && anyLeftCherry(stops[0]))) continue;
    let rank = 0;
    if (bonus && matches(stops, bonus)) rank += matches(stops, bonus, bases) ? 200 : 100;
    if (target && matches(stops, target)) rank += matches(stops, target, bases) ? 40 : 20;
    if (role === 'cherry') {
      if (cornerCherry(stops[0])) rank += 40;
      if (trapsLastReel(stops, flag.endsWith('double') ? 'double' : 'single')) rank -= 24;
      if (reel === 2 && stops[0] === null && stops[1] === null) {
        // Right-first: keep the grape/replay pair off the rows forced by Center's cherry spacing.
        const middle = at(2, candidate, 0);
        const safeForSingle = middle === 'seven' || middle === 'bell' || middle === 'pierrot';
        if (safeForSingle === flag.endsWith('single')) rank++;
      }
      if (reel === 1) {
        const visible = rows.some(row => at(1, candidate, row) === 'cherry');
        const middle = at(1, candidate, 0);
        if (flag.endsWith('double')) {
          rank += linkedCherry(stops[0], candidate) ? 50 : visible ? 25 : 0;
        } else {
          rank += visible ? -80 : middle === 'seven' || middle === 'bar' ? 20 : 0;
        }
      }
    }
    if (strayWin(stops, target, bonus) || (!role && !bonus && trapsLastReel(stops))) rank -= 24;
    if (rank > score) { score = rank; best = slip; }
  }
  return best;
}

function settle(j: Machine, clock: SpinClock, events: GameEvent[]) {
  const { flag } = clock;
  const stops = j.reelStoppedIndex, d = j.dataLamp;
  const role = smallRole(flag), bonus = bonusFor(flag);
  const eligible = role === 'cherry' ? null : bonus ?? j.pendingBonus;
  const hit = eligible && matches(stops, patterns[eligible]) ? eligible : null;
  const cost = j.isReplayBet ? 0 : j.betMedals;
  j.isReplayBet = false;
  let medals = 0;
  if (j.activeBonus) {
    medals = 14;
  } else if (hit) {
    if (bonus && !j.gogoPreAnnounced) d.pekaCount++;
    j.activeBonus = hit;
    j.premiumEffect = 'none';
    clock.lateGakoSec = 0;
    j.pendingBonus = null;
    j.gogoLit = j.gogoPreAnnounced = false;
    j.bonusMedalsRemaining = gross[hit];
    j.bonusMedalsWon = j.bonusCountDisplay = 0;
    const games = d.currentGames;
    let fanfare: Sound = hit === 'big' ? 'juggler_fanfare_big' : 'juggler_fanfare_reg';
    j.specialBgm = 'none';
    if (hit === 'big' && clock.hasPreviousBonus) {
      if (games === 1) {
        j.specialBgm = 'gunkan';
        fanfare = 'juggler_fanfare_gunkan';
      } else if (games >= 11 && games <= 99 && games % 11 === 0) {
        j.specialBgm = 'destiny';
        fanfare = 'juggler_fanfare_destiny';
      }
    }
    sound(j, events, fanfare);
    clock.hasPreviousBonus = true;
    d.bonusHistoryBars.push(games);
    if (d.bonusHistoryBars.length > 12) d.bonusHistoryBars.shift();
    d.currentGames = 0;
    if (hit === 'big') d.bbCount++;
    else d.rbCount++;
  } else if (role === 'cherry' && cornerCherry(stops[0])) {
    j.lastCherryKind = flag.endsWith('single') ? 'single' : 'double';
    medals = 2;
  } else if (role && role !== 'cherry' && matches(stops, triple(role))) {
    medals = awards[role];
    j.isReplayBet = role === 'replay';
    if (j.isReplayBet) sound(j, events, 'juggler_replay');
  }
  if (bonus && !hit && !j.pendingBonus) announce(j, clock, bonus, false, events);
  if (medals) sound(j, events, 'juggler_payout');
  j.payoutDisplay = j.payoutRemaining = medals;
  if (!j.isReplayBet) j.betMedals = 0;
  j.phase = medals ? 'payout' : 'idle';
  const points = d.slumpPoints;
  const net = (points.at(-1) ?? 0) + medals - cost;
  if (points.length < 2 || d.totalGames % 10 === 1 || hit || j.activeBonus) points.push(net);
  else points[points.length - 1] = net;
  if (points.length > 48) points.shift();
  lamps(j);
}

export interface SpinClock {
  lastSpinStartSec: number;
  flag: JugglerFlag;
  drainSec: number;
  lateGakoSec: number;
  hasPreviousBonus: boolean;
  effect?: typeof premiums[number];
}

export class JugglerEngine {
  #settings = new Map<string, Setting>();
  readonly clocks = new Map<string, SpinClock>();

  constructor(machines: Machine[], saved?: [string, SpinClock][]) {
    for (const j of machines) {
      this.#settings.set(j.id, this.randomLevel());
      j.premiumEffect ??= 'none';
      j.specialBgm ??= 'none';
      if (j.activeBonus) j.bonusMedalsRemaining = gross[j.activeBonus] - j.bonusMedalsWon;
      const prior = saved?.find(([id]) => id === j.id)?.[1];
      this.clocks.set(j.id, {
        lastSpinStartSec: -4.1, flag: 'miss', drainSec: 0, ...prior,
        lateGakoSec: prior?.lateGakoSec ?? 0, hasPreviousBonus: prior?.hasPreviousBonus ?? false
      });
    }
  }

  private randomLevel() { return (1 + Math.floor(Math.random() * 6)) as Setting; }

  rollover(machines: Machine[]) {
    for (const j of machines) {
      this.#settings.set(j.id, this.randomLevel());
      const clock = this.clocks.get(j.id)!;
      clock.hasPreviousBonus = false;
      clock.lateGakoSec = 0;
      clock.effect = undefined;
      j.premiumEffect = 'none';
      const d = j.dataLamp;
      Object.assign(d, { prevDay2Peka: d.prevDay1Peka, prevDay1Peka: d.pekaCount,
        prevDay2Bb: d.prevDay1Bb, prevDay1Bb: d.bbCount,
        totalGames: 0, currentGames: 0, bbCount: 0, rbCount: 0, pekaCount: 0,
        bonusHistoryBars: [], slumpPoints: [0] });
    }
  }

  bet(j: Machine, medals: 1 | 2 | 3, events: GameEvent[]) {
    if (j.phase !== 'idle' || j.isReplayBet || j.betMedals) return;
    if (j.activeBonus ? medals === 1 : medals === 2) return;
    const cost = j.activeBonus ? 2 : medals;
    if (j.credit < cost) return;
    j.credit -= cost;
    j.betMedals = cost;
    sound(j, events, 'juggler_bet');
    lamps(j);
  }

  pull(j: Machine, now: number, events: GameEvent[]) {
    if (j.phase !== 'idle' || !j.betMedals) return false;
    j.leverPull = 1;
    j.waitRemainingSec = Math.max(0, this.clocks.get(j.id)!.lastSpinStartSec + 4.1 - now);
    if (j.waitRemainingSec > 1e-8) {
      j.phase = 'waiting';
      sound(j, events, 'juggler_wait');
      lamps(j);
    } else this.start(j, now, events);
    return true;
  }

  private start(j: Machine, now: number, events: GameEvent[]) {
    const clock = this.clocks.get(j.id)!;
    clock.lastSpinStartSec = now;
    j.phase = 'spinning';
    j.waitRemainingSec = 0;
    j.lastCherryKind = 'none';
    j.reelSpinning.fill(true);
    j.reelStoppedIndex.fill(null);
    j.reelSlipFrames.fill(0);
    j.buttonPress.fill(0);
    clock.effect = undefined;
    clock.flag = j.activeBonus ? 'bonus_grape' : draw(this.#settings.get(j.id)!, !!j.pendingBonus);
    if (!j.activeBonus) {
      j.bonusCountDisplay = 0;
      j.specialBgm = 'none';
      j.dataLamp.totalGames++;
      j.dataLamp.currentGames++;
      const bonus = bonusFor(clock.flag);
      if (bonus === 'big' && Math.random() < 0.16) {
        clock.effect = premiums[Math.floor(Math.random() * premiums.length)];
      }
      if (bonus && clock.effect !== 'silent_start' && clock.effect !== 'late_gako' && Math.random() < 0.25) {
        announce(j, clock, bonus, true, events);
      }
    }
    if (clock.effect !== 'silent_start') sound(j, events, 'juggler_lever');
    lamps(j);
  }

  stop(j: Machine, reel: Reel, events: GameEvent[]) {
    if (j.phase !== 'spinning' || !j.reelSpinning[reel]) return;
    const clock = this.clocks.get(j.id)!;
    const base = baseIndex(j.reelAngles[reel]);
    const slip = selectSlip(j, clock.flag, reel, base);
    const stop = wrap(base + slip);
    j.reelAngles[reel] = stop * step;
    j.reelStoppedIndex[reel] = stop;
    j.reelSlipFrames[reel] = slip;
    j.reelSpinning[reel] = false;
    j.buttonPress[reel] = 1;
    sound(j, events, 'juggler_stop');
    if (!j.reelSpinning.some(Boolean)) settle(j, clock, events);
  }

  update(j: Machine, dt: number, now: number, events: GameEvent[]) {
    const clock = this.clocks.get(j.id)!;
    j.leverPull = Math.max(0, j.leverPull - dt * 3);
    j.ejectButtonPress = Math.max(0, j.ejectButtonPress - dt * 5);
    if (clock.lateGakoSec > 0) {
      clock.lateGakoSec -= dt;
      if (clock.lateGakoSec <= 1e-9) {
        clock.lateGakoSec = 0;
        sound(j, events, 'juggler_gako');
      }
    }
    let spinTime = dt;
    if (j.phase === 'waiting') {
      j.waitRemainingSec -= dt;
      if (j.waitRemainingSec <= 1e-8) {
        spinTime = Math.max(0, -j.waitRemainingSec);
        this.start(j, now - spinTime, events);
      }
    }
    for (let i = 0; i < 3; i++) {
      if (j.reelSpinning[i]) j.reelAngles[i] += 8.25 * spinTime;
      j.buttonPress[i] = Math.max(0, j.buttonPress[i] - dt * 5);
    }
    if (j.phase !== 'payout') return;
    clock.drainSec += dt;
    while (clock.drainSec >= 0.085 - 1e-9 && j.payoutRemaining > 0) {
      clock.drainSec -= 0.085;
      j.payoutDisplay = --j.payoutRemaining;
      if (j.credit < 50) j.credit++;
      else j.trayMedals++;
      if (j.activeBonus) {
        j.bonusCountDisplay++;
        j.bonusMedalsWon++;
        j.bonusMedalsRemaining = Math.max(0, j.bonusMedalsRemaining - 1);
      }
      sound(j, events, 'juggler_payout_tick');
    }
    if (!j.payoutRemaining) {
      if (j.activeBonus && j.bonusMedalsWon > (j.activeBonus === 'big' ? 280 : 98)) {
        clock.hasPreviousBonus = true;
        j.activeBonus = null;
      }
      j.phase = 'idle';
      clock.drainSec = 0;
      lamps(j);
    }
  }

  leave(j: Machine, events: GameEvent[]) {
    if (j.phase === 'spinning') for (const reel of [0,1,2] as const) this.stop(j, reel, events);
    const clock = this.clocks.get(j.id)!;
    if (clock.lateGakoSec > 0) {
      sound(j, events, 'juggler_gako');
      clock.lateGakoSec = 0;
    }
    if (j.phase === 'waiting' || j.phase === 'idle') {
      if (!j.isReplayBet) {
        const credit = j.credit + j.betMedals;
        j.trayMedals += Math.max(0, credit - 50);
        j.credit = Math.min(50, credit);
        j.betMedals = 0;
      }
      j.phase = 'idle';
      j.waitRemainingSec = 0;
    }
    lamps(j);
  }
}
