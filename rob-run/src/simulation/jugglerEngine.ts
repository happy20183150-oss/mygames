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
const awards = { grape: 8, replay: 0, bell: 14, pierrot: 10 };

// [BIG, REG, grape, singleCherry (bonus-guaranteed)] denominators for S I'm Juggler EX.
const odds = [
  [273.1, 439.8, 6.05, 2800],
  [269.7, 399.6, 6.05, 2400],
  [269.7, 331.0, 6.05, 2000],
  [259.0, 315.1, 6.05, 1700],
  [259.0, 255.0, 6.05, 1450],
  [255.0, 255.0, 5.79, 1350]
] as const;

export function drawJugglerFlag(level: Setting, pending: boolean, roll = Math.random()): JugglerFlag {
  const [bb, rb, grape, singleDenom] = odds[level - 1];
  const big = 1 / bb, reg = 1 / rb;
  // Partition total bonus probability cleanly without adding extra bonuses:
  // single cherry = 100% bonus-guaranteed (ペカ濃厚) during normal play;
  // double/linked cherry = exact 5% bonus overlap.
  const single = 1 / singleDenom, double = 1 / 35;
  const overlap = single * 1.0 + double * 0.05;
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
  if ((roll -= 1 / 7.3) < 0) return 'replay';
  if ((roll -= 1 / 1024) < 0) return 'bell';
  if ((roll -= 1 / 1024) < 0) return 'pierrot';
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
    reelAngles: [6 * step, 19 * step, 6 * step], reelStoppedIndex: [6, 19, 6],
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

function announce(j: Machine, bonus: Bonus, pre: boolean, events: GameEvent[]) {
  j.pendingBonus = bonus;
  j.gogoLit = true;
  j.gogoPreAnnounced = pre;
  j.gogoTriggerId++;
  j.dataLamp.pekaCount++;
  sound(j, events, 'juggler_gako');
}

const wrap = (i: number) => ((i % count) + count) % count;
const at = (i: number, stop: number, row: number) => strips[i][wrap(stop + row)];
const cornerCherry = (left: number | null) => left !== null &&
  (at(0, left, 1) === 'cherry' || at(0, left, -1) === 'cherry');
const triple = (symbol: JugglerSymbol): Pattern => [symbol, symbol, symbol];

const slips = [0, 1, 2, 3, 4];
const baseIndex = (angle: number) => wrap(Math.ceil(angle / step));

function matches(stops: Machine['reelStoppedIndex'], pattern: Pattern, bases?: number[]) {
  return lines.some(line => stops.every((stop, i) => {
    if (stop !== null) return at(i, stop, line[i]) === pattern[i];
    return !bases || slips.some(slip => at(i, bases[i] + slip, line[i]) === pattern[i]);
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

// Five consecutive forced wins, including across the seam, would trap the last button.
function trapsLastReel(stops: Machine['reelStoppedIndex']) {
  const last = stops.indexOf(null);
  if (last < 0 || last !== stops.lastIndexOf(null)) return false;
  const trial = [...stops] as Machine['reelStoppedIndex'];
  let blocked = 0;
  for (let i = 0; i < count + 4; i++) {
    trial[last] = i % count;
    if (cornerCherry(trial[0]) || strayWin(trial, null, null)) blocked++;
    else blocked = 0;
    if (blocked === 5) return true;
  }
  return false;
}

function selectSlip(j: Machine, flag: JugglerFlag, reel: Reel, base: number) {
  const role = smallRole(flag);
  const bonus = !bonusFor(flag) && j.pendingBonus ? patterns[j.pendingBonus] : null;
  const target = role && role !== 'cherry' ? triple(role) : null;
  const stops = [...j.reelStoppedIndex] as Machine['reelStoppedIndex'];
  const bases = j.reelAngles.map(baseIndex);
  let best = 0, score = -Infinity;
  for (const slip of slips) {
    const candidate = wrap(base + slip);
    stops[reel] = candidate;
    // Keep all five paths open until a button is pressed, independent of press order.
    const align = bonus && matches(stops, bonus);
    const cherry = cornerCherry(stops[0]);
    const pull = target ? matches(stops, target) : role === 'cherry' && cherry;
    const kick = strayWin(stops, target, bonus) || (!role && !bonus && trapsLastReel(stops));
    const wrongBonus = bonus && reel === 2 && !align &&
      [-1, 0, 1].some(row => at(2, candidate, row) === (j.pendingBonus === 'reg' ? 'seven' : 'bar'));
    // Prefer lines reachable now, but keep an open path if the player waits to press again.
    const aim = align ? (matches(stops, bonus, bases) ? 200 : 100) : 0;
    const small = pull ? (target && matches(stops, target, bases) ? 40 : 20) : 0;
    // A linked cherry pulls an adjacent cherry into the same payline.
    // A single cherry avoids extra cherries and prefers center/diagonal 7/BAR reach-me stops.
    // Respect four-stop slip even when no matching symbol is reachable.
    const linked = role === 'cherry' && reel !== 0 && [-1, 1].some(row =>
      (stops[0] === null || at(0, stops[0], row) === 'cherry') &&
      (at(reel, candidate, row) === 'cherry' || at(reel, candidate, reel === 1 ? 0 : -row) === 'cherry'));
    const extraCherry = role === 'cherry' && reel !== 0 && [-1, 0, 1].some(row => at(reel, candidate, row) === 'cherry');
    const isBonusSym = (sym: JugglerSymbol) => sym === 'seven' || sym === 'bar';
    const bonusCenterOrDiag = role === 'cherry' && reel !== 0 && (
      reel === 1
        ? isBonusSym(at(1, candidate, 0))
        : [-1, 1].some(row => (stops[0] === null || at(0, stops[0], row) === 'cherry') && isBonusSym(at(2, candidate, -row)))
    );
    const pairScore = flag.endsWith('double')
      ? (linked ? 30 : extraCherry ? 15 : (flag === 'cherry_double' && bonusCenterOrDiag ? -8 : 0))
      : (extraCherry ? -40 : (bonusCenterOrDiag ? 18 : 0));
    const rank = pairScore + aim + small - (kick ? 10 : 0) - (cherry && role !== 'cherry' ? 5 : 0) - (wrongBonus ? 1 : 0);
    if (rank > score) { score = rank; best = slip; }
  }
  return best;
}

function settle(j: Machine, flag: JugglerFlag, events: GameEvent[]) {
  const stops = j.reelStoppedIndex, d = j.dataLamp;
  const role = smallRole(flag), bonus = bonusFor(flag);
  const hit = !bonus && j.pendingBonus && matches(stops, patterns[j.pendingBonus]) ? j.pendingBonus : null;
  const cost = j.isReplayBet ? 0 : j.betMedals;
  j.isReplayBet = false;
  let medals = 0;
  if (j.activeBonus) {
    medals = 14;
  } else if (hit) {
    j.activeBonus = hit;
    j.pendingBonus = null;
    j.gogoLit = j.gogoPreAnnounced = false;
    j.bonusMedalsRemaining = hit === 'big' ? 252 : 96;
    j.bonusMedalsWon = j.bonusCountDisplay = 0;
    d.bonusHistoryBars.push(d.currentGames);
    if (d.bonusHistoryBars.length > 12) d.bonusHistoryBars.shift();
    d.currentGames = 0;
    if (hit === 'big') d.bbCount++;
    else d.rbCount++;
    sound(j, events, hit === 'big' ? 'juggler_fanfare_big' : 'juggler_fanfare_reg');
  } else if (role === 'cherry' && cornerCherry(stops[0])) {
    j.lastCherryKind = flag.endsWith('single') ? 'single' : 'double';
    medals = 2;
  } else if (role && role !== 'cherry' && matches(stops, triple(role))) {
    medals = awards[role];
    j.isReplayBet = role === 'replay';
    if (j.isReplayBet) sound(j, events, 'juggler_replay');
  }
  if (bonus && !j.pendingBonus) announce(j, bonus, false, events);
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
}

export class JugglerEngine {
  #settings = new Map<string, Setting>();
  readonly clocks = new Map<string, SpinClock>();

  constructor(machines: Machine[], saved?: [string, SpinClock][]) {
    for (const j of machines) {
      this.#settings.set(j.id, this.randomLevel());
      this.clocks.set(j.id, saved?.find(([id]) => id === j.id)?.[1] ??
        { lastSpinStartSec: -4.1, flag: 'miss', drainSec: 0 });
    }
  }

  private randomLevel() { return (1 + Math.floor(Math.random() * 6)) as Setting; }

  rollover(machines: Machine[]) {
    for (const j of machines) {
      this.#settings.set(j.id, this.randomLevel());
      const d = j.dataLamp;
      Object.assign(d, { prevDay2Peka: d.prevDay1Peka, prevDay1Peka: d.pekaCount,
        prevDay2Bb: d.prevDay1Bb, prevDay1Bb: d.bbCount,
        totalGames: 0, currentGames: 0, bbCount: 0, rbCount: 0, pekaCount: 0,
        bonusHistoryBars: [], slumpPoints: [0] });
    }
  }

  bet(j: Machine, medals: 1 | 2 | 3, events: GameEvent[]) {
    if (j.phase !== 'idle' || j.isReplayBet || j.betMedals) return;
    if (medals !== 1 && medals !== 3 && !(medals === 2 && j.activeBonus)) return;
    const cost = j.activeBonus && medals === 3 ? 2 : medals;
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
    sound(j, events, 'juggler_lever');
    clock.flag = j.activeBonus ? 'bonus_grape' : draw(this.#settings.get(j.id)!, !!j.pendingBonus);
    if (!j.activeBonus) {
      j.dataLamp.totalGames++;
      j.dataLamp.currentGames++;
      const bonus = bonusFor(clock.flag);
      if (bonus && Math.random() < 0.25) announce(j, bonus, true, events);
    }
    lamps(j);
  }

  stop(j: Machine, reel: Reel, events: GameEvent[]) {
    if (j.phase !== 'spinning' || !j.reelSpinning[reel]) return;
    const { flag } = this.clocks.get(j.id)!;
    const base = baseIndex(j.reelAngles[reel]);
    const slip = selectSlip(j, flag, reel, base);
    const stop = wrap(base + slip);
    j.reelAngles[reel] = stop * step;
    j.reelStoppedIndex[reel] = stop;
    j.reelSlipFrames[reel] = slip;
    j.reelSpinning[reel] = false;
    j.buttonPress[reel] = 1;
    sound(j, events, 'juggler_stop');
    if (!j.reelSpinning.some(Boolean)) settle(j, flag, events);
  }

  update(j: Machine, dt: number, now: number, events: GameEvent[]) {
    const clock = this.clocks.get(j.id)!;
    j.leverPull = Math.max(0, j.leverPull - dt * 3);
    j.ejectButtonPress = Math.max(0, j.ejectButtonPress - dt * 5);
    let spinTime = dt;
    if (j.phase === 'waiting') {
      j.waitRemainingSec -= dt;
      if (j.waitRemainingSec <= 1e-8) {
        spinTime = Math.max(0, -j.waitRemainingSec);
        this.start(j, now - spinTime, events);
      }
    }
    for (let i = 0; i < 3; i++) {
      if (j.reelSpinning[i]) j.reelAngles[i] += 8 * spinTime;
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
      if (j.activeBonus && j.bonusMedalsWon >= (j.activeBonus === 'big' ? 252 : 96)) j.activeBonus = null;
      j.phase = 'idle';
      clock.drainSec = 0;
      lamps(j);
    }
  }

  leave(j: Machine, events: GameEvent[]) {
    if (j.phase === 'spinning') for (const reel of [0,1,2] as const) this.stop(j, reel, events);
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
