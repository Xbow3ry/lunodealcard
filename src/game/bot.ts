// Bot brain. It only ever sees a BotView (own hand, visible partner hand and public info).
import {
  Action,
  Card,
  Dir,
  Difficulty,
  MatchState,
  ModeId,
  Suit,
  SUITS,
  fitsPile,
  isNeutral,
  legalActions,
  resolveEffect,
} from './engine';

export interface BotView {
  seat: number;
  mode: ModeId;
  hand: Card[]; // own cards only
  partner: {seat:number; hand:Card[]} | null;
  stacking: boolean;
  sevenZero: boolean;
  legal: Action[];
  difficulty: Difficulty;
  seen: Card[];

  counts: number[];
  dir: Dir;
  teams: number[];
  drawn: number | null;
}

export function botView(s: MatchState, seat: number): BotView {
  const partner = s.teams.findIndex((team,i)=>i!==seat && team===s.teams[seat]);
  return {
    partner:partner<0 ? null : {seat:partner,hand:s.hands[partner].map(id=>s.cards[id])},
    stacking:s.rules.stacking, sevenZero:!!s.rules.sevenZero,
    seat,
    mode: s.mode,
    hand: s.hands[seat].map((id) => s.cards[id]),
    difficulty: s.rules.difficulty,
    seen: s.discard.map(id => s.cards[id]),
    legal: legalActions(s, seat),
    counts: s.hands.map((h) => h.length),
    dir: s.dir,
    teams: s.teams.slice(),
    drawn: s.drawnCardId,
  };
}

function scorePlay(v: BotView, card: Card, target: number | undefined, suit: Suit): number {
  const rest = v.hand.filter((c) => c.id !== card.id);
  if (rest.length === 0) return 10000;
  let score = rest.filter(c => fitsPile(c, card, suit)).length * 3;
  if (target !== undefined && target !== v.partner?.seat) score += (rest.length - v.counts[target]) * 5;
  if (isNeutral(card)) score -= rest.length > 2 ? 4 : 0;
  const eff = resolveEffect(v.teams.length, v.seat, v.dir, card.face);
  const victim = eff.victim;
  if (victim !== null) {
    const mate = v.teams[victim] === v.teams[v.seat];
    const weight = eff.penalty;
    if (mate) score -= 7 * weight;
    else if (v.counts[victim] <= 2) score += 7 * weight;
    else score += 1.5 * weight;
  }
  for (const sk of eff.skipped) {
    if (eff.victim === sk) continue;
    const mate = v.teams[sk] === v.teams[v.seat];
    if (mate) score -= 3;
    else if (v.counts[sk] <= 2) score += 4;
  }
  if (v.partner) {
    const next = card.face === 'P' && v.stacking ? eff.victim : eff.next;
    let partnerHand: Card[] | undefined = target === v.partner.seat ? rest : v.partner.hand;
    if (v.sevenZero && card.face === '0') {
      // Across-table partners receive a hidden hand from an opponent.
      partnerHand = undefined;
      const donor = (v.partner.seat - v.dir + v.counts.length) % v.counts.length;
      score += Math.max(-4, Math.min(4, v.partner.hand.length - v.counts[donor])) * 3;
    }
    if (partnerHand) {
      const fits = partnerHand.filter(c=>fitsPile(c,card,suit) &&
        !(c.face==='!' && partnerHand.length===1) &&
        !(c.face==='E' && partnerHand.some(other=>other.suit===suit))).length;
      if (next===v.partner.seat) {
        score += fits ? (partnerHand.length===1 ? 100 : 7) : -7;
      } else if (isNeutral(card)) {
        score += partnerHand.filter(c=>c.suit===suit).length * (partnerHand.length<=2 ? 5 : 1);
      }
    }
  }
  if (card.face === 'T' && v.teams.length > 2) {
    const nd = (v.dir * -1) as Dir;
    const nxt = (v.seat + nd + v.teams.length) % v.teams.length;
    if (v.teams[nxt] !== v.teams[v.seat] && v.counts[nxt] <= 2) score += 3;
  }
  if (v.difficulty === 'expert') {
    const nextIsAlly = v.teams[eff.next] === v.teams[v.seat];
    const visibleSuit = v.seen.filter(c => c.suit === suit).length + rest.filter(c => c.suit === suit).length;
    // Many visible cards of a color leave fewer copies for the next seat.
    score += (nextIsAlly ? -1 : 1) * visibleSuit * (v.counts[eff.next] <= 2 ? 0.9 : 0.25);
    if (rest.length === 1 && rest[0].face === '!') score -= 55;
    if (rest.length === 1 && (rest[0].face === '*' || fitsPile(rest[0], card, suit))) score += 11;
    if (nextIsAlly && v.counts[eff.next] === 1) score += 16;
    if (!nextIsAlly && v.counts[eff.next] === 1) score -= 12;
  }
  return score;
}

export function chooseBotAction(v: BotView, rand: () => number): Action {
  const plays = v.legal.filter((a): a is Extract<Action, { type: 'play' }> => a.type === 'play');
  const byType = (t: Action['type']) => v.legal.find((a) => a.type === t);
  if(byType('openingColor')) {
    const count=(s:Suit)=>v.hand.filter(c=>c.suit===s).length;
    const suit=SUITS.reduce((best,s)=>count(s)>count(best)?s:best);
    return v.legal.find(a=>a.type==='openingColor' && a.suit===suit)!;
  }
  if (byType('acceptFour')) {
    const actor = (v.seat - v.dir + v.counts.length) % v.counts.length;
    const odds = Math.min(.7, v.counts[actor] * .09);
    return byType(v.teams[actor] !== v.teams[v.seat] && rand() < odds ? 'challenge' : 'acceptFour')!;
  }
  if (plays.length === 0) {
    return (byType('draw') ?? byType('keep') ?? byType('pass') ?? v.legal[0]) as Action;
  }
  if (v.difficulty === 'easy') return plays[Math.floor(rand() * plays.length)];
  let best: Action | null = null;
  let bestScore = -Infinity;
  for (const a of plays) {
    const card = v.hand.find((c) => c.id === a.cardId)!;
    const suit = a.suit ?? card.suit!;
    const followUp = a.boost && v.hand.some(c => c.id !== card.id && fitsPile(c, card, suit) && (v.hand.length !== 2 || c.face !== '!'));
    const bonus = a.boost ? (followUp ? 18 : 2) : 0;
    const sc = scorePlay(v, card, a.target, suit) + bonus + rand() * 0.6;
    if (sc > bestScore) {
      bestScore = sc;
      best = a;
    }
  }
  if (v.drawn !== null) {
    // evaluating only the new card: keep it only if it is a neutral worth saving
    const card = v.hand.find((c) => c.id === v.drawn)!;
    if (bestScore < 9000 && isNeutral(card) && v.hand.length > 4 && rand() < 0.5) return byType('keep')!;
  }
  return best!;
}

export const BOT_SUITS = SUITS;
