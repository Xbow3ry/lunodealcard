// Pure LUNO! rules engine. No DOM, no timers, no animation knowledge.

export type Suit = 'C' | 'A' | 'M' | 'G';
export const SUITS: Suit[] = ['C', 'A', 'M', 'G'];
export type Face = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'H' | 'T' | 'P' | '*' | '!' | 'E';
export interface Card {
  id: number;
  suit: Suit | null;
  face: Face;
}
export type ModeId = 'duel' | 'partners' | 'ffa' | 'turbo';
export const MODE_IDS: ModeId[] = ['duel', 'partners', 'ffa', 'turbo'];
export type Dir = 1 | -1;


export const MODES: Record<ModeId, { seats: number; hand: number; partners: boolean }> = {
  duel: { seats: 2, hand: 7, partners: false },
  partners: { seats: 4, hand: 7, partners: true },
  ffa: { seats: 4, hand: 7, partners: false },
  turbo: { seats: 4, hand: 7, partners: false },
};

export const isNeutral = (c: Card) => c.face === '*' || c.face === 'E';
export const isDigit = (c: Card) => /^[0-9]$/.test(c.face);

export type Action =
  | { type: 'play'; matchId: string; token: number; seat: number; cardId: number; boost?: boolean; declareLuno?: boolean; target?: number; suit?: Suit }
  | { type:'openingColor'; suit:Suit; seat:number; matchId:string; token:number }
  | { type: 'draw' | 'keep' | 'pass' | 'call' | 'catch' | 'expire' | 'expose' | 'challenge' | 'acceptFour'; matchId: string; token: number; seat: number };

export interface GameEvent {
  key: 'play' | 'draw' | 'drawfail' | 'keep' | 'pass' | 'skip' | 'reverse' | 'penalty' | 'luno' | 'recycle' | 'win' | 'drawgame' | 'autoend' | 'jump' | 'rotateHands' | 'challengeWon' | 'challengeLost' | 'caught' | 'swap' | 'boost';
  seat?: number;
  cardId?: number;

  suit?: Suit;
  n?: number;
  ids?: number[];
  playable?: boolean;
  transfers?: {from:number; to:number; count:number}[];
}

export type Result =
  | { kind: 'win'; seat: number; team: number; winners: number[] }
  | { kind: 'draw' };

export type Difficulty = 'easy' | 'normal' | 'expert';
export interface TableRules { jumpIn?: boolean; sevenZero?: boolean; challengeFour?: boolean; swaps?: boolean; stacking: boolean; drawUntil: boolean; difficulty: Difficulty }
export const defaultRules: TableRules = { stacking: false, drawUntil: false, difficulty: 'normal' };

export interface MatchState {
  rules: TableRules;
  canJump?: boolean;
  pendingFour?: { actor: number; bluff: boolean; previous: Suit; held: number[] };
  debt: number;
  charge: number[];
  matchId: string;
  mode: ModeId;
  seats: number;
  teams: number[];
  cards: Card[];
  stock: number[]; // top = end
  discard: number[]; // top = end
  color: Suit;
  reactions: number[];
  exposed: boolean;
  hands: number[][];
  current: number;
  dir: Dir;
  phase: 'active' | 'finished';
  token: number;
  drawnCardId: number | null;
  failedDraw: boolean;
  passes: number;
  result: Result | null;
  dealer: number;
  dealOrder: { seat: number; cardId: number }[];
  opener: number;
  openingWild?: boolean;
  openingDraw?: number[];
  rng: number;
}

export class SetupError extends Error {}

/* ---------- seedable random stream (state is stored in the match) ---------- */
export function nextRand(s: number): [number, number] {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, s];
}
export function makeRand(seed: number): () => number {
  let s = seed | 0;
  return () => {
    const [v, n] = nextRand(s);
    s = n;
    return v;
  };
}
/** Fisher–Yates */
export function shuffled<T>(arr: T[], seed: number): [T[], number] {
  const a = arr.slice();
  let s = seed;
  for (let i = a.length - 1; i > 0; i--) {
    const [r, ns] = nextRand(s);
    s = ns;
    const j = Math.floor(r * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return [a, s];
}

export function buildDeck(swaps = false): Card[] {
  const cards: Card[] = [];
  let id = 0;
  for (const suit of SUITS) {
    cards.push({ id: id++, suit, face: '0' });
    for (let d = 1; d <= 9; d++) {
      for (let copy = 0; copy < 2; copy++) cards.push({ id: id++, suit, face: String(d) as Face });
    }
    for (const f of ['H', 'T', 'P'] as Face[]) {
      cards.push({ id: id++, suit, face: f });
      cards.push({ id: id++, suit, face: f });
    }
    if (swaps) cards.push({ id: id++, suit, face: '!' });
  }
  for (let i = 0; i < 4; i++) cards.push({ id: id++, suit: null, face: '*' });
  for (let i = 0; i < 4; i++) cards.push({ id: id++, suit: null, face: 'E' });
  return cards;
}

export function teamsFor(mode: ModeId): number[] {
  const { seats, partners } = MODES[mode];
  return Array.from({ length: seats }, (_, i) => (partners ? i % 2 : i));
}

export const step = (i: number, d: Dir, k: number, n: number) => (((i + d * k) % n) + n) % n;

function validateDeck(deck: Card[]): Card[] {
  if (![72,108,112].includes(deck.length)) throw new SetupError('unsupported deck size');
  const seen = new Set<number>();
  for (const c of deck) {
    if (c.id < 0 || !Number.isInteger(c.id) || c.id >= deck.length || seen.has(c.id)) throw new SetupError('deck ids must be unique');
    seen.add(c.id);
  }
  const byId = [...deck].sort((a, b) => a.id - b.id);
  return byId;
}

export interface CreateOpts {
  rules?: TableRules;
  mode: ModeId;
  seed: number;
  matchId?: string;
  /** Custom fixture. Cards are used as a stock in the listed order (last = top), unshuffled. */
  deck?: Card[];
  dealer?: number;
}

export function createMatch(opts: CreateOpts): MatchState {
  const def = MODES[opts.mode];
  const n = def.seats;
  let rng = opts.seed | 0;
  const cards = opts.deck ? validateDeck(opts.deck) : buildDeck(opts.rules?.swaps);
  let stock: number[];
  if (opts.deck) stock = opts.deck.map((c) => c.id);
  else {
    const r = shuffled(cards.map((c) => c.id), rng);
    stock = r[0];
    rng = r[1];
  }
  let dealer = opts.dealer ?? 0;
  if (opts.dealer === undefined) {
    const [r, s] = nextRand(rng);
    rng = s;
    dealer = Math.floor(r * n);
  }
  const hands: number[][] = Array.from({ length: n }, () => []);
  const dealOrder: { seat: number; cardId: number }[] = [];
  for (let pass = 0; pass < def.hand; pass++) {
    for (let j = 0; j < n; j++) {
      const seat = (dealer + 1 + j) % n;
      const cardId = stock.pop();
      if (cardId === undefined) throw new SetupError('deck exhausted while dealing');
      hands[seat].push(cardId);
      dealOrder.push({ seat, cardId });
    }
  }
  const skipped: number[] = [];
  let opener: number | undefined;
  while (opener === undefined) {
    const id = stock.pop();
    if (id === undefined) throw new SetupError('no eligible card available to start the discard pile');
    if (cards[id].face !== 'E' && cards[id].face !== '!') opener = id;
    else skipped.push(id);
  }
  if (skipped.length) [stock,rng] = shuffled([...stock,...skipped],rng);
  const first = step(dealer,1,1,n);
  const face = cards[opener].face;
  const openingDraw = face === 'P' ? stock.splice(-2).reverse() : [];
  hands[first].push(...openingDraw);
  return {
    matchId: opts.matchId ?? 'm' + Math.abs(opts.seed).toString(36) + Date.now().toString(36),
    rules: { ...defaultRules, ...opts.rules }, debt: 0, charge: Array(n).fill(opts.mode === "turbo" ? 1 : 0),
    mode: opts.mode,
    seats: n,
    teams: teamsFor(opts.mode),
    cards,
    stock,
    discard: [opener],
    openingWild: face === '*', openingDraw, color: cards[opener].suit ?? 'C', reactions: [], exposed: false,
    hands,
    current: face === 'T' ? dealer : (face === 'P' || face === 'H') ? step(first,1,1,n) : first,
    dir: face === 'T' ? -1 : 1,
    phase: 'active',
    token: 0,
    drawnCardId: null,
    failedDraw: false,
    passes: 0,
    result: null,
    dealer,
    dealOrder,
    opener,
    rng,
  };
}

/* ---------- legality ---------- */
export function topCard(s: MatchState): Card {
  const p = s.discard;
  return s.cards[p[p.length - 1]];
}

export function fitsPile(card: Card, top: Card, activeSuit: Suit): boolean {
  if (isNeutral(card)) return true;
  if (card.suit === activeSuit) return true;
  if (!isNeutral(top) && card.face === top.face) return true;
  return false;
}

export function canPlay(s: MatchState, seat: number, card: Card): boolean {
  if (s.debt) return card.face === 'P';
  if (card.face === '!' && s.hands[seat].length === 1) return false;
  if (card.face === 'E' && !s.rules.challengeFour && s.hands[seat].some(id => s.cards[id].suit === s.color)) return false;
  return fitsPile(card, topCard(s), s.color);
}

function canBoost(s: MatchState, seat: number, card: Card) {
  return s.mode === 'turbo' && s.charge[seat] === 2 && s.debt === 0 && s.drawnCardId === null && isDigit(card);
}
function gainCharge(s: MatchState, seat: number, amount: number) {
  if (s.mode === 'turbo') s.charge[seat] = Math.min(2, s.charge[seat] + amount);
}

export function jumpActions(s: MatchState, seat:number): Action[] {
  if (!s.rules.jumpIn || !s.canJump || seat === s.current || !s.hands[seat] || s.phase!=='active' || s.reactions.length || s.debt || s.pendingFour) return [];
  const top=topCard(s);
  if (!s.hands[seat].some(id=>s.cards[id].face===top.face && s.cards[id].suit===top.suit)) return [];
  return legalActions({...s,current:seat},seat).filter(a=>a.type==='play' && !a.boost && s.cards[a.cardId].face===top.face && s.cards[a.cardId].suit===top.suit);
}
export function legalActions(s: MatchState, seat: number): Action[] {
  if (s.phase !== 'active' || s.reactions.length || seat !== s.current) return [];
  const base = { matchId: s.matchId, token: s.token, seat };
  if (s.openingWild) return SUITS.map(suit=>({...base,type:'openingColor',suit}));
  if (s.pendingFour) return [{ type:'acceptFour', ...base }, { type:'challenge', ...base }];
  const out: Action[] = [];
  const ids = s.drawnCardId !== null ? [s.drawnCardId] : s.hands[seat];
  for (const id of ids) {
    const card = s.cards[id];
    if (canBoost(s, seat, card) && !(s.rules.sevenZero && card.face === '7' && s.hands[seat].length > 1)) out.push({type: 'play', ...base, cardId: id, boost: true});
    if (!canPlay(s, seat, card)) continue;
    if (card.face === '!' || (s.rules.sevenZero && card.face === '7' && s.hands[seat].length > 1)) {
      if (s.hands[seat].length > 1) s.teams.forEach((team, target) => {
        if (card.face === '7' ? target !== seat : team !== s.teams[seat]) out.push({ type: 'play', ...base, cardId: id, target });
      });
    } else if (isNeutral(card)) {
      for (const suit of SUITS) out.push({ type: 'play', ...base, cardId: id, suit });
    } else out.push({ type: 'play', ...base, cardId: id });
  }
  if (s.drawnCardId !== null) out.push({ type: 'keep', ...base });
  else if (!s.failedDraw) out.push({ type: 'draw', ...base });
  else if (out.length === 0) out.push({ type: 'pass', ...base });
  return out;
}

/* ---------- effects ---------- */
export interface Effect {
  next: number;
  dir: Dir;
  victim: number | null;
  penalty: number;
  skipped: number[];
}
export function resolveEffect(seats: number, actor: number, dir: Dir, face: Face): Effect {
  const st = (k: number, d: Dir = dir) => step(actor, d, k, seats);
  switch (face) {
    case 'H':
      return { next: st(2), dir, victim: null, penalty: 0, skipped: [st(1)] };
    case 'T': {
      const nd = (dir * -1) as Dir;
      if (seats === 2) return { next: actor, dir: nd, victim: null, penalty: 0, skipped: [st(1, nd)] };
      return { next: st(1, nd), dir: nd, victim: null, penalty: 0, skipped: [] };
    }
    case 'P':
    case 'E':
      return { next: st(2), dir, victim: st(1), penalty: face === 'P' ? 2 : 4, skipped: [st(1)] };
    default:
      return { next: st(1), dir, victim: null, penalty: 0, skipped: [] };
  }
}

function clone(s: MatchState): MatchState {
  return {
    ...s,
    stock: s.stock.slice(),
    discard: s.discard.slice(),
    reactions: s.reactions.slice(),
    charge: s.charge.slice(),
    hands: s.hands.map((h) => h.slice()),
  };
}

/** Draw up to n cards for seat, recycling older discards as needed. Mutates ns. */
function drawCards(ns: MatchState, seat: number, n: number, events: GameEvent[]): number[] {
  const got: number[] = [];
  for (let i = 0; i < n; i++) {
    if (ns.stock.length === 0) {
      const older = ns.discard.slice(0, -1);
      if (older.length === 0) break;
      const [sh, r] = shuffled(older, ns.rng);
      ns.rng = r;
      ns.stock = sh;
      ns.discard = ns.discard.slice(-1);
      events.push({ key: 'recycle' });
    }
    const id = ns.stock.pop()!;
    ns.hands[seat].push(id);
    got.push(id);
  }
  return got;
}

export type ApplyResult =
  | { ok: true; state: MatchState; events: GameEvent[] }
  | { ok: false; error: string; state: MatchState; events: GameEvent[] };

function advance(ns: MatchState, next: number) {
  ns.current = next;
  ns.drawnCardId = null;
  ns.failedDraw = false;
  ns.token++;
}

function finishWin(ns: MatchState, seat: number, events: GameEvent[]) {
  const team = ns.teams[seat];
  const winners = ns.teams.map((t, i) => (t === team ? i : -1)).filter((i) => i >= 0);
  ns.result = { kind: 'win', seat, team, winners };
  ns.phase = 'finished';
  ns.token++;
  events.push({ key: 'win', seat });
}

export function applyAction(s: MatchState, a: Action): ApplyResult {
  const rej = (error: string): ApplyResult => ({ ok: false, error, state: s, events: [] });
  if (a.matchId !== s.matchId) return rej('match');
  if (s.phase !== 'active') return rej('phase');
  if (a.token !== s.token) return rej('stale');
  if (s.reactions.length) {
    const atRisk = s.reactions[0];
    if (a.type === 'expose' && a.seat === -1 && !s.exposed) return { ok: true, state: { ...s, exposed: true, token: s.token + 1 }, events: [] };
    const isCatch = s.exposed && a.type === 'catch' && Number.isInteger(a.seat) && a.seat >= 0 && a.seat < s.seats && s.teams[a.seat] !== s.teams[atRisk];
    if (!(isCatch || (a.type === 'call' && a.seat === atRisk) || (a.type === 'expire' && a.seat === -1))) return rej('reaction');
    const ns = clone(s);
    const events: GameEvent[] = [];
    if (isCatch) {
      const ids = drawCards(ns, atRisk, 2, events);
      if (ids.length) gainCharge(ns, atRisk, 2);
      events.push({ key: 'caught', seat: atRisk }, { key: 'penalty', seat: atRisk, ids, n: ids.length });
    } else if (a.type === 'call') events.push({ key: 'luno', seat: atRisk });
    ns.exposed = false;
    ns.reactions.shift();
    ns.token++;
    return { ok: true, state: ns, events };
  }
  if (a.seat !== s.current) {
    if (a.type !== 'play' || !jumpActions(s,a.seat).some(j=>j.type==='play' && j.cardId===a.cardId && j.suit===a.suit && j.target===a.target && !a.boost)) return rej('actor');
    const jump = applyAction({...s,current:a.seat},a);
    if(jump.ok) jump.events.unshift({key:'jump',seat:a.seat});
    return jump;
  }
  const n = s.seats;
  const events: GameEvent[] = [];

  if (s.openingWild) {
    if(a.type!=='openingColor' || !SUITS.includes(a.suit)) return rej('color');
    return {ok:true,state:{...s,openingWild:false,color:a.suit,token:s.token+1},events:[]};
  }
  if (s.pendingFour) {
    if (a.type !== 'acceptFour' && a.type !== 'challenge') return rej('challenge');
    const ns = clone(s);
    const { actor, bluff } = s.pendingFour;
    const caught = a.type === 'challenge' && bluff;
    const victim = caught ? actor : a.seat;
    const ids = drawCards(ns, victim, a.type === 'challenge' && !caught ? 6 : 4, events);
    if (a.type === 'challenge') events.push({key:caught ? 'challengeWon' : 'challengeLost',seat:a.seat});
    if (ids.length) gainCharge(ns,victim,2);
    if (!caught) events.push({key:'skip',seat:a.seat});
    events.push({key:'penalty', seat:victim, ids, n:ids.length});
    ns.pendingFour = undefined; ns.canJump = false;
    advance(ns,caught ? a.seat : step(a.seat,s.dir,1,n));
    if (ns.hands[actor].length === 0) finishWin(ns,actor,events);
    return {ok:true,state:ns,events};
  }
  if (a.type === 'play') {
    if (!s.hands[a.seat].includes(a.cardId)) return rej('owner');
    if (s.drawnCardId !== null && s.drawnCardId !== a.cardId) return rej('drawn');
    const card = s.cards[a.cardId];
    if (!card) return rej('owner');
    if (!(a.boost ? canBoost(s, a.seat, card) : canPlay(s, a.seat, card))) return rej('dest');
    if (card.face === '!' && (s.hands[a.seat].length < 2 || a.target === undefined || !s.hands[a.target] || s.teams[a.target] === s.teams[a.seat])) return rej('target');
    const sevenSwap = !!s.rules.sevenZero && card.face === '7' && s.hands[a.seat].length > 1;
    if (sevenSwap && (a.boost || a.target === undefined || !s.hands[a.target] || a.target === a.seat)) return rej('target');
    let suit: Suit;
    if (isNeutral(card)) {
      if (!a.suit || !SUITS.includes(a.suit)) return rej('suit');
      suit = a.suit;
    } else suit = card.suit!;
    const ns = clone(s);
    ns.hands[a.seat] = ns.hands[a.seat].filter((x) => x !== a.cardId);
    ns.canJump = true;
    ns.discard.push(a.cardId);
    ns.color = suit;
    ns.passes = 0;
    events.push({ key: 'play', seat: a.seat, cardId: a.cardId, suit });
    if (card.face === '!' || sevenSwap) {
      const target = a.target!;
      [ns.hands[a.seat], ns.hands[target]] = [ns.hands[target], ns.hands[a.seat]];
      events.push({ key: 'swap', seat: target, transfers:[
        {from:a.seat,to:target,count:ns.hands[target].length},
        {from:target,to:a.seat,count:ns.hands[a.seat].length},
      ] });
    }
    if (ns.rules.sevenZero && card.face === '0' && ns.hands[a.seat].length) {
      const before = ns.hands;
      ns.hands = before.map((_,i)=>before[step(i,s.dir,-1,n)]);
      events.push({key:'rotateHands',transfers:before.map((hand,from)=>({from,to:step(from,s.dir,1,n),count:hand.length}))});
    }
    if (a.boost) {
      ns.charge[a.seat] = 0;
      events.push({key:'boost', seat:a.seat});
    } else gainCharge(ns, a.seat, 1);
    const left = ns.hands[a.seat].length;
    const declared = a.declareLuno && s.hands[a.seat].length === 2 && left === 1;
    if (declared) events.push({key:'luno',seat:a.seat});
    const eff = resolveEffect(n, a.seat, s.dir, card.face);
    if (eff.dir !== s.dir) events.push({ key: 'reverse' });
    ns.dir = eff.dir;
    if (card.face === 'E' && s.rules.challengeFour) {
      ns.pendingFour = {actor:a.seat, previous:s.color, held:ns.hands[a.seat].slice(), bluff:s.hands[a.seat].some(id=>s.cards[id].suit===s.color)};
      advance(ns,step(a.seat,s.dir,1,n));
      if (left === 1 && !declared) ns.reactions = [a.seat];
      return {ok:true,state:ns,events};
    }
    const delayPenalty = ns.rules.stacking && card.face === 'P' && left > 0;
    if (!delayPenalty) for (const sk of eff.skipped) events.push({ key: 'skip', seat: sk });
    if (delayPenalty) ns.debt += 2;
    if (eff.victim !== null && !delayPenalty) {
      const amount = eff.penalty + ns.debt;
      const ids = drawCards(ns, eff.victim, amount, events);
      if (ids.length) gainCharge(ns, eff.victim, 2);
      ns.debt = 0;
      events.push({ key: 'penalty', seat: eff.victim, n: amount, ids });
    }
    if (left === 0) {
      ns.drawnCardId = null;
      ns.failedDraw = false;
      finishWin(ns, a.seat, events);
    } else {
      advance(ns, a.boost ? a.seat : delayPenalty ? eff.victim! : eff.next);
      ns.reactions = Array.from({ length: n }, (_, offset) => (a.seat + offset) % n)
        .filter(seat => !(declared && seat === a.seat) && s.hands[seat].length >= 2 && ns.hands[seat].length === 1);
    }
    return { ok: true, state: ns, events };
  }

  if (a.type === 'draw') {
    if (s.drawnCardId !== null || s.failedDraw) return rej('draw');
    const ns = clone(s);
    ns.canJump = false;
    if (s.debt) {
      const ids = drawCards(ns, a.seat, s.debt, events);
      if (ids.length) gainCharge(ns, a.seat, 2);
      ns.debt = 0;
      ns.passes = 0;
      events.push({ key: 'penalty', seat: a.seat, n: ids.length, ids }, { key: 'skip', seat: a.seat });
      advance(ns, step(a.seat, s.dir, 1, n));
      return { ok: true, state: ns, events };
    }
    let ids = drawCards(ns, a.seat, 1, events);
    while (ns.rules.drawUntil && ids.length && !canPlay(ns, a.seat, ns.cards[ids[0]])) {
      events.push({ key: 'draw', seat: a.seat, ids, n: 1, playable: false });
      ns.passes = 0;
      ids = drawCards(ns, a.seat, 1, events);
    }
    if (ids.length === 0) {
      ns.failedDraw = true;
      ns.token++;
      events.push({ key: 'drawfail', seat: a.seat });
      return { ok: true, state: ns, events };
    }
    ns.passes = 0;
    const playable = canPlay(ns, a.seat, ns.cards[ids[0]]);
    events.push({ key: 'draw', seat: a.seat, ids, n: 1, playable });
    if (playable) {
      ns.drawnCardId = ids[0];
      ns.token++;
    } else {
      events.push({ key: 'autoend', seat: a.seat, cardId: ids[0] });
      advance(ns, step(a.seat, s.dir, 1, n));
    }
    return { ok: true, state: ns, events };
  }

  if (a.type === 'keep') {
    if (s.drawnCardId === null) return rej('keep');
    const ns = clone(s);
    ns.passes = 0;
    events.push({ key: 'keep', seat: a.seat });
    advance(ns, step(a.seat, s.dir, 1, n));
    return { ok: true, state: ns, events };
  }

  if (a.type === 'pass') {
    if (!s.failedDraw || s.drawnCardId !== null) return rej('pass');
    const hasPlay = s.hands[a.seat].some(id => canPlay(s, a.seat, s.cards[id]));
    if (hasPlay) return rej('pass');
    const ns = clone(s);
    ns.passes = s.passes + 1;
    events.push({ key: 'pass', seat: a.seat });
    if (ns.passes >= n) {
      ns.result = { kind: 'draw' };
      ns.phase = 'finished';
      ns.token++;
      events.push({ key: 'drawgame' });
    } else advance(ns, step(a.seat, s.dir, 1, n));
    return { ok: true, state: ns, events };
  }
  return rej('type');
}

/* ---------- outcome queries ---------- */
export const getResult = (s: MatchState) => s.result;
export const isFinished = (s: MatchState) => s.phase === 'finished';
export const handCounts = (s: MatchState) => s.hands.map((h) => h.length);
export function totalCards(s: MatchState): number {
  return s.stock.length + s.discard.length + s.hands.reduce((a, h) => a + h.length, 0);
}
export function parseCode(code: string, id = -1): Card {
  if (code === '*' || code === 'E') return { id, suit: null, face: code };
  return { id, suit: code[0] as Suit, face: code[1] as Face };
}
