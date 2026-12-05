import { useEffect, useMemo, useRef, useState } from 'react';
import { cue, unlockAudio } from '../audio';
import { MODES, MODE_IDS, ModeId } from '../game/engine';
import { TFn, TKey, modeKey } from '../i18n';
import { defaults, type Settings } from '../settings';
import { CardFace, Avatar } from './Art';
import type { RosterEntry } from '../game/controller';

function ModeIcon({ mode }: { mode: ModeId }) {
  const pts: [number, number][] = MODES[mode].seats === 2 ? [[24, 38], [24, 10]] : [[24, 40], [8, 24], [24, 8], [40, 24]];
  return (
    <svg viewBox="0 0 48 48" className="mode-ico" aria-hidden focusable="false">
      <rect x="9" y="14" width="30" height="20" rx="10" fill="rgba(255,255,255,.08)" stroke="rgba(255,255,255,.35)" />
      {mode === 'partners' && (
        <>
          <path d="M24 40 24 8" stroke="#ffe9a8" strokeWidth="1.600" strokeDasharray="2 2" />
          <path d="M8 24 40 24" stroke="#bfe3ff" strokeWidth="1.600" strokeDasharray="2 2" />
        </>
      )}
      {pts.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={i === 0 ? 4.600 : 3.800} fill={mode === 'partners' ? (i % 2 === 0 ? '#ffe9a8' : '#bfe3ff') : i === 0 ? '#ffd76a' : '#9fb4e6'} />
      ))}
      {mode === 'turbo' && <path d="M26 17 20 25h5l-2 7 7-9h-5z" fill="#ffd76a" />}
    </svg>
  );
}

export function Menu({ t, mode, settings, patch, onMode, onPlay, onSettings, onHelp }: { settings: Settings; patch: (p: Partial<Settings>) => void; t: TFn; mode: ModeId; onMode: (m: ModeId) => void; onPlay: () => void; onSettings: () => void; onHelp: () => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const format = settings.points ? 'points' : settings.series ? 'series' : 'round';
  const formatKey = {points:'points500',series:'firstTwo',round:'round'} as const;
  const standard = defaults();
  const ruleKeys = ['stacking','drawUntil','jumpIn','sevenZero','swaps','challengeFour'] as const;
  const changedRules = ruleKeys.filter(key => Boolean(settings[key]) !== Boolean(standard[key]));
  const resetRules = () => patch(Object.fromEntries(ruleKeys.map(key=>[key,standard[key] ?? false])));

  const onKey = (e: React.KeyboardEvent, i: number) => {
    let to = -1;
    if (e.code === 'ArrowRight' || e.code === 'ArrowDown') to = (i + 1) % 4;
    else if (e.code === 'ArrowLeft' || e.code === 'ArrowUp') to = (i + 3) % 4;
    if (to >= 0) {
      e.preventDefault();
      onMode(MODE_IDS[to]);
      refs.current[to]?.focus();
    }
  };
  return (
    <div className="menu">
      <div className="menu-card">
        <header className="club-hero">
          <div className="club-hand" aria-hidden="true">
            <div><CardFace card={{id:0,suit:'A',face:'T'}}/></div>
            <div><CardFace card={{id:1,suit:null,face:'E'}}/></div>
            <div><CardFace card={{id:2,suit:'C',face:'P'}}/></div>
          </div>
          <h1>Luno<span>DealCard</span></h1>
          <p>{t('tagline')}</p>
        </header>
        <div role="radiogroup" aria-label={t('chooseMode')} className="modes">
          {MODE_IDS.map((m, i) => {
            const on = m === mode;
            return (
              <button
                key={m}
                ref={(el) => {
                  refs.current[i] = el;
                }}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={on ? 0 : -1}
                aria-label={`${t(modeKey(m))} (${t(`${modeKey(m)}.sub` as TKey)}): ${t(`${modeKey(m)}.d` as TKey)}`}
                className={`mode-tile ${on ? 'on' : ''}`}
                onClick={() => {unlockAudio(); cue("select"); onMode(m)}}
                onKeyDown={(e) => onKey(e, i)}
              >
                <ModeIcon mode={m} />
                <span className="mode-name">{t(modeKey(m))}</span>
                <span className="mode-sub">{t(`${modeKey(m)}.sub` as TKey)}</span>
                <span className="mode-desc">{t(`${modeKey(m)}.d` as TKey)}</span>
                {on && <span className="mode-check" aria-hidden>✓</span>}
              </button>
            );
          })}
        </div>
        <div className="quick-play">
          <button type="button" className="play-btn" onClick={()=>{unlockAudio();cue("ready");onPlay()}}>
          {t('play')}
        </button>
          <p className="selected-table">
            <strong>{t(modeKey(mode))}</strong><span>{t(formatKey[format])}</span><span>{t(settings.difficulty)}</span>
          </p>
        </div>
        <details className="table-options">
          <summary>
            <span>{t('tableSetup')}</span>
            <span className={changedRules.length ? 'rules-custom' : 'rules-normal'}>
              {changedRules.length ? t('customRules',{n:changedRules.length}) : t('standardRules')}
            </span>
          </summary>
        <fieldset className="club-setup"><legend className="sr-only">{t('tableSetup')}</legend>
          <label>{t('bots')}<select value={settings.difficulty} onChange={e => patch({difficulty:e.target.value as Settings['difficulty']})}>
            {(['easy','normal','expert'] as const).map(level => <option key={level} value={level}>{t(level)}</option>)}
          </select></label>
          <label>{t('format')}<select value={format} onChange={e => patch({series:e.target.value !== 'round', points:e.target.value === 'points'})}>
            <option value="round">{t('round')}</option><option value="series">{t('firstTwo')}</option><option value="points">{t('points500')}</option></select></label>
          <label className="house"><input type="checkbox" checked={!!settings.challengeFour} onChange={e=>patch({challengeFour:e.target.checked})}/>{t('challengeRule')}</label>
          <label className="house"><input type="checkbox" checked={!!settings.jumpIn} onChange={e=>patch({jumpIn:e.target.checked})}/>{t('jumpRule')}</label>
          <label className="house"><input type="checkbox" checked={!!settings.sevenZero} onChange={e=>patch({sevenZero:e.target.checked})}/>{t('sevenZero')}</label>
          <label className="house"><input type="checkbox" checked={!!settings.swaps} onChange={e=>patch({swaps:e.target.checked})}/>{t('swapDeck')}</label>
          <label className="house"><input type="checkbox" checked={settings.stacking} onChange={e=>patch({stacking:e.target.checked})}/>{t('stack')}</label>
          <label className="house"><input type="checkbox" checked={settings.drawUntil} onChange={e=>patch({drawUntil:e.target.checked})}/>{t('drawUntil')}</label>
        </fieldset>
          {changedRules.length > 0 && <button type="button" className="btn rule-reset" onClick={resetRules}>{t('resetTableRules')}</button>}
        </details>
        <div className="menu-links">
          <button type="button" className="btn" onClick={onSettings}>
            ⚙ {t('settings')}
          </button>
          <button type="button" className="btn" onClick={onHelp}>
            ? {t('howto')}
          </button>
        </div>
      </div>
    </div>
  );
}

const ALIASES = ['Nacre', 'Solvi', 'Tern', 'Cinder', 'Kite', 'Lyra', 'Brume', 'Moss', 'Echo', 'Rill', 'Lark', 'Vela'];

export function makeRoster(mode: ModeId): RosterEntry[] {
  const seats = MODES[mode].seats;
  const pool = ALIASES.slice();
  const out: RosterEntry[] = [];
  const hue = () => Math.floor(Math.random() * 360);
  const h0 = hue();
  out.push({ name: '', bot: false, motif: Math.floor(Math.random() * 6), hue: h0, hue2: (h0 + 80) % 360 });
  for (let i = 1; i < seats; i++) {
    const k = Math.floor(Math.random() * pool.length);
    const name = pool.splice(k, 1)[0];
    const h = hue();
    out.push({ name, bot: true, motif: Math.floor(Math.random() * 6), hue: h, hue2: (h + 60 + Math.floor(Math.random() * 90)) % 360 });
  }
  return out;
}

export function Queue({ t, mode, onReady, onCancel }: { t: TFn; mode: ModeId; onReady: (r: RosterEntry[]) => void; onCancel: () => void }) {
  const roster = useMemo(() => makeRoster(mode), [mode]);
  const total = roster.length;
  const [joined, setJoined] = useState(1);
  const dur = useMemo(() => (mode === 'turbo' ? 600 + Math.random() * 600 : 1200 + Math.random() * 1800), [mode]);
  const readyRef = useRef(onReady);
  readyRef.current = onReady;

  useEffect(() => {
    // search token: any cleanup invalidates every timer below
    let live = true;
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (let i = 1; i < total; i++) {
      const at = (dur * (0.25 + (0.6 * i) / total)) | 0;
      timers.push(
        setTimeout(() => {
          if (live) setJoined((j) => Math.max(j, i + 1));
        }, at),
      );
    }
    timers.push(
      setTimeout(() => {
        if (live) readyRef.current(roster);
      }, dur + 1350),
    );
    return () => {
      live = false;
      timers.forEach(clearTimeout);
    };
  }, [roster, total, dur]);

  return (
    <div className="menu">
      <div className="menu-card queue" role="status" aria-live="polite">
        <p className="eyebrow">{t('simulated')}</p>
        <h2 className="queue-title">{t(joined === total ? 'tableReady' : 'searching')}</h2>
        <p className="muted">{t('selectedMode', { mode: t(modeKey(mode)) })}</p>
        <div className={`seat-slots ${joined === total && mode === "partners" ? "versus" : ""}`} aria-label={t('queue.seats', { n: joined, total })}>
          {(mode === "partners" ? [0,2,1,3] : roster.map((_,i)=>i)).map(i => {const r=roster[i];return (
            <div key={i} className={`slot ${i < joined ? 'filled' : ''}`}>
              {i < joined ? <Avatar motif={r.motif} hue={r.hue} hue2={r.hue2} size={46} /> : <span className="slot-empty" aria-hidden />}
              <span className="slot-name">{i === 0 ? t('you') : i < joined ? r.name : '…'}</span>
              {i > 0 && i < joined && <span className="tag">{t('bot')}</span>}
            </div>
          )})}
        </div>
        <div className="bar" aria-hidden>
          <span style={{ animationDuration: `${dur}ms` }} />
        </div>
        <p className="muted">{t('queue.seats', { n: joined, total })}</p>
        <button type="button" className="btn" onClick={onCancel} autoFocus>
          {t('cancel')}
        </button>
      </div>
    </div>
  );
}
