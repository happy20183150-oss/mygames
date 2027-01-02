import type { BaccaratBetSide, BaccaratState, PlayingCard } from '../types/contracts';
import { shuffledDeck } from './pokerEngine';

export function newBaccarat(): BaccaratState {
  return { phase: 'idle', bet: 0, betSide: null, playerCards: [], bankerCards: [],
    playerTotal: 0, bankerTotal: 0, winner: null, lastDelta: 0, resultText: '', dealAnim: 0 };
}

const points = (card: PlayingCard) => card.rank === 'A' ? 1 : Number(card.rank) % 10 || 0;
const total = (cards: PlayingCard[]) => cards.reduce((sum, c) => sum + points(c), 0) % 10;

export function bankerDraws(bank: number, third: number | null) {
  if (third === null) return bank <= 5;
  return bank <= 2 || (bank === 3 && third !== 8) || (bank === 4 && third >= 2 && third <= 7) ||
    (bank === 5 && third >= 4 && third <= 7) || (bank === 6 && (third === 6 || third === 7));
}

export function dealBaccarat(b: BaccaratState, shoe: PlayingCard[], bet: number, side: BaccaratBetSide) {
  if (shoe.length < 6) shoe.splice(0, shoe.length, ...shuffledDeck(8));
  Object.assign(b, newBaccarat(), { phase: 'dealing', bet, betSide: side });
  const player = b.playerCards, bank = b.bankerCards;
  const draw = () => {
    const card = shoe.pop()!;
    return { ...card, value: points(card) };
  };
  for (let i = 0; i < 2; i++) {
    player.push(draw());
    bank.push(draw());
  }
  if (Math.max(total(player), total(bank)) < 8) {
    if (total(player) <= 5) player.push(draw());
    if (bankerDraws(total(bank), player[2]?.value ?? null)) bank.push(draw());
  }
  b.playerTotal = total(player);
  b.bankerTotal = total(bank);
}

export function finishBaccarat(b: BaccaratState) {
  b.winner = b.playerTotal === b.bankerTotal ? 'tie' : b.playerTotal > b.bankerTotal ? 'player' : 'banker';
  b.lastDelta = b.winner === b.betSide ? b.bet * ({ player: 1, banker: 0.95, tie: 8 }[b.winner]) :
    b.winner === 'tie' ? 0 : -b.bet;
  b.resultText = { player: 'プレイヤー', banker: 'バンカー', tie: 'タイ' }[b.winner];
  b.phase = 'settled';
  b.dealAnim = 1;
}
