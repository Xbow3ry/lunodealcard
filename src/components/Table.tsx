import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Action, Card, MODES, MatchState, SUITS, Suit, isNeutral, jumpActions, legalActions } from '../game/engine';
import { Flight, LogEntry, MatchController, Measure, Rect, RosterEntry, RuntimeSettings } from '../game/controller';
import { SUIT_KEY, TFn, TKey, cardName, modeKey } from '../i18n';
import { ActionIcon, Avatar, Card3D, CardBack, CardFace, DirectionArrows, SuitGlyph, TeamEmblem } from './Art';
import { cue } from '../audio';
import { Modal } from './Modal';
import type { Settings } from '../settings';

type TouchDrag = {
  card: number | 'stock';
  pointer: number;
  token: number;
  x: number;
  y: number;
  width: number;
  lifted: boolean;
};
type Sel = { stage: 'idle' } | { stage: 'target' | 'suit'; cardId: number };
const IDLE: Sel = { stage: 'idle' };

const FACE_RANK: Record<string, number> = { H: 10, T: 11, P: 12, E: 15, '*': 13, '!': 14 };
const SUIT_RANK: Record<string, number> = { C: 0, A: 1, M: 2, G: 3 };
const sortKey = (c: Card) => (c.suit ? SUIT_RANK[c.suit] : 4) * 100 + (FACE_RANK[c.face] ?? Number(c.face)) + c.id / 1000;

export interface TableProps {
  mode: MatchState['mode'];
  roster: RosterEntry[];
  settings: Settings;
  runtime: RuntimeSettings;
  t: TFn;
  phone: boolean;
  modalOpen: boolean;
  scores: number[];
  onRematch: (scores: number[]) => void;
  onMenu: () => void;
  onSettings: () => void;
  onHelp: () => void;
  onToggleSound: () => void;
}

export default function TableScreen(props: TableProps) {
  const [ctrl, setCtrl] = useState<MatchController | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let c: MatchController;
    try {
      c = new MatchController(props.mode, props.roster, props.runtime, props.settings);
    } catch {
      setErr(true);
      return;
    }
    setCtrl(c);
    return () => c.dispose();
  }, []);
  if (err)
    return (
      <div className="table-root center-msg">
        <p>{props.t('setupError')}</p>
        <button className="btn primary" onClick={props.onMenu}>
          {props.t('mainMenu')}
        </button>
      </div>
    );
  if (!ctrl) return <div className="table-root" />;
  return <TableView ctrl={ctrl} {...props} />;
}

const rectOf = (el: Element | null): Rect | null => {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (!r.width) return null;
  return { left: r.left, top: r.top, width: r.width, height: r.height };
};

function WindowMeter({remaining,duration}:{remaining:number;duration:number}) {
  return <span className="jump-meter" aria-hidden>
    <i style={{animationDuration:remaining+'ms',transform:'scaleX('+remaining/duration+')'}}/>
  </span>;
}

function FlyCard({ f }: { f: Flight }) {
  const wrap = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const w = wrap.current;
    const c = inner.current;
    if (!w || !c || !w.animate) return;
    const dx = f.to.left - f.from.left;
    const dy = f.to.top - f.from.top;
    const curve = f.transfer ? .14 : 0;
    const sc = f.to.width / f.from.width;
    const opts: KeyframeAnimationOptions = { duration: f.dur, delay: f.delay, easing: 'cubic-bezier(.25,.8,.3,1)', fill: 'both' };
    const a1 = w.animate(
      [
        { transform: 'translate(0px,0px) scale(1) rotate(0deg)', opacity: 0, offset: 0 },
        { transform: 'translate(0px,0px) scale(1) rotate(0deg)', opacity: 1, offset: 0.02 },
        { transform: `translate(${dx * 0.35 - dy * curve}px,${dy * 0.35 - 22 + dx * curve}px) scale(${1 + (sc - 1) * 0.35 + 0.1}) rotate(${f.rot}deg)`, opacity: 1, offset: 0.4 },
        { transform: `translate(${dx}px,${dy}px) scale(${sc}) rotate(0deg)`, opacity: 1, offset: 1 },
      ],
      opts,
    );
    const a2 =
      f.startBack && !f.endBack
        ? c.animate([{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(180deg)', offset: 0.2 }, { transform: 'rotateY(0deg)' }], opts)
        : null;
    return () => {
      a1.cancel();
      a2?.cancel();
    };
  }, []);
  return (
    <div ref={wrap} className={f.transfer ? 'fly transfer-packet' : 'fly'} style={{ left: f.from.left, top: f.from.top, width: f.from.width, opacity: f.delay ? 0 : 1 }}>
      <div ref={inner} className="fly-inner" style={{ transform: f.startBack ? 'rotateY(180deg)' : 'none' }}>
        <Card3D card={f.card} />
        {f.transfer && <span className="packet-count">{f.transfer.count}</span>}
      </div>
    </div>
  );
}

function Pile({t, state, ids, flash, suit}: {t: TFn; state: MatchState; ids: number[]; flash: boolean; suit:Suit}) {
  const topId = ids[ids.length - 1];
  const top = topId !== undefined ? state.cards[topId] : null;
  const name = t('discard');
  const topText = top ? t('topIs', { card: cardName(t, top) }) : t('emptyWell');
  const aria = t('pileAria', { pile: name, suit: t(SUIT_KEY[suit]), top: topText });
  const special = top && (['H','T','P','*','E','!'].includes(top.face) ||
    (state.rules.sevenZero && ['7','0'].includes(top.face)));
  const showEffect = special && !state.openingWild && top.id === state.discard[state.discard.length-1];

  return (
    <div className="pile">
      <div className="pile-btn" role="img" aria-label={aria}>
        <span className="well">
          <span className="pile-slot" data-pile-slot>
            {ids.slice(-5,-1).map((id,i)=><span className="discard-under" key={id} style={{transform:`translate(${(id%7)-3}%,${(i-2)*2}%) rotate(${(id*13)%47-23}deg)`}}><CardFace card={state.cards[id]} /></span>)}
            {top && (
              <span key={top.id} className={`pile-top ${flash ? 'pop' : ''}`}>
                <CardFace card={top} declared={!state.openingWild && top.suit === null ? suit : undefined} />
              </span>
            )}
          </span>
          {showEffect && <span key={top.id} className={'special-fx fx-'+suit} aria-hidden>
            <span className="effect-orbit"/>
            <span className="effect-trail"/>
            {top.face === 'P' || top.face === 'E' ? (
              <span className={'effect-cards'+(top.face === 'E' ? ' effect-four' : '')}>
                {Array.from({length:top.face==='P'?2:4},(_,i)=>(
                  <span className="effect-card" key={i}>
                    <span className="effect-card-face">
                      {i===0 ? <ActionIcon face={top.face}/> : <SuitGlyph suit={suit}/>}
                    </span>
                  </span>
                ))}
              </span>
            ) : (
              <span className={'effect-token effect-face-'+(top.face==='*'?'wild':top.face)}>
                {top.face === '*' ? <SuitGlyph suit={suit}/> :
                  top.face === '0' || top.face === '7' ? top.face : <ActionIcon face={top.face}/>}
              </span>
            )}
          </span>}
        </span>
      </div>
      <div className="pile-label">
        <span className="pile-name">{name}</span>
        <span className={`badge sw-${suit}`} title={t('activeSuit', { suit: t(SUIT_KEY[suit]) })}>
          {!state.openingWild && <span className="pat-chip pat"><SuitGlyph suit={suit} /></span>}
          {state.openingWild ? t('chooseColor') : t(SUIT_KEY[suit])}
        </span>
      </div>
    </div>
  );
}

function TableView(props: TableProps & { ctrl: MatchController }) {
  const { ctrl, t, roster, settings, mode } = props;
  const snap = useSyncExternalStore(ctrl.subscribe, ctrl.getSnapshot);
  const { state, phase, dealt, flights } = snap;
  const seats = state.seats;
  const rootRef = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<Sel>(IDLE);
  const [review,setReview] = useState<MatchState['pendingFour']>();
  const [quitOpen, setQuitOpen] = useState(false);
  const [histOpen, setHistOpen] = useState(false);
  const [focusId, setFocusId] = useState<number | null>(null);
  const [shakeId, setShakeId] = useState<number | null>(null);
  const focusAfter = useRef<number | null>(null);
  const [railW, setRailW] = useState(0);
  const [cw, setCw] = useState(70);
  const railRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);

  const nameOf = useCallback((seat: number) => (seat === 0 ? t('you') : roster[seat].name), [roster, t]);

  useEffect(() => {
    const root = rootRef.current!;
    const m: Measure = {
      card: (id) => rectOf(root.querySelector(`[data-card-id="${id}"] .lc`)),
      pile: () => rectOf(root.querySelector('[data-pile-slot]')),
      stock: () => rectOf(root.querySelector('[data-stock-anchor]')),
      hand: (seat) => rectOf(root.querySelector(`[data-hand-anchor="${seat}"]`)),
    };
    ctrl.setMeasure(m);
    ctrl.start();
    return () => ctrl.setMeasure(null);
  }, [ctrl]);

  useEffect(() => {
    ctrl.setPaused('ui', props.modalOpen || quitOpen || !!review);
  }, [ctrl, props.modalOpen, quitOpen, review]);

  useLayoutEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    const measure = () => {
      setRailW(rail.clientWidth);
      if (anchorRef.current) setCw(anchorRef.current.offsetWidth || 70);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(rail);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  const dealing = phase === 'dealing';
  const animating = !dealing && flights.length > 0;
  const humanOpen = !animating && phase !== 'dealing' && state.phase === 'active' && state.current === 0 && !state.reactions.length && !snap.paused;
  useLayoutEffect(() => {
    const rail = railRef.current;
    if (!props.phone || !rail || !humanOpen || state.drawnCardId === null) return;
    const card = rail.querySelector(`[data-card-id="${state.drawnCardId}"]`);
    if (!card) return;
    const view = rail.getBoundingClientRect();
    const rect = card.getBoundingClientRect();
    if (rect.right > view.right - 8 || rect.left < view.left + 8) {
      rail.scrollLeft += rect.left - view.left - (view.width - rect.width) / 2;
    }
  }, [props.phone, humanOpen, state.drawnCardId]);
  const humanActions = useMemo(() => humanOpen ? legalActions(state,0) : !dealing && !snap.paused && !animating && snap.jumpWindow ? jumpActions(state,0) : [], [state,humanOpen,dealing,snap.paused,animating,snap.jumpWindow]);
  const jump = !humanOpen && humanActions.find(a=>a.type==='play');
  const holdJump = jump && sel.stage !== 'idle' ? state.token : null;
  useEffect(()=>ctrl.holdJump(holdJump),[ctrl,holdJump]);
  const [armedToken, armBoost] = useState<number | null>(null);
  const [hints, showHints] = useState(false);
  const [inspect, setInspect] = useState(false);
  const [examined, examine] = useState<number | null>(null);
  const armed = humanOpen && armedToken === state.token;
  const boostReady = humanActions.some(a => a.type === 'play' && a.boost);
  const canDraw = humanActions.some((a) => a.type === 'draw');
  const canKeep = humanActions.some((a) => a.type === 'keep');
  const canPass = humanActions.some((a) => a.type === 'pass');
  const legalIds = useMemo(() => new Set(humanActions.flatMap((a) => (a.type === 'play' && !!a.boost === armed ? [a.cardId] : []))), [humanActions, armed]);

  const movingSeats = new Set(flights.flatMap(f=>f.transfer ? [f.transfer.to] : []));
  const hiddenIds = useMemo(() => new Set(flights.flatMap((f) => (f.cardId !== null ? [f.cardId] : []))), [flights]);
  const handIds = useMemo(() => {
    const base = dealing ? state.dealOrder.slice(0, dealt).filter((d) => d.seat === 0).map((d) => d.cardId) : state.hands[0];
    return base.slice().sort((a, b) => sortKey(state.cards[a]) - sortKey(state.cards[b]));
  }, [state, dealing, dealt]);
  const countOf = (seat: number) => dealing
    ? state.dealOrder.slice(0,dealt).filter(card=>card.seat===seat).length
    : state.hands[seat].length - flights.filter(flight=>flight.recipient===seat).length;
  const pileIds = () => {
    if (dealing && dealt <= state.dealOrder.length) return [];
    return state.discard.filter((id) => !hiddenIds.has(id));
  };
  const topId = state.discard[state.discard.length-1];
  const playing = flights.find(flight=>flight.cardId===topId && flight.recipient===undefined);
  const reverseVisible = !dealing && !playing && state.cards[topId].face==='T';
  const displayDirection = dealing ? 1 : playing && state.cards[topId].face==='T' ? (state.dir===1 ? -1 : 1) : state.dir;
  const stockCount = state.stock.length + (dealing ? snap.seqLen - dealt + (state.openingDraw?.length ?? 0) : 0);

  useEffect(() => {
    setSel(IDLE);
  }, [state.token, state.matchId]);

  const selCard = sel.stage !== 'idle' ? state.cards[sel.cardId] : null;

  const drag = useRef<{id: number | 'stock'; token: number} | null>(null);
  const touchDrag = useRef<TouchDrag | null>(null);
  const suppressTap = useRef(false);
  const afterDrag = useRef(false);
  const nextTap = useRef<{ pointer: number; x: number; y: number; button: HTMLButtonElement } | null>(null);
  const [heldCard,setHeldCard] = useState<{card:TouchDrag['card']; x:number; y:number; width:number} | null>(null);
  const base = { matchId: state.matchId, token: state.token, seat: 0 };
  const send = (a: Action, origin?:Rect) => ctrl.humanAction(a,origin);


  const [callToken,setCallToken] = useState<number | null>(null);
  const canPrepare = state.hands[0].length === 2 && legalIds.size > 0;
  const prepared = canPrepare && callToken === state.token;
  const toggleCall = () => setCallToken(prepared ? null : state.token);
  const commitPlay = (cardId: number, suit?: Suit, target?: number, origin?:Rect) => {
    focusAfter.current = handIds.indexOf(cardId);
    const ok = send({ type: 'play', ...base, cardId, suit, target, declareLuno: prepared, boost: armed },origin);
    setSel(IDLE);
    if (!ok) focusAfter.current = null;
  };

  const onCardClick = (id: number, origin?:Rect) => {
    if (inspect) { examine(id); return; }
    if (!humanOpen && !jump) return;
    if (!legalIds.has(id)) {
      setShakeId(id);
      setTimeout(() => setShakeId(null), 1700);
      return;
    }
    if (sel.stage !== 'idle' && sel.cardId === id) {
      setSel(IDLE);
      return;
    }
    const card = state.cards[id];
    if (isNeutral(card)) setSel({ stage: 'suit', cardId: id });
    else if (card.face === '!' || (settings.sevenZero && card.face === '7' && state.hands[0].length > 1)) {
      const targets = state.teams.map((_, i) => i).filter(i => card.face === '7' ? i !== 0 : state.teams[i] !== state.teams[0]);
      if (targets.length === 1) commitPlay(id, undefined, targets[0],origin);
      else setSel({ stage: 'target', cardId: id });
    } else commitPlay(id,undefined,undefined,origin);
  };
  const doDraw = () => {
    if (!canDraw) return;
    setSel(IDLE);
    send({ type: 'draw', ...base });
  };
  const doKeep = () => {
    if (canKeep) {
      setSel(IDLE);
      send({ type: 'keep', ...base });
    }
  };
  const doPass = () => {
    if (canPass) send({ type: 'pass', ...base });
  };
  const startPointer = (event: React.PointerEvent<HTMLDivElement>) => {
    suppressTap.current = false;
    if (!afterDrag.current || !event.isPrimary) return;
    afterDrag.current = false;
    const button = (event.target as Element).closest('button');
    if (event.pointerType === 'touch' && button) {
      nextTap.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, button };
    }
  };
  const startTouch = (event:React.PointerEvent<HTMLButtonElement>, card:TouchDrag['card']) => {
    if (event.pointerType === 'mouse' || !event.isPrimary || inspect) return;
    const rect = event.currentTarget.getBoundingClientRect();
    touchDrag.current = {
      card, pointer:event.pointerId, token:state.token, x:event.clientX, y:event.clientY,
      width:rect.width, lifted:false,
    };
  };
  const updateTouch = (event:React.PointerEvent<HTMLDivElement>) => {
    const touch = touchDrag.current;
    if (!touch || touch.pointer!==event.pointerId) return;
    if (!touch.lifted) {
      const dx = event.clientX-touch.x;
      const dy = event.clientY-touch.y;
      if (touch.card !== 'stock' && Math.abs(dx)>Math.abs(dy) && Math.abs(dx)>12) {
        touchDrag.current=null;
        return;
      }
      if (touch.card === 'stock' ? Math.hypot(dx,dy)<12 : dy>-12) return;
      touch.lifted=true;
      suppressTap.current=true;
    }
    setHeldCard({card:touch.card,x:event.clientX,y:event.clientY,width:touch.width});
  };
  const cancelTouch = () => {
    touchDrag.current=null;
    nextTap.current=null;
    setHeldCard(null);
  };
  const finishTouch = (event:React.PointerEvent<HTMLDivElement>) => {
    const touch = touchDrag.current;
    const { clientX, clientY, pointerId } = event;
    const tap = nextTap.current;
    if (tap?.pointer === pointerId) {
      nextTap.current = null;
      if (!touch?.lifted && Math.hypot(clientX - tap.x, clientY - tap.y) < 12 &&
        document.elementFromPoint(clientX, clientY)?.closest('button') === tap.button) {
        cancelTouch();
        suppressTap.current = true;
        tap.button.click();
        return;
      }
    }
    if (!touch || touch.pointer!==event.pointerId) return;
    cancelTouch();
    afterDrag.current = touch.lifted && event.pointerType === 'touch';
    if (!touch.lifted || touch.token!==state.token || animating || snap.paused) return;
    const destination = document.elementFromPoint(clientX, clientY);
    const target = touch.card === 'stock' ? '[data-hand-seat="0"]' : '[data-play-drop]';
    if (!destination?.closest(target)) return;
    requestAnimationFrame(() => {
      const current = ctrl.getSnapshot();
      if (!rootRef.current || current.state.token !== touch.token || current.paused) return;
      if (touch.card === 'stock') doDraw();
      else onCardClick(touch.card, {
        left: clientX - touch.width / 2, top: clientY - touch.width * .95,
        width: touch.width, height: touch.width * 1.4,
      });
    });
  };
  useEffect(()=>{
    touchDrag.current=null;
    setHeldCard(null);
  },[state.token,snap.paused,inspect]);

  const atRisk = state.reactions[0];
  const reactionType = animating || !snap.reactionWindow || snap.paused ? null : atRisk === 0 ? 'call' : state.exposed && state.teams[atRisk] !== state.teams[0] ? 'catch' : null;
  const reactToCard = () => reactionType && send({ ...base, type: reactionType });
  const live = useRef({ canDraw, canKeep, histOpen, humanOpen, doDraw, doKeep, reactToCard, reactionType, canPrepare, toggleCall });
  live.current = { canDraw, canKeep, histOpen, humanOpen, doDraw, doKeep, reactToCard, reactionType, canPrepare, toggleCall };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      const tg = e.target as HTMLElement | null;
      if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.tagName === 'SELECT' || tg.isContentEditable)) return;
      const L = live.current;
      if (e.code === 'KeyH' && !e.repeat) {e.preventDefault(); showHints(v => !v); return;}
      if (e.code === 'Escape') {
        if (L.histOpen) {
          e.preventDefault();
          setHistOpen(false);
        }
        return;
      }
      if (L.reactionType && e.code === 'KeyL' && !e.repeat) {
        e.preventDefault(); L.reactToCard(); return;
      }
      if (L.canPrepare && e.code === 'KeyL' && !e.repeat) {
        e.preventDefault(); L.toggleCall(); return;
      }
      if (!L.humanOpen) return;
      if (e.code === 'KeyD' && L.canDraw) {
        e.preventDefault();
        L.doDraw();
      } else if (e.code === 'KeyK' && L.canKeep) {
        e.preventDefault();
        L.doKeep();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onHandKey = (e: React.KeyboardEvent) => {
    const tg = (e.target as HTMLElement).closest('[data-card-id]') as HTMLElement | null;
    if (!tg) return;
    const btns = Array.from(rootRef.current!.querySelectorAll<HTMLElement>('[data-card-id]'));
    const idx = btns.indexOf(tg);
    let to = -1;
    if (e.code === 'ArrowRight') to = Math.min(btns.length - 1, idx + 1);
    else if (e.code === 'ArrowLeft') to = Math.max(0, idx - 1);
    else if (e.code === 'Home') to = 0;
    else if (e.code === 'End') to = btns.length - 1;
    if (to >= 0) {
      e.preventDefault();
      btns[to].focus();
    }
  };
  useEffect(() => {
    if (focusAfter.current === null) return;
    const idx = focusAfter.current;
    focusAfter.current = null;
    requestAnimationFrame(() => {
      const ae = document.activeElement;
      if (ae && ae !== document.body && rootRef.current?.contains(ae) && (ae as HTMLElement).closest('[data-card-id]')) return;
      const btns = rootRef.current?.querySelectorAll<HTMLElement>('[data-card-id]');
      if (btns && btns.length) btns[Math.max(0, Math.min(btns.length - 1, idx))].focus();
    });
  }, [state.token]);

  const topName = (cardId: number) => cardName(t, state.cards[cardId]);
  const logText = (e: LogEntry): string => {
    const name = e.seat !== undefined ? nameOf(e.seat) : '';
    switch (e.key) {
      case 'play':
      case 'playN':
        return t(('ev.' + e.key) as TKey, {
          name,
          card: topName(e.cardId!),

          suit: e.suit ? t(SUIT_KEY[e.suit]) : '',
        });
      case 'draw':
        return (e.n ?? 1) > 1 ? t('ev.drawMany',{name,n:e.n!}) : t('ev.draw',{name});
      case 'penalty':
        return t('ev.penalty', { name, n: e.n ?? 0 });
      default:
        return t(('ev.' + e.key) as TKey, { name });
    }
  };
  const study = examined !== null && state.hands[0].includes(examined) ? state.cards[examined] : state.cards[state.discard[state.discard.length-1]];
  const effectKeys: Record<string,TKey> = {H:'help.s4.hold',T:'help.s4.turn',P:'help.s4.pull','!':'help.s4.flare','*':'help.s4.prism',E:'help.s4.eclipse'};
  const studyText = study.face === 'E' && settings.challengeFour ? t('challengePrompt') : study.face === 'P' && settings.stacking ? t('studyStack') : t(effectKeys[study.face] ?? 'studyNumber');
  const result = state.result;
  const handPoints = state.hands.map(hand => hand.reduce((sum,id) => {
    const card = state.cards[id];
    return sum + (card.suit === null ? 50 : /^\d$/.test(card.face) ? Number(card.face) : 20);
  },0));
  const award = result?.kind === 'win' ? handPoints.reduce((sum,v,i)=>sum+(state.teams[i] === result.team ? 0 : v),0) : 0;
  const seriesLabel = settings.points ? 'points500' : 'firstTwo';
  const scores = props.scores.map((v, i) => v + (result?.kind === 'win' && result.team === i ? (settings.points ? award : 1) : 0));
  const seriesDone = settings.series && scores.some(v => v >= (settings.points ? 500 : 2));
  const seriesScores = [...new Set(state.teams)].map(team => {
    const label = partnersLabel(team);
    return label + ' · ' + scores[team];
  }).join('    /    ');
  function partnersLabel(team: number) {
    return mode === 'partners' ? t(team === 0 ? 'teamMoon' : 'teamStar') : nameOf(team);
  }
  const resultTitle = (() => {
    if (!result) return '';
    if (result.kind === 'draw') return t('drawGame');
    if (MODES[mode].partners) return result.winners.includes(0) ? t('teamWins') : t('teamLoses');
    return result.seat === 0 ? t('youWin') : t('seatWins', { name: nameOf(result.seat) });
  })();
  const a = snap.announce;
  const announceText = (() => {
    if (!a) return '';
    switch (a.kind) {
      case 'turn':
        return a.seat === 0 ? t('yourTurn') : '';
      case 'drew':
        return t('drewPrompt', { card: topName(a.cardId!) });
      case 'noFit':
        return t('announce.noFit', { card: topName(a.cardId!) });
      case 'luno':
        return t('announceLuno', { name: nameOf(a.seat!) });
      case 'win':
        return resultTitle;
      case 'draw':
        return t('drawGame');
    }
  })();

  const mustDraw = canDraw && !humanActions.some(a=>a.type==='play');
  let prompt = '';
  if (shakeId !== null && humanOpen && !legalIds.has(shakeId)) {
    if (state.pendingFour) prompt = t('challengePrompt');
    else if (state.debt) prompt = t('debt',{n:state.debt,name:nameOf(0)});
    else if (state.drawnCardId !== null) prompt = t('playDrawn');
    else if (!settings.challengeFour && state.cards[shakeId].face==='E' && state.hands[0].some(id=>state.cards[id].suit===state.color))
      prompt = t('fourBlocked');
    else if (state.cards[shakeId].face==='!' && state.hands[0].length===1) prompt = t('help.s4.flare');
    else prompt = t('cannotMatch',{color:t(SUIT_KEY[state.color]),card:cardName(t,state.cards[state.discard[state.discard.length-1]])});
  }
  else if (inspect) prompt = t('studyMode');
  else if (dealing) prompt = t('dealing');
  else if (animating) prompt = t('cardsMoving');
  else if (state.phase === 'finished') prompt = resultTitle;
  else if (reactionType==='call') prompt = t('callLunoNow');
  else if (reactionType==='catch') prompt = t('catchLunoNow',{name:nameOf(atRisk)});
  else if (atRisk !== undefined) prompt = t('lastChance', { name: nameOf(atRisk) });
  else if (state.pendingFour && humanOpen) prompt = t('challengePrompt');
  else if (jump) prompt = t('jumpPrompt');
  else if (armed) prompt = t('boostPick');
  else if (state.debt) prompt = t('debt', {n:state.debt, name:nameOf(state.current)});
  else if (state.current !== 0) prompt = t('waitPrompt', { name: nameOf(state.current) });
  else if (state.drawnCardId !== null) prompt = t('drewPrompt', { card: topName(state.drawnCardId) });
  else if (canPass) prompt = t('passPrompt');
  else if (mustDraw) prompt = t('needCard');

  else prompt = t('yourTurn');
  const hint = humanOpen && !mustDraw && !state.pendingFour && !state.openingWild && !state.debt &&
    snap.hintActive && sel.stage === 'idle' && state.drawnCardId === null && !canPass;
  const lastLog = snap.log[snap.log.length - 1];
  const lastDraw = [...snap.log].reverse().find(e => e.key === 'draw' || e.key === 'penalty');
  const latestEvents = lastLog?.turnToken === undefined ? [] : snap.log.filter(entry=>entry.turnToken===lastLog.turnToken);
  const lastPlay = latestEvents.find(entry=>entry.key==='play' || entry.key==='playN');
  const resolvingPlay = lastPlay && flights.some(flight=>flight.cardId===lastPlay.cardId && flight.recipient===undefined);
  const receiver = flights.find(flight=>flight.recipient!==undefined)?.recipient;
  const delivery = [...latestEvents].reverse().find(entry=>entry.seat===receiver && (entry.key==='penalty' || entry.key==='draw'));
  const actionEvent = animating ? (resolvingPlay ? lastPlay : delivery ?? lastLog) : lastLog;
  const actionSeat = animating ? actionEvent?.seat ?? lastPlay?.seat : undefined;
  const activeSeat = !dealing && !animating && !snap.paused && state.phase==='active' && atRisk===undefined ? state.current : null;
  const drawFeedback = (seat: number) => lastDraw?.seat === seat && (
    <span key={lastDraw.id} aria-hidden className="draw-count">+{lastDraw.n ?? 1}</span>
  );

  const recentRecycle = snap.log.slice(-4).some(entry => entry.key === 'recycle');
  const turnLabel = dealing
    ? t('dealing')
    : animating ? t('cardsMoving') : state.phase === 'finished'
      ? resultTitle
      : atRisk !== undefined ? t('lastChance',{name:nameOf(atRisk)}) : state.current === 0
        ? t('yourTurn')
        : t('turnOf', { name: nameOf(state.current) });

  const n = handIds.length;
  const minStrip = props.phone ? Math.min(44, cw) : Math.min(19, cw * 0.24);
  const strip = n <= 1 ? cw : Math.max(minStrip, Math.min(cw + 6, railW > 0 ? (railW - cw - 20) / (n - 1) : cw * 0.6));
  const overlap = strip - cw;
  const tabId = focusId !== null && handIds.includes(focusId) ? focusId : (handIds.find((id) => legalIds.has(id)) ?? handIds[0]);

  const posOf = (seat: number): 'bottom' | 'left' | 'top' | 'right' => (seats === 2 ? (seat === 0 ? 'bottom' : 'top') : (['bottom', 'left', 'top', 'right'] as const)[seat]);
  const partners = MODES[mode].partners;
  const teamLabel = (team: number) => t(team === 0 ? 'teamMoon' : 'teamStar');

  const renderSeat = (seat: number) => {
    const r = roster[seat];
    const pos = posOf(seat);
    const count = countOf(seat);
    const isTurn = activeSeat === seat;
    const mate = partners && state.teams[seat] === state.teams[0] && seat !== 0;
    const role = mate ? t('rolePartner') : t('roleOpponent');
    const vertical = pos === 'left' || pos === 'right';
    const shown = Math.min(count, vertical ? 9 : 14);
    return (
      <div className={`seat seat-${pos} ${isTurn ? 'is-turn' : ''} ${actionSeat===seat ? 'is-acting' : ''} ${mate ? 'mate' : ''}`} data-seat={seat} role="group" aria-label={t('seatAria', { name: r.name, role: `${role}, ${t('roleBot')}`, n: count })}>
        {drawFeedback(seat)}
        <div className="seat-head">
          <span className="ring">
            {isTurn && <span className="turn-pointer" aria-hidden>▸</span>}
            <Avatar motif={r.motif} hue={r.hue} hue2={r.hue2} size={38} />
            {snap.fxSkip?.seat === seat && <span key={snap.fxSkip.n} className="skip-flag">{t('skipBadge')}</span>}
          </span>
          <span className="seat-meta">
            <span className="seat-name">
              {r.name}{mode === "turbo" && <small className="power-count" title={t("boostBtn")}> ⚡{state.charge[seat]}</small>}
              <span className="tag">{t('bot')}</span>
            </span>
            <span className="seat-sub">
              {partners && (
                <span className="team" title={teamLabel(state.teams[seat])}>
                  <TeamEmblem team={state.teams[seat]} className="emb" />
                  {mate && <span className="tag mate-tag">{t('partner')}</span>}
                </span>
              )}
              <span className="count" aria-hidden>{t('cardsN', { n: count })}</span>
            </span>
          </span>
        </div>
        <div className={`opp-hand ${movingSeats.has(seat) ? "receiving-hand" : ""} ${vertical ? 'v' : ''}`} data-hand-seat={seat} aria-hidden={!mate}>
          <div className="hand-anchor opp" data-hand-anchor={seat} />
          {mate ? (dealing ? state.dealOrder.slice(0,dealt).filter(deal=>deal.seat===seat).map(deal=>deal.cardId) : state.hands[seat].filter(id=>!hiddenIds.has(id))).sort((a,b) => sortKey(state.cards[a]) - sortKey(state.cards[b])).map(id => (
            <span className="mini" key={id} role="img" aria-label={cardName(t,state.cards[id])} title={cardName(t,state.cards[id])}>
              <CardFace card={state.cards[id]} />
            </span>
          )) : Array.from({ length: shown }).map((_, k) => (
            <span key={k} className="mini">
              <CardBack />
            </span>
          ))}
          {!mate && count > shown && <span className="more">+{count - shown}</span>}
        </div>
      </div>
    );
  };

  const myTurnRing = activeSeat === 0;
  const reactionButton = reactionType && snap.reactionWindow && (
    <button type="button" className="btn reaction-banner react-call" data-reaction={reactionType}
      aria-label={reactionType==='call' ? t('callLunoNow') : t('catchLunoNow',{name:nameOf(atRisk)})}
      onClick={reactToCard}>
      <span>{reactionType==='call' ? 'LUNO!' : t('catchBtn')+' · '+nameOf(atRisk)} <kbd className="hide-touch">L</kbd></span>
      <WindowMeter {...snap.reactionWindow}/>
    </button>
  );
  const handOverflow = props.phone && n > 1 && cw + (n - 1) * strip + 16 > railW;

  return (
    <div
      ref={rootRef}
      onPointerDownCapture={startPointer}
      onPointerMove={updateTouch}
      onPointerUp={finishTouch}
      onPointerCancel={cancelTouch}
      onLostPointerCapture={event=>{if(event.pointerId===touchDrag.current?.pointer) cancelTouch()}}
      onClickCapture={event=>{
        if (suppressTap.current && event.detail>0) {
          suppressTap.current=false;
          event.stopPropagation();
          event.preventDefault();
        }
      }}
      className={`table-root ${state.phase === "finished" && !animating ? "round-ending" : ""} ${settings.reduceMotion ? 'rm' : ''} ${mode === 'turbo' ? 'turbo' : ''}`}
    >
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {reactionType ? prompt : activeSeat===0 && announceText ? announceText : turnLabel}
      </div>

      <header className="hud">
        <button type="button" className="btn icon" onClick={() => setQuitOpen(true)} aria-label={t('quit')}>
          <span aria-hidden>←</span>
          <span className="hide-s">{t('quit')}</span>
        </button>
        <div className="hud-mid">{settings.series && <span className="score-chip" title={seriesScores}>{t(seriesLabel)} · {props.scores.slice(0,new Set(state.teams).size).join("–")}</span>}
          <span className="mode-pill">{t(modeKey(mode))}</span>
          <span className={activeSeat===null ? "turn-label turn-pending" : "turn-label"} aria-hidden>{turnLabel}</span>
          <span className="dir-label" title={t('direction', { dir: t(displayDirection === 1 ? 'cw' : 'ccw') })}>
            <span aria-hidden>{displayDirection === 1 ? '↻' : '↺'}</span>
            <span className="hide-s">{t(displayDirection === 1 ? 'cw' : 'ccw')}</span>
          </span>
        </div>
        <div className="hud-right">
          <button className="btn icon hint-toggle" type="button" aria-label={t('highlight')} title={t('highlight')+' (H)'} aria-pressed={hints} onClick={() => showHints(v=>!v)}>✧ <span>{t('highlight')}</span><kbd>H</kbd></button>
          <button className="btn icon study-toggle" type="button" aria-pressed={inspect} title={t('studyMode')} aria-label={t('studyMode')} onClick={() => setInspect(v=>!v)}>ⓘ</button>
          <button type="button" className="btn icon" aria-expanded={histOpen} aria-controls="hist" onClick={() => setHistOpen((v) => !v)} aria-label={t('history')}>
            <span aria-hidden>≡</span>
            <span className="hide-s">{t('history')}</span>
          </button>
          <button type="button" className="btn icon" onClick={props.onHelp} aria-label={t('howto')}>
            <span aria-hidden>?</span>
          </button>
          <button type="button" className="btn icon sound-toggle" onClick={props.onToggleSound} aria-pressed={settings.sound} aria-label={t('sound')}>
            <span aria-hidden>{settings.sound ? '♪' : '✕'}</span>
          </button>
          <button type="button" className="btn icon" onClick={props.onSettings} aria-label={t('settings')}>
            <span aria-hidden>⚙</span>
          </button>
        </div>
        {histOpen && (
          <div id="hist" className="history" role="region" aria-label={t('history')}>
            {snap.log.length === 0 && <p className="muted">{t('historyEmpty')}</p>}
            <ol>
              {snap.log
                .slice(-10)
                .reverse()
                .map((e) => (
                  <li key={e.id}>{logText(e)}</li>
                ))}
            </ol>
          </div>
        )}
      </header>

      <main data-play-drop onDragOver={e => { if (typeof drag.current?.id === 'number') e.preventDefault(); }} onDrop={e => {
        e.preventDefault(); const item = drag.current; drag.current = null;
        if (item?.token === state.token && typeof item.id === 'number') onCardClick(item.id);
      }} className={`board seats-${seats}`}>
        <div className="felt" aria-hidden />
            <div className="stock corner-shoe">
              {recentRecycle && <small role="status">{t('ev.recycle')}</small>}
              <button
                type="button"
                className={`stock-btn ${canDraw && !humanActions.some(a=>a.type==='play') ? 'needs-draw' : ''}`}
                draggable={canDraw && !inspect && !props.phone} onDragStart={e=>{drag.current={id:'stock',token:state.token};e.dataTransfer.setData('text/plain','stock')}} onDragEnd={()=>{drag.current=null}}
                aria-label={t(canDraw ? 'stockAria' : 'stockAriaOff', { n: stockCount })}
                aria-disabled={!canDraw}
                tabIndex={canDraw ? 0 : -1}
                onPointerDown={event=>{if(canDraw) startTouch(event,'stock')}}
                onClick={doDraw}
              >
                <span className="shoe">
                  <i className="edge" style={{ transform: 'translate(-3px,3px)' }} />
                  <i className="edge" style={{ transform: 'translate(-1.5px,1.5px)' }} />
                  <span key={lastDraw?.id} className={lastDraw ? "stock-top deck-lift" : "stock-top"} data-stock-anchor>
                    <CardBack />
                  </span>
                </span>
              </button>
              <div className="pile-label">
                <span className="pile-name">{t('stock', { n: stockCount })}</span>
                {canDraw && <span className="kbd">D</span>}
              </div>
            </div>

        {seats === 2 ? (
          <div className="area top">
            {renderSeat(1)}
          </div>
        ) : (
          <>
            <div className="area top">
              {renderSeat(2)}
            </div>
            <div className="area left">
              {renderSeat(1)}
            </div>
            <div className="area right">
              {renderSeat(3)}
            </div>
          </>
        )}
        <section className="area center" aria-label={t('discard')}>
          <div className="dir-wrap">
            <DirectionArrows key={displayDirection} dir={displayDirection} reverseVisible={reverseVisible} />
          </div>
          <div className="center-row">
            <Pile t={t} state={state} ids={pileIds()} flash={settings.reduceMotion} suit={playing?.previousColor ?? state.color}/>
          </div>
          {state.debt > 0 && <span className="debt-marker" role="status">+{state.debt}</span>}
          <p className="caption" aria-hidden>
            {lastPlay && actionEvent !== lastPlay && <strong>{logText(lastPlay)} · </strong>}{actionEvent ? logText(actionEvent) : ''}
          </p>
          {!props.phone && reactionButton}
          {snap.luno && (
            <div key={snap.luno.n} className="luno-pop" aria-hidden>
              <strong>LUNO!</strong>
              <span>{nameOf(snap.luno.seat)}</span>
            </div>
          )}
        </section>
      </main>

      <footer className="hand-zone" onDragOver={e=>{if(drag.current?.id==='stock') e.preventDefault()}} onDrop={e=>{
        e.preventDefault();const item=drag.current;drag.current=null;
        if(item?.id==='stock' && item.token===state.token) doDraw();
      }}>
        <div className={`me-strip ${myTurnRing ? 'is-turn' : ''} ${actionSeat===0 ? 'is-acting' : ''}`}>
          <span className="ring">
            {myTurnRing && <span className="turn-pointer" aria-hidden>▸</span>}
            <Avatar motif={roster[0].motif} hue={roster[0].hue} hue2={roster[0].hue2} size={34} />
            {snap.fxSkip?.seat === 0 && <span key={snap.fxSkip.n} className="skip-flag">{t('skipBadge')}</span>}
          </span>
          {drawFeedback(0)}<span className="seat-name">{t('you')}</span>
          {partners && (
            <span className="team" title={teamLabel(0)}>
              <TeamEmblem team={0} className="emb" />
            </span>
          )}
          <span className="count">{t('cardsN', { n: countOf(0) })}</span>
        </div>

        <div className={`prompt ${state.current === 0 && !dealing ? 'mine' : ''} ${inspect ? 'inspecting' : ''}`}>
          <div className="prompt-text">
            <span className="prompt-main">{prompt}</span>
            {hint && (
              <span className="prompt-hint first-move-tip">
                {hints ? t('hintFirst') : t('hintFind')} <span className="hide-touch">{t('hintKeys')}</span>
              </span>
            )}
            {sel.stage !== 'idle' && selCard && <span className="prompt-hint">{t('selected', { card: cardName(t, selCard) })}</span>}
            {state.drawnCardId !== null && humanOpen && sel.stage === 'idle' && <span className="prompt-hint">{t('playDrawn')}</span>}
          </div>
          {sel.stage !== 'idle' && selCard && (
            <div className="preview" aria-hidden>
              <CardFace card={selCard} />
            </div>
          )}
          <div className="card-study" aria-live="polite"><strong>{cardName(t, study)}</strong><span>{studyText}</span></div>
          <div className="prompt-btns">
            {props.phone && reactionButton}
            {jump && snap.jumpWindow && (
              <button className="btn accent jump-button" onClick={()=>onCardClick(jump.cardId)}>
                {t('jumpNow')}
                {!snap.jumpWindow.waiting && <WindowMeter {...snap.jumpWindow}/>}
              </button>
            )}
            {state.pendingFour && humanOpen && <><button className="btn" onClick={()=>send({...base,type:'acceptFour'})}>{t('acceptFour')}</button><button className="btn accent" onClick={()=>{if(send({...base,type:'challenge'})) setReview(state.pendingFour)}}>{t('challengeBtn')}</button></>}
            {mode === 'turbo' && (!props.phone || humanOpen) && <button className="btn boost-control" type="button" aria-pressed={armed} disabled={!boostReady} onClick={() => {setSel(IDLE); armBoost(armed ? null : state.token);}} title={t('boostPick')}>{t('boostBtn')} ⚡ {state.charge[0]}/2</button>}
            {canDraw && (
              <button type="button" className={mustDraw ? "btn primary" : "btn"} onClick={doDraw}>
                {state.debt ? t('takeDebt',{n:state.debt}) : t('drawCard')} <span className="kbd">D</span>
              </button>
            )}
            {canKeep && (
              <button type="button" className="btn accent" onClick={doKeep}>
                {t('keepCard')} <span className="kbd">K</span>
              </button>
            )}
            {canPass && (
              <button type="button" className="btn accent" onClick={doPass}>
                {t('pass')}
              </button>
            )}
            {canPrepare && <button type="button" className="btn prepare-call" aria-pressed={prepared} onClick={toggleCall} title={t('prepareCall')}>{prepared ? '✓ ' : ''}LUNO! <kbd>L</kbd></button>}
          </div>
        </div>

        <div className="hand" onPointerLeave={event=>{if(event.pointerType==='mouse'&&!inspect) examine(null)}} data-hand-seat={0} role="group" aria-label={t('handAria', { n: countOf(0) })} onKeyDown={onHandKey}>
          {props.phone && <span className="hand-card-count" aria-hidden>{t('cardsN', { n: countOf(0) })}</span>}
          {handOverflow && <span className="hand-scroll-hint">{t('swipeHand')} ↔</span>}
          <div ref={anchorRef} className="hand-anchor me" data-hand-anchor={0} />
          <div className={movingSeats.has(0) ? "rail receiving-hand" : "rail"} ref={railRef} onWheel={e=>{if(e.currentTarget.scrollWidth>e.currentTarget.clientWidth && Math.abs(e.deltaY)>Math.abs(e.deltaX)) e.currentTarget.scrollLeft+=e.deltaY}}>
            <div className="rail-in" style={{ minWidth: n ? cw + (n - 1) * strip : 0 }}>
              {handIds.map((id, idx) => {
                const c = state.cards[id];
                const legal = legalIds.has(id);
                const isSel = sel.stage !== 'idle' && sel.cardId === id;
                const isNew = state.drawnCardId === id && humanOpen;
                const mid = (n - 1) / 2;
                const rot = n > 1 ? (idx - mid) * Math.min(2.2, 14 / n) : 0;
                const dy = n > 1 ? Math.pow((idx - mid) / Math.max(1, mid), 2) * 8 : 0;
                const label = `${cardName(t, c)}${humanOpen ? ', ' + t(legal ? 'cardLegal' : 'cardIllegal') : ''}${isNew ? ', ' + t('cardNew') : ''}`;
                return (
                  <button
                    key={id}
                    type="button"
                    draggable={legal && !inspect && !props.phone} onDragStart={e=>{drag.current={id,token:state.token};e.dataTransfer.setData('text/plain',String(id))}} onDragEnd={()=>{drag.current=null}}
                    data-card-id={id}
                    className={`hcard ${hints && legal ? 'legal' : hints && humanOpen ? 'illegal' : ''} ${isSel ? 'selected' : ''} ${isNew ? 'fresh' : ''} ${shakeId === id ? 'shake' : ''}`}
                    style={{
                      marginLeft: idx === 0 ? 0 : overlap,
                      ['--rot' as string]: `${rot}deg`,
                      ['--dy' as string]: `${dy}px`,
                      opacity:heldCard?.card===id ? .25 : undefined,
                      visibility: hiddenIds.has(id) ? 'hidden' : 'visible',
                      zIndex: isSel ? 50 : idx,
                    }}
                    aria-label={label}
                    aria-pressed={isSel}
                    aria-disabled={!inspect && humanOpen ? !legal : undefined}
                    tabIndex={id === tabId ? 0 : -1}
                    onPointerDown={event=>{if(legal) startTouch(event,id)}}
                    onPointerEnter={(e) => { if(e.pointerType === "mouse") examine(id); }}
                    onFocus={() => {setFocusId(id); examine(id);}}
                    onClick={() => onCardClick(id)}
                  >
                    <CardFace card={c} />
                    {hints && legal && <span className="legal-mark" aria-hidden>✓</span>}
                    {hints && humanOpen && !legal && <span className="illegal-mark" aria-hidden />}
                    {isNew && <span className="new-tag" aria-hidden>{settings.lang === 'ru' ? 'НОВАЯ' : 'NEW'}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </footer>

      <div className="fly-layer" aria-hidden>
        {heldCard && <div className="touch-card" style={{left:heldCard.x,top:heldCard.y,width:heldCard.width}}>
          {heldCard.card==='stock' ? <CardBack/> : <CardFace card={state.cards[heldCard.card]}/>}
        </div>}
        {flights.map((f) => (
          <FlyCard key={f.id} f={f} />
        ))}
      </div>

      {review && <Modal label={t('challengeBtn')} sheet onClose={()=>setReview(undefined)} initialFocus="[data-review-close]">
        <h2>{t(review.bluff ? 'bluffFound' : 'fairFour')}</h2>
        <p>{t('handBeforeFour',{name:nameOf(review.actor),color:t(SUIT_KEY[review.previous])})}</p>
        <div className="challenge-hand">{review.held.map(id=><span key={id} className={state.cards[id].suit===review.previous?'match':''} role="img" aria-label={cardName(t,state.cards[id])}><CardFace card={state.cards[id]}/></span>)}</div>
        <p>{review.held.length===0 && t('emptyHand')} {t(review.bluff?'bluffPenalty':'fairPenalty',{name:nameOf(review.actor)})}</p>
        <button type="button" className="btn primary" data-review-close onClick={()=>setReview(undefined)}>{t('continueMatch')}</button>
      </Modal>}
      {sel.stage === 'target'  && <Modal label={t('swapTarget')} onClose={() => setSel(IDLE)} backdropCloses sheet>
        <h2>{t('swapTarget')}</h2>
        <div className="modal-actions">{state.teams.map((team, i) => (selCard?.face === '7' ? i !== 0 : team !== state.teams[0]) && <button key={i} className="btn" onClick={() => commitPlay(sel.cardId, undefined, i)}>{nameOf(i)} · {countOf(i)}</button>)}</div>
        <button className="btn" onClick={() => setSel(IDLE)}>{t('cancel')}</button>
      </Modal>}
      {state.openingWild && humanOpen && <SuitDialog t={t} card={state.cards[state.opener]} onPick={suit=>send({...base,type:'openingColor',suit})}/>}
      {sel.stage === 'suit' && selCard && (
        <SuitDialog
          t={t}
          card={selCard}
          onPick={(s) => commitPlay(sel.cardId, s)}
          onCancel={() => setSel(IDLE)}
        />
      )}

      {quitOpen && (
        <Modal label={t('leave')} onClose={() => setQuitOpen(false)} initialFocus="[data-stay]">
          <h2 className="modal-title">{t('leave')}</h2>
          <p>{t('leaveText')}</p>
          <div className="modal-actions">
            <button type="button" data-stay className="btn primary" onClick={() => setQuitOpen(false)}>
              {t('stay')}
            </button>
            <button type="button" className="btn danger" onClick={props.onMenu}>
              {t('leaveBtn')}
            </button>
          </div>
        </Modal>
      )}

      {phase === 'result' && result && (
        <Modal label={resultTitle} initialFocus="[data-rematch]" className="result">
          <h2 className="modal-title big">{resultTitle}</h2>
          {settings.series && <div className="scoreboard"><strong>{t(seriesDone ? 'seriesWin' : seriesLabel)}</strong><p>{seriesScores}</p></div>}
          {result.kind === 'draw' ? (
            <p>{t('drawGameText')}</p>
          ) : (
            partners && <p>{t('winners', { names: result.winners.map((s) => nameOf(s)).join(', ') })}</p>
          )}
           {result.kind === 'win' && <strong><RoundAward points={award} reduce={settings.reduceMotion}/> {t('pointsLabel')} · {partnersLabel(result.team)}</strong>}
          <h3 className="sub">{t('finalCounts')}</h3>
          <ul className="finals">
            {state.hands.map((h, s) => (
              <li key={s} className={result.kind === 'win' && result.winners.includes(s) ? 'win' : ''}>
                <Avatar motif={roster[s].motif} hue={roster[s].hue} hue2={roster[s].hue2} size={72} />
                <span className="fname">{nameOf(s)}</span>
                {partners && <TeamEmblem team={state.teams[s]} className="emb" />}
                <span className="fcount">{t('cardsN', { n: h.length })} · {handPoints[s]} {t('pointsLabel')}</span>
              </li>
            ))}
          </ul>
          <div className="modal-actions">
            <button type="button" data-rematch className="btn primary" onClick={() => props.onRematch(settings.series && !seriesDone ? scores : [0,0,0,0])}>
              {t(settings.series && !seriesDone ? 'nextRound' : 'rematch')}
            </button>
            <button type="button" className="btn" onClick={props.onMenu}>
              {t('mainMenu')}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function RoundAward({ points, reduce }: {points:number; reduce:boolean}) {
  const [shown,setShown] = useState(reduce ? points : 0);
  useEffect(()=>{
    if (reduce) { setShown(points); return; }
    let frame=0;
    const timer=window.setTimeout(()=>{
      cue('scoreTick');
      const start=performance.now();
      const count=(now:number)=>{
        const fraction=Math.min(1,(now-start)/740);
        setShown(Math.round(points*(1-(1-fraction)**2)));
        if(fraction<1) frame=requestAnimationFrame(count);
        else cue('crown');
      };
      frame=requestAnimationFrame(count);
    },600);
    return ()=>{clearTimeout(timer);cancelAnimationFrame(frame)};
  },[points,reduce]);
  return <span className="award-value" aria-label={String(points)}>+{shown}</span>;
}

function SuitDialog({ t, card, onPick, onCancel }: { t: TFn; card: Card; onPick: (s: Suit) => void; onCancel?: () => void }) {
  useEffect(()=>{cue('colorOpen')},[]);
  const choose = (s:Suit) => {
    cue(({C:'colorRed',A:'colorBlue',M:'colorGreen',G:'colorYellow'} as const)[s]);
    onPick(s);
  };
  const onKey = (e: React.KeyboardEvent) => {
    const btns = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[data-suit]'));
    const idx = btns.indexOf(document.activeElement as HTMLElement);
    if (idx < 0) return;
    let to = -1;
    if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') to = idx ^ 1;
    else if (e.code === 'ArrowDown' || e.code === 'ArrowUp') to = idx ^ 2;
    else if (e.code === 'Home') to = 0;
    else if (e.code === 'End') to = btns.length - 1;
    if (to >= 0) {
      e.preventDefault();
      btns[to].focus();
    }
  };
  return (
    <Modal label={t('chooseColor')} onClose={onCancel} className="color-picker" backdropCloses initialFocus="[data-suit]">
      <h2 className="modal-title">{t('chooseColor')}</h2>
      <p className="sr-only">
        {cardName(t, card)}. {t('declare')}
      </p>
      <div className="swatches" role="radiogroup" aria-label={t('chooseColor')} onKeyDown={onKey}>
        {SUITS.map((s) => (
          <button key={s} type="button" role="radio" aria-checked={false} data-suit={s} className={`swatch sw-${s}`} aria-label={t('swatchAria', { suit: t(SUIT_KEY[s]) })} onClick={() => choose(s)}>
            <span className="pat swatch-face">
              <SuitGlyph suit={s} />
            </span>
            <span className="swatch-name">{t(SUIT_KEY[s])}</span>
          </button>
        ))}
      </div>
      <div className="modal-actions">
        {onCancel && <button type="button" className="btn" onClick={onCancel}>
          {t('cancel')}
        </button>}
      </div>
    </Modal>
  );
}
