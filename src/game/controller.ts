// One controller per match. Owns scheduling, bot turns, presentation queue. Rules live in engine.ts.
import { Action, Card, GameEvent, MatchState, ModeId, MODES, TableRules, jumpActions, SetupError, Suit, applyAction, createMatch, makeRand } from './engine';
import { botView, chooseBotAction } from './bot';
import { cue } from '../audio';
import type { Pace } from '../settings';

export interface RosterEntry {
  name: string;
  bot: boolean;
  motif: number;
  hue: number;
  hue2: number;
}
export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}
export interface Flight {
  id: number;
  cardId: number | null; // real card that is hidden at its destination until the flight ends
  card: Card | null; // what gets drawn (null = card back only)
  from: Rect;
  to: Rect;
  startBack: boolean;
  endBack: boolean;
  dur: number;
  delay: number;
  rot: number;
  recipient?: number;
  previousColor?: Suit;
  transfer?: {from:number; to:number; count:number};
}
export interface LogEntry {
  id: number;
  key: string;
  turnToken?: number;
  seat?: number;
  cardId?: number;
  pile?: number;
  suit?: Suit;
  n?: number;
}
export interface Announce {
  kind: 'turn' | 'drew' | 'noFit' | 'win' | 'draw' | 'luno';
  seat?: number;
  cardId?: number;
  n: number;
}
export interface Snapshot {
  state: MatchState;
  phase: 'dealing' | 'active' | 'result';
  dealt: number;
  seqLen: number;
  flights: Flight[];
  log: LogEntry[];
  fxSkip: { seat: number; n: number } | null;
  luno: { seat: number; n: number } | null;
  announce: Announce | null;
  hintActive: boolean;
  jumpWindow: { remaining:number; duration:number; waiting:boolean } | null;
  reactionWindow: { remaining:number; duration:number } | null;
  paused: boolean;
}
export interface Measure {
  card(cardId: number): Rect | null;
  pile(): Rect | null;
  stock(): Rect | null;
  hand(seat: number): Rect | null;
}
export interface RuntimeSettings {
  reduceMotion: boolean;
  pace: Pace;
}

function freshSeed(): number {
  try {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return a[0] | 0;
  } catch {
    return (Math.random() * 4294967296) | 0;
  }
}

export class MatchController {
  state: MatchState;
  readonly mode: ModeId;
  readonly roster: RosterEntry[];
  private settings: RuntimeSettings;
  private measure: Measure | null = null;
  private listeners = new Set<() => void>();
  private snap!: Snapshot;
  private phase: Snapshot['phase'] = 'dealing';
  private dealt = 0;
  private flights: Flight[] = [];
  private flightSeq = 0;
  private log: LogEntry[] = [];
  private logSeq = 0;
  private fxSkip: Snapshot['fxSkip'] = null;
  private luno: Snapshot['luno'] = null;
  private announce: Announce | null = null;
  private announceN = 0;
  private humanActed = false;
  private started = false;
  private disposed = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private cosmeticTimers = new Set<ReturnType<typeof setTimeout>>();
  private gen = 0;
  private pauseReasons = new Set<string>();
  private extra = 0;
  private botRand: () => number;
  private seqLen: number;
  private jumpPlan: { token:number; duration:number; remaining:number; since:number|null; bot?:Action } | null = null;
  private jumpHoldToken: number | null = null;
  private onVis = () => this.setPaused('hidden', document.hidden);

  constructor(mode: ModeId, roster: RosterEntry[], settings: RuntimeSettings, rules: TableRules) {
    this.mode = mode;
    this.roster = roster;
    this.settings = settings;
    let st: MatchState | null = null;
    let seed = freshSeed();
    for (let i = 0; i < 5 && !st; i++) {
      try {
        st = createMatch({ mode, seed, rules: { jumpIn: rules.jumpIn, sevenZero: rules.sevenZero, challengeFour: rules.challengeFour, swaps: rules.swaps, stacking: rules.stacking, drawUntil: rules.drawUntil, difficulty: rules.difficulty } });
      } catch (e) {
        if (!(e instanceof SetupError)) throw e;
        seed = freshSeed();
      }
    }
    if (!st) throw new SetupError('setup failed');
    this.state = st;
    this.seqLen = st.dealOrder.length + 1;
    // bot randomness is its own stream, independent of the deck stream
    this.botRand = makeRand(seed ^ 0x9e3779b9);
    document.addEventListener('visibilitychange', this.onVis);
    if (document.hidden) this.pauseReasons.add('hidden');
    this.snap = this.build();
  }

  /* ---------- store ---------- */
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  getSnapshot = () => this.snap;
  private build(): Snapshot {
    return {
      state: this.state,
      phase: this.phase,
      dealt: this.dealt,
      seqLen: this.seqLen,
      flights: this.flights,
      log: this.log,
      fxSkip: this.fxSkip,
      luno: this.luno,
      announce: this.announce,
      hintActive: !this.humanActed && this.phase === 'active' && this.state.phase === 'active' && this.state.current === 0,
      paused: this.pauseReasons.size > 0,
      reactionWindow: this.state.reactions.length && this.reactionTimer?.token===this.state.token ? {
        remaining:this.reactionTimer.remaining,
        duration:this.reactionTimer.duration,
      } : null,
      jumpWindow: this.jumpPlan?.token===this.state.token && jumpActions(this.state,0).length ? {
        remaining: this.jumpPlan.remaining,
        duration: this.jumpPlan.duration,
        waiting: this.jumpHoldToken===this.state.token,
      } : null,
    };
  }
  private notify() {
    if (this.disposed) return;
    this.snap = this.build();
    this.listeners.forEach((l) => l());
  }
  setMeasure(m: Measure | null) {
    this.measure = m;
  }

  /* ---------- lifecycle ---------- */
  private get turbo() {
    return this.mode === 'turbo';
  }
  start() {
    if (this.started || this.disposed) return;
    this.started = true;
    cue('shuffle');
    if (this.settings.reduceMotion) this.dealt = this.seqLen;
    this.notify();
    this.schedule();
  }
  dispose() {
    this.disposed = true;
    this.gen++;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.cosmeticTimers.forEach((t) => clearTimeout(t));
    this.cosmeticTimers.clear();
    document.removeEventListener('visibilitychange', this.onVis);
    this.listeners.clear();
    this.measure = null;
  }
  setPaused(reason: string, on: boolean) {
    if (this.disposed) return;
    const had = this.pauseReasons.has(reason);
    if (on === had) return;
    if (on) {
      this.pauseReasons.add(reason);
      if (reason === 'hidden') this.flights = [];
    } else this.pauseReasons.delete(reason);
    this.schedule();
    this.notify();
  }

  private cosmetic(fn: () => void, ms: number) {
    const t = setTimeout(() => {
      this.cosmeticTimers.delete(t);
      if (!this.disposed) fn();
    }, ms);
    this.cosmeticTimers.add(t);
  }

  private botDelay(): number {
    const r = Math.random();
    const base = (this.turbo ? 1500 : 1700) + r * 750;
    const extra = this.extra;
    this.extra = 0;
    const multiplier = {calm:1.55,regular:1,quick:.72}[this.settings.pace];
    return base * multiplier + extra;
  }

  private reactionTimer: { token: number; action: Action; duration:number; remaining: number; since: number | null } | null = null;

  private planReaction() {
    const { token, matchId, reactions, exposed, teams } = this.state;
    const atRisk = reactions[0];
    let type: 'expose' | 'expire' | 'call' | 'catch' = exposed ? 'expire' : 'expose';
    let seat = -1;
    let remaining = exposed ? 2400 : 1550;
    if (!exposed && atRisk !== 0 && this.botRand() < 0.85) {
      type = 'call';
      seat = atRisk;
      remaining = 900 + this.botRand() * 450;
    } else if (exposed) {
      const opponents = teams.map((_, i) => i).filter(i => i !== 0 && teams[i] !== teams[atRisk]);
      if (opponents.length && this.botRand() < 0.75) {
        type = 'catch';
        seat = opponents[Math.floor(this.botRand() * opponents.length)];
        remaining = 1450 + this.botRand() * 550;
      }
    }
    if (this.settings.pace==='calm') remaining *= 1.35;
    return { token, action: { type, seat, matchId, token } as Action, duration:remaining, remaining, since: null as number | null };
  }

  holdJump(token:number|null) {
    if (this.disposed || this.jumpHoldToken===token) return;
    this.jumpHoldToken=token;
    this.schedule();
    this.notify();
  }

  private schedule() {
    if (this.jumpPlan?.since != null) {
      this.jumpPlan.remaining = Math.max(0,this.jumpPlan.remaining-(performance.now()-this.jumpPlan.since));
      this.jumpPlan.since = null;
    }
    if (this.reactionTimer && this.reactionTimer.since !== null) {
      this.reactionTimer.remaining = Math.max(0, this.reactionTimer.remaining - (performance.now() - this.reactionTimer.since));
      this.reactionTimer.since = null;
    }
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.gen++;
    if (this.disposed || !this.started || this.pauseReasons.size > 0) return;
    const gen = this.gen;
    const run = (fn: () => void, ms: number) => {
      this.timer = setTimeout(() => {
        if (gen !== this.gen || this.disposed) return;
        this.timer = null;
        fn();
      }, ms);
    };
    const reduce = this.settings.reduceMotion;
    if (this.phase === 'dealing') {
      if (this.dealt < this.seqLen) run(() => this.dealTick(), this.turbo ? 26 : 42);
      else run(() => this.endDeal(), reduce ? 200 : this.turbo ? 300 : 420);
    } else if (this.phase === 'active') {
      if (this.flights.length) return;
      if (this.state.phase === 'finished') run(() => this.showResult(), reduce ? 250 : 1320);
      else if (this.state.reactions.length) {
        if (this.reactionTimer?.token !== this.state.token) this.reactionTimer = this.planReaction();
        const plan = this.reactionTimer;
        plan.since = performance.now();
        run(() => { this.apply(plan.action); this.notify(); }, plan.remaining);
      } else {
        if (this.jumpPlan?.token !== this.state.token) {
          const human = jumpActions(this.state,0).length > 0;
          const bots = this.state.hands.flatMap((_,i)=>i ? jumpActions(this.state,i) : []);
          const bot = bots.length && this.botRand()<.65 ? bots[Math.floor(this.botRand()*bots.length)] : undefined;
          const duration = human ? (this.settings.pace==='calm' ? 3500 : 2600) : bot ? 980+this.botRand()*480 : 0;
          this.jumpPlan = {token:this.state.token,remaining:duration,duration,since:null,bot};
        }
        const plan = this.jumpPlan;
        if (this.state.canJump && plan.remaining > 0) {
          if (this.jumpHoldToken===this.state.token) return;
          plan.since=performance.now();
          run(() => {
            plan.remaining=0;
            plan.since=null;
            if (plan.bot && this.apply(plan.bot)) {
              this.notify();
              return;
            }
            this.state={...this.state,canJump:false};
            this.schedule();
            this.notify();
          },plan.remaining);
        } else if (this.state.current !== 0) {
          run(() => this.botStep(),this.botDelay());
        }
      }
    }
  }

  private dealTick() {
    const i = this.dealt;
    const st = this.state;
    const dealOrder = st.dealOrder;
    const reduce = this.settings.reduceMotion;
    if (i < dealOrder.length) {
      const { seat, cardId } = dealOrder[i];
      this.fly({
        cardId: seat === 0 ? cardId : null,
        card: seat === 0 ? st.cards[cardId] : null,
        from: this.measure?.stock() ?? null,
        to: this.measure?.hand(seat) ?? null,
        startBack: true,
        endBack: seat !== 0,
        dur: this.turbo ? 240 : 340,
      });
    } else {
      const id = st.opener;
      this.fly({
        cardId: id,
        card: st.cards[id],
        from: this.measure?.stock() ?? null,
        to: this.measure?.pile() ?? null,
        startBack: true,
        endBack: false,
        dur: this.turbo ? 260 : 380,
      });
    }
    this.dealt = i + 1;
    if (!reduce && i % 3 === 0) cue('deal');
    this.notify();
    this.schedule();
  }

  private endDeal() {
    this.phase = 'active';
    this.log = [...this.log, { id: ++this.logSeq, key: 'deal' }];
    const st=this.state;
    const first=(st.dealer+1)%st.seats;
    const face=st.cards[st.opener].face;
    if(face==='P') this.onEvents([{key:'penalty',seat:first,ids:st.openingDraw},{key:'skip',seat:first}],null);
    if(face==='H') this.onEvents([{key:'skip',seat:first}],null);
    if(face==='T') this.onEvents([{key:'reverse'}],null);
    this.setAnnounce({ kind: 'turn', seat: this.state.current });
    this.notify();
    this.schedule();
  }

  private showResult() {
    this.phase = 'result';
    cue('finish');
    this.notify();
    this.schedule();
  }

  private setAnnounce(a: Omit<Announce, 'n'>) {
    this.announce = { ...a, n: ++this.announceN };
  }

  /* ---------- actions ---------- */
  humanAction(a: Action, origin?:Rect): boolean {
    if (this.disposed || this.phase !== 'active' || this.pauseReasons.size > 0 || this.flights.length) return false;
    if (a.seat !== 0) return false;
    const ok = this.apply(a,origin);
    if (ok) this.humanActed = true;
    this.notify();
    return ok;
  }

  private botStep() {
    const st = this.state;
    if (this.disposed || this.phase !== 'active' || st.phase !== 'active' || st.current === 0) return;
    const action = chooseBotAction(botView(st, st.current), this.botRand);
    this.apply(action);
    this.notify();
  }

  private apply(action: Action, origin?:Rect): boolean {
    const srcRect = action.type === 'play' && action.seat === 0 ? origin ?? this.measure?.card(action.cardId) ?? null : null;
    const res = applyAction(this.state, action);
    if (!res.ok) return false;
    const previousColor = this.state.color;
    this.state = res.state;
    this.onEvents(res.events, srcRect, previousColor);
    this.schedule();
    return true;
  }

  private addLog(e: Omit<LogEntry, 'id'>) {
    this.log = [...this.log, { ...e, turnToken:this.state.token, id: ++this.logSeq }].slice(-60);
  }

  private fly(f: {
    cardId: number | null;
    card: Card | null;
    from: Rect | null;
    to: Rect | null;
    startBack: boolean;
    endBack: boolean;
    dur: number;
    delay?: number;
    recipient?: number;
    previousColor?: Suit;
    transfer?: Flight['transfer'];
  }) {
    if (this.settings.reduceMotion || document.hidden || !f.from || !f.to) return;
    const flight: Flight = {
      id: ++this.flightSeq,
      cardId: f.cardId,
      card: f.card,
      from: f.from,
      to: f.to,
      startBack: f.startBack,
      endBack: f.endBack,
      dur: f.dur,
      delay: f.delay ?? 0,
      recipient: f.recipient,
      previousColor:f.previousColor,
      transfer:f.transfer,
      rot: Math.random() * 10 - 5,
    };
    this.flights = [...this.flights, flight];
    this.cosmetic(() => {
      this.flights = this.flights.filter((x) => x.id !== flight.id);
      if (this.phase === 'active' && this.flights.length === 0) this.schedule();
      this.notify();
    }, flight.dur + flight.delay + 80);
  }

  private deliverCards(seat:number, cards:number[], lead:number, sound:'draw'|'penalty') {
    if (!cards.length) return;
    const visible = seat === 0 || (this.mode === 'partners' && seat === 2);
    const from = this.measure?.stock() ?? null;
    const to = this.measure?.hand(seat) ?? null;
    const animate = !this.settings.reduceMotion && !document.hidden && !!from && !!to;
    // Keep large bursts readable and cap the launch interval regardless of hand size.
    const stagger = Math.min(135,700 / Math.max(1,cards.length-1));
    const baseDelay = animate ? lead : 0;
    this.cosmetic(()=>cue(sound),baseDelay);
    cards.forEach((id,index)=>{
      this.fly({
        from,to,cardId:id,card:visible ? this.state.cards[id] : null,recipient:seat,
        startBack:true,endBack:!visible,dur:this.turbo ? 440 : 505,
        delay:baseDelay + index*stagger,
      });
      if (animate && index>0 && index<5) this.cosmetic(()=>cue('draw'),baseDelay+index*stagger);
    });
  }

  private onEvents(events: GameEvent[], srcRect: Rect | null, previousColor?:Suit) {
    const st = this.state;
    const dur = this.turbo ? 580 : 720;
    const draws = events.filter(event => event.key === 'draw');
    const played = events.find(event => event.key === 'play');
    let heavy = false;
    for (const e of events) {
      switch (e.key) {
        case 'play': {
          const card = st.cards[e.cardId!];
          const neutral = card.suit === null;
          if (neutral) heavy = true;
          this.addLog({ key: neutral ? 'playN' : 'play', seat: e.seat, cardId: e.cardId, suit: e.suit });
          this.fly({
            cardId: e.cardId!,
            card,
            previousColor,
            from: e.seat === 0 ? srcRect : this.measure?.hand(e.seat!) ?? null,
            to: this.measure?.pile() ?? null,
            startBack: e.seat !== 0 && !(this.mode === "partners" && e.seat === 2),
            endBack: false,
            dur,
          });
          const flight=this.flights.find(f=>f.cardId===e.cardId && f.previousColor!==undefined);
          const landed = flight ? flight.dur + 80 : 0;
          this.cosmetic(()=>cue('play'),landed);
          const special = ({H:'skip', P:'two', E:'four', '*':'wild', '!':'seven', ...(st.rules.sevenZero ? {'7':'seven','0':'zero'} : {})} as const)[card.face as 'H'];
          if(special) {
            heavy=true;
            this.cosmetic(()=>cue(special),landed + 95);
          }
          break;
        }
        case 'draw': {
          if (e !== draws[0]) break;
          const ids = draws.flatMap(draw => draw.ids ?? []);
          this.addLog({ key: 'draw', seat: e.seat, n: ids.length });
          this.deliverCards(e.seat!,ids,0,'draw');
          break;
        }
        case 'autoend':
          if (e.seat === 0) this.setAnnounce({ kind: 'noFit', cardId: e.cardId });
          break;
        case 'penalty': {
          heavy = true;
          const ids = e.ids ?? [];
          this.addLog({ key: 'penalty', seat: e.seat, n: ids.length });
          this.deliverCards(e.seat!,ids,played ? dur + 100 : 0,'penalty');
          break;
        }
        case 'skip': {
          heavy = true;
          this.addLog({ key: 'skip', seat: e.seat });
          const n = this.logSeq;
          const show = () => {
            this.fxSkip={seat:e.seat!,n};
            this.cosmetic(()=>{
              if (this.fxSkip?.n!==n) return;
              this.fxSkip=null;
              this.notify();
            },1150);
          };
          const flight=played && this.flights.find(f=>f.cardId===played.cardId && f.previousColor!==undefined);
          if (flight) this.cosmetic(()=>{show();this.notify();},flight.dur+80);
          else show();
          break;
        }
        case 'reverse':
          if (!played) cue('reverse');
          heavy = true;
          this.addLog({ key: 'reverse' });
          break;
        case 'luno': {
          heavy = true;
          const n = (this.luno?.n ?? 0) + 1;
          this.luno = { seat: e.seat!, n };
          this.addLog({ key: 'luno', seat: e.seat });
          this.setAnnounce({ kind: 'luno', seat: e.seat });
          cue('luno');
          this.cosmetic(() => {
            if (this.luno?.n === n) {
              this.luno = null;
              this.notify();
            }
          }, 1700);
          break;
        }
        case 'boost':
          heavy = true; cue('boost'); this.addLog({key:e.key, seat:e.seat}); break;
        case 'challengeWon':
        case 'challengeLost':
          cue(e.key); this.addLog({key:e.key,seat:e.seat}); break;
        case 'rotateHands':
        case 'swap': {
          this.addLog({key:e.key,seat:e.seat});
          const delay = dur + 100;
          for(const transfer of e.transfers ?? []) {
            this.fly({cardId:null,card:null,startBack:false,endBack:false,transfer,
              from:this.measure?.hand(transfer.from) ?? null,to:this.measure?.hand(transfer.to) ?? null,
              delay,dur:750});
          }
          break;
        }
        case 'jump':
        case 'keep':
        case 'pass':
        case 'caught':
        case 'drawfail':
          this.addLog({ key: e.key, seat: e.seat });
          break;
        case 'recycle':
          this.addLog({ key: 'recycle' });
          break;
        case 'win':
          this.addLog({ key: 'win', seat: e.seat });
          this.setAnnounce({ kind: 'win', seat: e.seat });
          break;
        case 'drawgame':
          this.addLog({ key: 'drawgame' });
          this.setAnnounce({ kind: 'draw' });
          break;
      }
    }
    if (st.phase === 'active') {
      if (st.current === 0) {
        if (st.drawnCardId !== null) this.setAnnounce({ kind: 'drew', cardId: st.drawnCardId });
        else this.setAnnounce({ kind: 'turn', seat: 0 });
      }
    }
    if (heavy) this.extra = 850;
  }

  /** for tests / UI */
  get seats() {
    return MODES[this.mode].seats;
  }
}
