import assert from 'node:assert/strict';
import { applyAction, createMatch, legalActions, MODE_IDS, makeRand, resolveEffect, fitsPile, topCard, type Action, type MatchState } from '../src/game/engine';
import { botView, chooseBotAction } from '../src/game/bot';

function accept(s: MatchState, a: Action) {
  const r = applyAction(s, a);
  assert.ok(r.ok);
  assert.equal(applyAction(r.state, a).ok, false);
  return r.state;
}

function reaction(s: MatchState, type: 'call'|'catch'|'expose'|'expire', seat: number): Action {
  return { type, seat, token: s.token, matchId: s.matchId };
}

function fixture(hands: string[][], color: MatchState['color'] = 'A') {
  const s = createMatch({ mode: 'duel', seed: 7, rules: {stacking:true, drawUntil:false, difficulty:'expert'} });
  const available = s.cards.slice();
  const take = (code: string) => {
    const idx = available.findIndex(c => (c.suit ?? '') + c.face === code);
    assert.ok(idx >= 0, code);
    return available.splice(idx,1)[0].id;
  };
  s.openingWild = false;
  s.dir = 1;
  s.discard = [take(color+'9')];
  s.color = color;
  s.hands = hands.map(hand => hand.map(take));
  s.stock = available.map(c=>c.id);
  s.current = 0;
  return s;
}
function move(s: MatchState, face: string) {
  const a = legalActions(s,s.current).find(a=>a.type==='play' && s.cards[a.cardId].face===face);
  assert.ok(a);
  return accept(s,a);
}
{
  let s = fixture([['AP','M2','M3'],['GP','C3','A2']]);
  s = move(s,'P');
  assert.equal(s.debt,2);
  s = move(s,'P');
  assert.equal(s.debt,4);
  const n = s.hands[0].length;
  s = accept(s,{type:'draw',seat:0,token:s.token,matchId:s.matchId});
  assert.equal(s.hands[0].length,n+4);
  assert.equal(s.current,1);
}
{
  let s = fixture([['AP','G3','C4'],['MP']]);
  s = move(move(s,'P'),'P');
  assert.equal(s.result?.kind,'win');
  assert.equal(s.hands[0].length,6);
}
{
  const s = fixture([['E','A1'],['M2']]);
  assert.ok(!legalActions(s,0).some(a=>a.type==='play' && s.cards[a.cardId].face==='E'));
  const valid = fixture([['E','C1'],['M2']]);
  const end = move(valid,'E');
  assert.equal(end.hands[1].length,5);
}
{
  const s = fixture([['A1','C3','AP'],['G1']]);
  const a = chooseBotAction(botView(s,0),()=>0);
  assert.ok(a.type==='play' && s.cards[a.cardId].face==='P');
}
// Put a specific card immediately below the initial deal (four seats, seven each).
for (const face of ['H','T','P','*','E'] as const) {
  const deck = createMatch({mode:'ffa',seed:1}).cards.slice();
  const idx = deck.findIndex(c=>c.face===face);
  const slot = deck.length-29;
  [deck[idx],deck[slot]]=[deck[slot],deck[idx]];
  const s=createMatch({mode:'ffa',seed:1,dealer:0,deck});
  if(face==='E') { assert.notEqual(topCard(s).face,'E'); continue; }
  assert.equal(topCard(s).face,face);
  assert.equal(s.dir,face==='T' ? -1 : 1);
  assert.equal(s.current,face==='T' ? 0 : face==='*' ? 1 : 2);
  assert.equal(s.hands[1].length,face==='P' ? 9 : 7);
  if(face==='*') {
    const choices=legalActions(s,1);
    assert.equal(choices.length,4);
    assert.ok(choices.every(a=>a.type==='openingColor'));
    const next=accept(s,choices.find(a=>a.type==='openingColor' && a.suit==='G')!);
    assert.equal(next.current,1);
    assert.equal(next.color,'G');
    assert.ok(legalActions(next,1).some(a=>a.type==='draw'));
  }
}
for (const bluff of [true,false]) {
  let s=fixture([['E',bluff?'A2':'G2','C3'],['M2','G1']]);
  s.rules.challengeFour=true;
  s=move(s,'E');
  assert.equal(s.pendingFour?.previous,'A');
  assert.equal(s.pendingFour?.held.length,2);
  const after=accept(s,{type:'challenge',matchId:s.matchId,token:s.token,seat:1});
  assert.equal(after.hands[bluff?0:1].length,bluff?6:8);
  assert.equal(after.current,bluff?1:0);
  assert.equal(after.pendingFour,undefined);
}
for(const face of ['A1','E']) {
  const s=fixture([[face,'G3'],['M2','G4']]);
  s.rules.challengeFour=true;
  const play=legalActions(s,0).find(a=>a.type==='play');
  assert.ok(play?.type==='play');
  const called=applyAction(s,{...play,declareLuno:true});
  assert.ok(called.ok);
  assert.deepEqual(called.state.reactions,[]);
  assert.equal(called.events.filter(e=>e.key==='luno').length,1);
  assert.deepEqual(accept(s,play).reactions,[0]);
}
// Same public position, different visible partner card: select the winning Wild +4 color.
for(const color of ['A','G'] as const) {
  const s=createMatch({mode:'partners',seed:1});
  const deck=s.cards.slice();
  const take=(code:string)=>deck.splice(deck.findIndex(c=>(c.suit??'')+c.face===code),1)[0].id;
  s.openingWild=false;s.current=0;s.dir=1;s.color='M';s.discard=[take('M3')];
  s.hands=[['E','C2','C4'],['A1','G2'],[color+'5'],['C7','G8']].map(h=>h.map(take));
  s.stock=deck.map(c=>c.id);
  const view=botView(s,0);
  assert.deepEqual(view.partner?.hand.map(c=>c.id),s.hands[2]);
  const a=chooseBotAction(view,()=>0);
  assert.ok(a.type==='play' && a.suit===color);
  [s.hands[1],s.hands[3]]=[s.hands[3],s.hands[1]];
  assert.deepEqual(botView(s,0),view);
}
let plays = 0;
const covered = new Set<string>();
for (const mode of MODE_IDS) {
  for (let seed = 0; seed < 300; seed++) {
    let s = createMatch({ mode, seed, rules: { sevenZero: !!(seed & 16), challengeFour: !!(seed & 8), swaps: !!(seed & 4), stacking: !!(seed % 2), drawUntil: !!(seed & 2), difficulty: (['easy','normal','expert'] as const)[seed%3] }, matchId: mode + seed });
    const random = makeRand(seed + 91);
    assert.equal(s.discard.length, 1);
    for (let tick = 0; s.phase === 'active'; tick++) {
      assert.ok(tick < 5000);
      const risk = s.reactions[0];
      if (risk !== undefined) {
        const catcher = s.teams.findIndex(team => team !== s.teams[risk]);
        assert.equal(legalActions(s, s.current).length, 0);
        assert.equal(applyAction(s, reaction(s, 'catch', catcher)).ok, false);
        const response = Math.floor(random() * 3);
        if (response === 0) s = accept(s, reaction(s, 'call', risk));
        else {
          s = accept(s, reaction(s, 'expose', -1));
          const count = s.hands[risk].length;
          const available = s.stock.length + s.discard.length - 1;
          if (response === 1) {
            s = accept(s, reaction(s, 'catch', catcher));
            assert.equal(s.hands[risk].length, count + Math.min(available, 2));
          } else s = accept(s, reaction(s, 'expire', -1));
        }
      } else {
        const a = chooseBotAction(botView(s, s.current), random);
        const old = s;
        s = accept(s, a);
        if (a.type === 'play') {
          const card = old.cards[a.cardId];
          covered.add(card.face);
          assert.ok(a.boost || fitsPile(card, topCard(old), old.color));
          if (a.boost) { assert.equal(old.charge[a.seat],2); assert.equal(s.charge[a.seat],0); assert.equal(s.current,a.seat); }
          assert.equal(topCard(s).id, card.id);
          assert.equal(s.color, card.suit ?? a.suit);
          if (a.target !== undefined) {
            assert.deepEqual(s.hands[a.seat],old.hands[a.target]);
            assert.deepEqual(s.hands[a.target],old.hands[a.seat].filter(id => id !== card.id));
          }
          if (card.face === 'P' && !(s.rules.stacking && s.phase === 'active')) {
            const effect = resolveEffect(s.seats, a.seat, old.dir, 'P');
            assert.equal(effect.penalty, 2);
            const victim = effect.victim!;
            assert.equal(s.hands[victim].length - old.hands[victim].length, Math.min(2 + old.debt,old.stock.length + old.discard.length));
          }
          plays++;
        }
      }
      const ids = [...s.stock, ...s.discard, ...s.hands.flat()];
      assert.equal(ids.length, s.rules.swaps ? 112 : 108);
      assert.equal(new Set(ids).size, ids.length);
    }
    if (s.result?.kind === 'win') assert.equal(s.hands[s.result.seat].length, 0);
  }
}
assert.equal(resolveEffect(2, 0, 1, 'T').next, 0);
assert.equal(resolveEffect(4, 0, 1, 'T').next, 3);
assert.equal(covered.size, 16);
console.log('1200 matches passed;', plays, 'cards played');
