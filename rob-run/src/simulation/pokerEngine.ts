import type { PlayingCard, PokerState } from '../types/contracts';

const ranks = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];
const rankOf = (card: PlayingCard) => ranks.indexOf(card.rank) + 2;

export function shuffledDeck(decks = 1): PlayingCard[] {
  const cards: PlayingCard[] = [];
  for (let i = 0; i < decks; i++) for (const suit of ['♠','♥','♦','♣'] as const) {
    ranks.forEach((rank, index) => cards.push({ suit, rank, value: index + 2 }));
  }
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

const names = ['High Card', 'One Pair', 'Two Pair', 'Three of a Kind', 'Straight', 'Flush',
  'Full House', 'Four of a Kind', 'Straight Flush', 'Royal Flush'];

function scoreFive(cards: PlayingCard[]) {
  const counts = new Map<number, number>();
  for (const card of cards) {
    const rank = rankOf(card);
    counts.set(rank, (counts.get(rank) ?? 0) + 1);
  }
  const groups = [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)! || b - a);
  const [a,b] = groups;
  const flush = cards.every(card => card.suit === cards[0].suit);
  const straight = groups.length !== 5 ? 0 : a - groups[4] === 4 ? a : a === 14 && b === 5 ? 5 : 0;
  const category = straight && flush ? (straight === 14 ? 9 : 8) :
    counts.get(a) === 4 ? 7 : counts.get(a) === 3 && counts.get(b) === 2 ? 6 :
    flush ? 5 : straight ? 4 : counts.get(a) === 3 ? 3 :
    counts.get(b) === 2 ? 2 : counts.get(a) === 2 ? 1 : 0;
  // Five base-15 digits make all kickers comparable, including ace-low straights.
  let score = category;
  for (let i = 0; i < 5; i++) score = score * 15 + (straight ? (i ? 0 : straight) : groups[i] ?? 0);
  return { score, category, name: names[category] };
}

export function evaluatePokerHand(cards: PlayingCard[]) {
  if (cards.length < 5 || cards.length > 7) throw new RangeError('Expected five to seven cards');
  let best = scoreFive(cards.slice(0, 5));
  const hand: PlayingCard[] = [];
  function choose(start: number) {
    if (hand.length === 5) {
      const value = scoreFive(hand);
      if (value.score > best.score) best = value;
      return;
    }
    for (let i = start; i <= cards.length - (5 - hand.length); i++) {
      hand.push(cards[i]);
      choose(i + 1);
      hand.pop();
    }
  }
  choose(0);
  return best;
}

export function newPoker(): PokerState {
  return { phase: 'idle', pot: 0, currentBet: 0, playerBet: 0, dealerBet: 0, ante: 0,
    playerCards: [], dealerCards: [], dealerCardsHidden: true, communityCards: [],
    playerHandName: '', dealerHandName: '', resultText: '', lastDelta: 0,
    canCheck: true, callAmount: 0, minRaise: 0, dealAnim: 0 };
}

export function startPoker(p: PokerState, ante: number, deck: PlayingCard[]) {
  Object.assign(p, newPoker(), { phase: 'preflop', ante, pot: ante * 2, minRaise: ante,
    playerBet: ante, dealerBet: ante, currentBet: ante });
  for (let i = 0; i < 2; i++) {
    p.playerCards.push(deck.pop()!);
    p.dealerCards.push(deck.pop()!);
  }
}

function strength(p: PokerState) {
  if (p.communityCards.length) return Math.min(1, 0.15 + 0.21 * evaluatePokerHand([...p.dealerCards, ...p.communityCards]).category);
  const [a, b] = p.dealerCards.map(rankOf);
  return a === b ? 0.85 : (a + b) / 36;
}

export function finishPoker(p: PokerState, fold?: 'dealer' | 'player') {
  let result = fold === 'dealer' ? 1 : -1;
  if (!fold) {
    const player = evaluatePokerHand([...p.playerCards, ...p.communityCards]);
    const dealer = evaluatePokerHand([...p.dealerCards, ...p.communityCards]);
    result = Math.sign(player.score - dealer.score);
    p.playerHandName = player.name;
    p.dealerHandName = dealer.name;
    p.dealerCardsHidden = false;
  }
  p.phase = 'showdown';
  p.callAmount = 0;
  p.canCheck = false;
  p.resultText = fold ? (fold === 'dealer' ? 'ディーラーがフォールド' : 'フォールド') :
    result > 0 ? '勝利' : result < 0 ? '敗北' : '引き分け';
  p.lastDelta = (result > 0 ? p.pot : result === 0 ? p.pot / 2 : 0) - p.playerBet;
}

// Bets are cumulative contributions. A raise is additional to the outstanding call.
export function advancePoker(p: PokerState, deck: PlayingCard[], raise: number, cashLeft: number) {
  p.playerBet += p.callAmount + raise;
  p.pot = p.playerBet + p.dealerBet;
  if (raise && Math.random() < (1 - strength(p)) * Math.min(0.85, raise / p.pot * 1.8)) {
    return finishPoker(p, 'dealer');
  }
  p.dealerBet = p.playerBet;
  p.pot = p.playerBet * 2;
  if (p.phase === 'river') return finishPoker(p);
  p.phase = p.phase === 'preflop' ? 'flop' : p.phase === 'flop' ? 'turn' : 'river';
  deck.pop(); // burn
  for (let i = 0; i < (p.phase === 'flop' ? 3 : 1); i++) p.communityCards.push(deck.pop()!);
  p.dealAnim = 0;
  p.playerHandName = evaluatePokerHand([...p.playerCards, ...p.communityCards]).name;
  const power = strength(p);
  p.callAmount = Math.random() < power * 0.7 ? Math.min(Math.floor(cashLeft), p.ante * (power > 0.65 ? 2 : 1)) : 0;
  p.canCheck = !p.callAmount;
  p.dealerBet += p.callAmount;
  p.currentBet = p.dealerBet;
  p.pot += p.callAmount;
  p.minRaise = Math.max(p.ante, p.callAmount);
}
