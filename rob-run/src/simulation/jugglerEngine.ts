import { CASINO_STATIONS, JUGGLER_REELS, JUGGLER_REEL_STOPS as count,
  type GameEvent, type GameSnapshot, type JugglerFlag, type JugglerSettingMode,
  type JugglerState, type JugglerSymbol } from '../types/contracts';

type Reel = 0 | 1 | 2;
type Bonus = NonNullable<JugglerState['pendingBonus']>;
type Pattern = readonly [JugglerSymbol, JugglerSymbol, JugglerSymbol];
type Sound = Extract<GameEvent, { type: 'casino_sfx' }>['kind'];
const strips = [JUGGLER_REELS.left, JUGGLER_REELS.center, JUGGLER_REELS.right];
const step = 2 * Math.PI / count;
const lines = [[0, 0, 0], [1, 1, 1], [-1, -1, -1], [1, 0, -1], [-1, 0, 1]];
const patterns: Record<Bonus, Pattern> = { big: ['seven','seven','seven'], reg: ['seven','seven','bar'] };
const awards = { grape: 5, replay: 0, bell: 14, pierrot: 10 };
const names = { grape: 'ブドウ', replay: 'リプレイ', cherry: 'チェリー', bell: 'ベル', pierrot: 'ピエロ' };
const odds: [JugglerFlag, number, number][] = [
  ['big_solo', 76, 355], ['big_cherry', 200, 905], ['reg_solo', 98, 364], ['reg_cherry', 245, 850],
  ['grape', 5.5, 5.8], ['replay', 7.3, 7.3], ['cherry', 26, 35.5], ['bell', 240, 1092], ['pierrot', 240, 1092]
];

export function createInitialJuggler(): JugglerState {
  return {
    phase: 'idle', mode: 'vip', coinValue: 100, betMedals: 0, isReplayBet: false,
    reelAngles: [6 * step, 19 * step, 6 * step], reelStoppedIndex: [6, 19, 6],
    reelSpinning: [false, false, false], reelSlipFrames: [0, 0, 0], buttonPress: [0, 0, 0], leverPull: 0,
    gogoLit: false, gogoPreAnnounced: false, gogoTriggerId: 0, pendingBonus: null, activeBonus: null,
    bonusMedalsRemaining: 0, bonusMedalsWon: 0, lastRoleLabel: '', lastPayoutCash: 0, lastPayoutMedals: 0,
    totalGames: 0, gamesSinceBonus: 0, bigCount: 0, regCount: 0
  };
}

function sound(events: GameEvent[], kind: Sound) {
  events.push({ type: 'casino_sfx', kind, pos: { ...CASINO_STATIONS.juggler.focus } });
}

function bonusFor(flag: JugglerFlag): Bonus | null {
  if (flag === 'big_solo' || flag === 'big_cherry') return 'big';
  if (flag === 'reg_solo' || flag === 'reg_cherry') return 'reg';
  return null;
}

export function drawJugglerFlag(mode: JugglerSettingMode, pending: boolean, roll: number): JugglerFlag {
  for (const [flag, vip, real] of odds) {
    roll -= 1 / (mode === 'vip' ? vip : real);
    if (roll < 0) return pending && bonusFor(flag) ? 'miss' : flag;
  }
  return 'miss';
}

function announce(j: JugglerState, bonus: Bonus, pre: boolean, events: GameEvent[]) {
  j.pendingBonus = bonus;
  j.gogoLit = true;
  j.gogoPreAnnounced = pre;
  j.gogoTriggerId++;
  sound(events, 'juggler_gako');
}

function cost(j: JugglerState, medals = j.betMedals) {
  return j.isReplayBet ? 0 : (j.activeBonus ? 2 : medals) * j.coinValue;
}

export function betJuggler(s: GameSnapshot, medals: 1 | 3, events: GameEvent[]) {
  const c = s.casino, j = c.juggler;
  if (j.phase !== 'idle' || (medals !== 3 && !(medals === 1 && j.pendingBonus))) return;
  const price = cost(j, medals);
  if (price > s.player.cash) {
    c.lastMessage = j.lastRoleLabel = '所持金が足りません';
    return;
  }
  s.player.cash -= price;
  j.betMedals = medals;
  j.phase = 'ready';
  c.lastMessage = '';
  c.lastDelta = 0;
  sound(events, 'juggler_bet');
}

// Keep the draw private until settlement. Only the save file needs it to resume a partial spin.
export function pullJuggler(s: GameSnapshot, events: GameEvent[]): JugglerFlag | undefined {
  const j = s.casino.juggler;
  if (j.phase === 'idle') betJuggler(s, j.pendingBonus ? 1 : 3, events);
  if (j.phase !== 'ready') return;
  j.phase = 'spinning';
  s.casino.busy = true;
  j.reelSpinning.fill(true);
  j.reelStoppedIndex.fill(null);
  j.reelSlipFrames.fill(0);
  j.buttonPress.fill(0);
  j.leverPull = 1;
  j.lastPayoutCash = j.lastPayoutMedals = 0;
  j.lastRoleLabel = '';
  sound(events, 'juggler_lever');
  if (j.activeBonus) return 'bonus_grape';
  j.totalGames++;
  j.gamesSinceBonus++;
  const flag = drawJugglerFlag(j.mode, !!j.pendingBonus, Math.random());
  const bonus = bonusFor(flag);
  if (bonus && Math.random() < 0.25) announce(j, bonus, true, events);
  return flag;
}

export function updateJuggler(j: JugglerState, dt: number) {
  j.leverPull = Math.max(0, j.leverPull - dt * 3);
  for (let i = 0; i < 3; i++) {
    if (j.reelSpinning[i]) j.reelAngles[i] += 8 * dt;
    j.buttonPress[i] = Math.max(0, j.buttonPress[i] - dt * 5);
  }
}

const wrap = (i: number) => ((i % count) + count) % count;
const at = (i: number, stop: number, row: number) => strips[i][wrap(stop + row)];
const cornerCherry = (left: number | null) => left !== null &&
  (at(0, left, 1) === 'cherry' || at(0, left, -1) === 'cherry');
const triple = (symbol: JugglerSymbol): Pattern => [symbol, symbol, symbol];

const slips = [0, 1, 2, 3, 4];
const baseIndex = (angle: number) => wrap(Math.ceil(angle / step));

function matches(stops: JugglerState['reelStoppedIndex'], pattern: Pattern, bases?: number[]) {
  return lines.some(line => stops.every((stop, i) => {
    if (stop !== null) return at(i, stop, line[i]) === pattern[i];
    return !bases || slips.some(slip => at(i, bases[i] + slip, line[i]) === pattern[i]);
  }));
}

function smallRole(flag: JugglerFlag) {
  if (flag === 'bonus_grape') return 'grape';
  if (flag === 'big_cherry' || flag === 'reg_cherry' || flag === 'cherry') return 'cherry';
  if (flag === 'replay' || flag === 'grape' || flag === 'bell' || flag === 'pierrot') return flag;
  return null;
}

function strayWin(stops: JugglerState['reelStoppedIndex'], target: Pattern | null, bonus: Pattern | null) {
  if (stops.includes(null)) return false;
  return lines.some(line => {
    const row = stops.map((stop, i) => at(i, stop!, line[i]));
    if (row[0] !== row[1] || (row[1] !== row[2] && !(row[0] === 'seven' && row[2] === 'bar'))) return false;
    return ![target, bonus].some(p => p && p.every((symbol, i) => symbol === row[i]));
  });
}

// Five consecutive forced wins, including across the seam, would trap the last button.
function trapsLastReel(stops: JugglerState['reelStoppedIndex']) {
  const last = stops.indexOf(null);
  if (last < 0 || last !== stops.lastIndexOf(null)) return false;
  const trial = [...stops] as JugglerState['reelStoppedIndex'];
  let blocked = 0;
  for (let i = 0; i < count + 4; i++) {
    trial[last] = i % count;
    if (cornerCherry(trial[0]) || strayWin(trial, null, null)) blocked++;
    else blocked = 0;
    if (blocked === 5) return true;
  }
  return false;
}

function selectSlip(j: JugglerState, flag: JugglerFlag, reel: Reel, base: number) {
  const role = smallRole(flag);
  const bonus = j.pendingBonus && patterns[j.pendingBonus];
  const target = role && role !== 'cherry' ? triple(role) : null;
  const stops = [...j.reelStoppedIndex] as JugglerState['reelStoppedIndex'];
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
    const rank = aim + small - (kick ? 10 : 0) - (cherry && role !== 'cherry' ? 5 : 0) - (wrongBonus ? 1 : 0);
    if (rank > score) { score = rank; best = slip; }
  }
  return best;
}

function settle(s: GameSnapshot, flag: JugglerFlag, events: GameEvent[]) {
  const c = s.casino, j = c.juggler, stops = j.reelStoppedIndex;
  const price = cost(j), role = smallRole(flag), bonus = bonusFor(flag);
  const hit = j.pendingBonus && matches(stops, patterns[j.pendingBonus]) ? j.pendingBonus : null;
  const caughtCherry = role === 'cherry' && cornerCherry(stops[0]);
  let medals = caughtCherry ? 2 : 0, label = caughtCherry ? names.cherry + ' 2枚' : 'ハズレ';
  j.isReplayBet = false;
  if (j.activeBonus) {
    // The right strip has a six-stop gap (2 to 8). Honor the guaranteed bonus
    // even if a fixed line falls in that gap, without moving a locked reel.
    medals = 14;
    j.bonusMedalsRemaining -= 12;
    j.bonusMedalsWon += 12;
    label = 'ブドウ 14枚';
    if (j.bonusMedalsRemaining <= 0) {
      label = j.activeBonus.toUpperCase() + ' BONUS 終了! +' + j.bonusMedalsWon + '枚';
      j.activeBonus = null;
    }
  } else if (hit) {
    j.activeBonus = hit;
    j.pendingBonus = null;
    j.gogoLit = j.gogoPreAnnounced = false;
    j.bonusMedalsRemaining = hit === 'big' ? 252 : 96;
    j.bonusMedalsWon = j.gamesSinceBonus = 0;
    if (hit === 'big') j.bigCount++;
    else j.regCount++;
    label = hit.toUpperCase() + ' BONUS!';
    sound(events, hit === 'big' ? 'juggler_fanfare_big' : 'juggler_fanfare_reg');
  } else if (role && role !== 'cherry' && matches(stops, triple(role))) {
    medals = awards[role];
    label = names[role] + (medals ? ' ' + medals + '枚' : '');
    j.isReplayBet = role === 'replay';
    if (j.isReplayBet) sound(events, 'juggler_replay');
  }
  if (bonus && !hit && !j.pendingBonus) announce(j, bonus, false, events);
  if (medals) sound(events, 'juggler_payout');
  s.player.cash += medals * j.coinValue;
  c.busy = false;
  j.betMedals = 0;
  j.phase = 'idle';
  j.lastPayoutMedals = medals;
  c.lastDelta = j.lastPayoutCash = medals * j.coinValue - price;
  c.lastMessage = j.lastRoleLabel = label;
  events.push({ type: 'casino_result', game: 'juggler', delta: c.lastDelta, jackpot: hit === 'big' });
}

export function stopJuggler(s: GameSnapshot, flag: JugglerFlag, reel: Reel, events: GameEvent[]) {
  const j = s.casino.juggler;
  if (j.phase !== 'spinning' || !j.reelSpinning[reel]) return;
  const base = baseIndex(j.reelAngles[reel]);
  const slip = selectSlip(j, flag, reel, base);
  const stop = wrap(base + slip);
  j.reelAngles[reel] = stop * step;
  j.reelStoppedIndex[reel] = stop;
  j.reelSlipFrames[reel] = slip;
  j.reelSpinning[reel] = false;
  j.buttonPress[reel] = 1;
  sound(events, 'juggler_stop');
  if (!j.reelSpinning.some(Boolean)) settle(s, flag, events);
}

export function settleJugglerForExit(s: GameSnapshot, flag: JugglerFlag = 'miss', events: GameEvent[] = []) {
  const j = s.casino.juggler;
  if (j.phase === 'spinning') {
    // Once the draw is known, finish it exactly once. Closing cannot discard a late announcement.
    for (const i of [0, 1, 2] as const) stopJuggler(s, flag, i, events);
  } else if (j.phase === 'ready') {
    s.player.cash += cost(j);
    j.betMedals = 0;
    j.phase = 'idle';
  }
}
