import type { CSSProperties } from 'react';
import type { Card, Suit } from '../game/engine';

export function SuitGlyph({ suit, className }: { suit: Suit; className?: string }) {
  const p = { viewBox: '0 0 24 24', className, 'aria-hidden': true as const, focusable: false as const };
  switch (suit) {
    case 'C': // coral disc
      return (
        <svg {...p}>
          <circle cx="12" cy="12" r="9" fill="currentColor" />
          <circle cx="12" cy="12" r="4.2" fill="none" stroke="rgba(0,0,0,.28)" strokeWidth="1.6" />
        </svg>
      );
    case 'A': // azure wave
      return (
        <svg {...p} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
          <path d="M2.5 9c3-4.5 6-4.5 9.5 0s6.500 4.500 9.500 0" />
          <path d="M2.5 16c3-4.500 6-4.500 9.500 0s6.500 4.500 9.500 0" />
        </svg>
      );
    case 'M': // mint leaf
      return (
        <svg {...p}>
          <path d="M4 20C3 10 9 3.500 21 3.500 21 15 14.500 21 4 20Z" fill="currentColor" />
          <path d="M5 19C9 14 13 10 17 7.500" stroke="rgba(0,0,0,.3)" strokeWidth="1.600" fill="none" strokeLinecap="round" />
        </svg>
      );
    default: // gold diamond
      return (
        <svg {...p}>
          <path d="M12 1.500 20.500 12 12 22.500 3.500 12Z" fill="currentColor" />
          <path d="M12 6 16 12 12 18 8 12Z" fill="none" stroke="rgba(0,0,0,.28)" strokeWidth="1.500" />
        </svg>
      );
  }
}

function starPath(cx: number, cy: number, r1: number, r2: number, n: number) {
  const pts: string[] = [];
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 === 0 ? r1 : r2;
    const a = (Math.PI * i) / n - Math.PI / 2;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`);
  }
  return 'M' + pts.join('L') + 'Z';
}

export function ActionIcon({ face, className }: { face: string; className?: string }) {
  const common = { className, viewBox: '0 0 40 40', 'aria-hidden': true as const };
  if (face === '*') return <svg {...common}><circle cx="12" cy="12" r="8" fill="#ff625f"/><circle cx="28" cy="12" r="8" fill="#65adff"/><circle cx="12" cy="28" r="8" fill="#42cd95"/><circle cx="28" cy="28" r="8" fill="#ffc74c"/></svg>;
  if (face === 'P' || face === 'E') return <svg {...common}><text x="20" y="30" textAnchor="middle" fill="currentColor" fontFamily="system-ui" fontWeight="900" fontSize="30">{face === "E" ? "+4" : "+2"}</text></svg>;
  return <svg {...common} fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
    {face === 'H' ? <><circle cx="20" cy="20" r="14"/><path d="M10 30l20-20"/></> :
     face === 'T' ? <><path d="M6 22A14 14 0 0129 9l4 4m0-9v9h-9M34 18a14 14 0 01-23 13l-4-4m0 9v-9h9"/></> :
     <><rect x="3" y="5" width="13" height="19" rx="2"/><rect x="24" y="16" width="13" height="19" rx="2"/><path d="M20 8h13l-4-4M20 32H7l4 4"/></>}
  </svg>;
}

const SUIT_ORDER: Suit[] = ['C', 'A', 'M', 'G'];

export function CardFace({ card, declared }: { card: Card; declared?: Suit }) {
  const names: Record<string, [string,string]> = { E: ['Eclipse','Затмение'], H: ['Skip','Пропуск'], T: ['Reverse','Разворот'], P: ['Draw two','Возьми две'], '*': ['Wild','Смена цвета'], '!': ['Swap hands','Обмен руками'] };
  const digit = /^[0-9]$/.test(card.face);
  const cls = `lc lc-${card.suit ?? declared ?? 'N'}`;
  const small = digit ? (
    <span className="lc-idx-t">{card.face}</span>
  ) : (
    <ActionIcon face={card.face} className="lc-idx-i" />
  );
  const corner = (
    <>
      {small}
      {card.suit && <SuitGlyph suit={card.suit} className="lc-idx-s" />}
    </>
  );
  return (
    <div className={cls} data-face={card.face}>
      <div className="lc-in pat">
        <svg className="lunar-arc" viewBox="0 0 90 126" aria-hidden="true"><path d="M78 14C91 42 65 94 31 110C18 116 11 114 8 111C23 113 40 99 55 80C76 53 83 29 78 14Z" fill="currentColor"/><path d="m70 14 1.5 4 4 1.5-4 1.5-1.5 4-1.5-4-4-1.5 4-1.5z" fill="currentColor"/></svg>
        <div className="lc-corner tl">{corner}</div>
        <div className="lc-corner br">{corner}</div>
        <div className="lc-main">
          {digit ? <span className="lc-num">{card.face}</span> : declared && card.face === "*" ? <SuitGlyph suit={declared} className="lc-icon" /> : <ActionIcon face={card.face} className="lc-icon" />}
        </div>
        {card.suit ? (
          <SuitGlyph suit={card.suit} className="lc-suit" />
        ) : (
          <div className="lc-ring">
            {SUIT_ORDER.map((s, i) => (
              <SuitGlyph key={s} suit={s} className={`lc-mark m${i}`} />
            ))}
          </div>
        )}
        {!digit && <span className="action-caption" aria-hidden><span lang="en">{names[card.face][0]}</span><span lang="ru">{names[card.face][1]}</span></span>}
      </div>
    </div>
  );
}

export function CardBack() {
  return <div className="lc lc-back"><svg className="lc-back-svg" viewBox="0 0 100 140" aria-hidden="true">
    <rect x="2" y="2" width="96" height="136" rx="9" fill="#13283b" stroke="#eaf3f1" strokeWidth="4"/>
    <rect x="10" y="10" width="80" height="120" rx="6" fill="none" stroke="#81c8ba" opacity=".55"/>
    <path d="M50 29 79 59 50 89 21 59Z" fill="#1d4151" stroke="#81c8ba"/>
    <path d="M58 40a20 20 0 1 0 11 25A18 18 0 1 1 58 40Z" fill="#fcdb8d"/>
    <path d={starPath(66,48,6,2,4)} fill="#fdf2d7"/>
    <text x="51" y="112" textAnchor="middle" fontFamily="system-ui" letterSpacing="3" fontWeight="850" fontSize="15" fill="#e7f2ef">LUNO</text>
  </svg></div>;
}

/** Card with front + back faces for real 3D flips. */
export function Card3D({ card, style }: { card: Card | null; style?: CSSProperties }) {
  return (
    <div className="c3d" style={style}>
      <div className="c3d-front">{card ? <CardFace card={card} /> : <CardBack />}</div>
      <div className="c3d-back">
        <CardBack />
      </div>
    </div>
  );
}

export function Avatar({ motif, hue, hue2, size = 40 }: { motif: number; hue: number; hue2: number; size?: number }) {
  const surface = 'hsl('+hue+' 43% 27%)';
  const accent = 'hsl('+hue2+' 76% 77%)';
  return <svg className="avatar portrait" viewBox="0 0 72 72" width={size} height={size} aria-hidden="true">
    <rect width="72" height="72" fill={surface}/>
    <path d="M0 65 65 0M18 72 72 18M0 42 42 0" stroke="#fff" strokeOpacity=".15"/>
    <circle cx="36" cy="36" r="24" fill="none" stroke={accent} strokeDasharray="2 7"/>
    <path d={starPath(36,36,18,8,4+motif%4)} fill={accent}/>
    <circle cx="36" cy="36" r="6" fill={surface}/>
    <circle cx="54" cy="18" r="3" fill="#fcdb8d"/>
  </svg>;
}

export function TeamEmblem({ team, className }: { team: number; className?: string }) {
  return team === 0 ? (
    <svg viewBox="0 0 24 24" className={className} aria-hidden focusable="false">
      <path d="M15 3a9 9 0 1 0 6 15 7.500 7.500 0 1 1-6-15Z" fill="#ffe9a8" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" className={className} aria-hidden focusable="false">
      <path d={starPath(12, 12.500, 10, 4.200, 5)} fill="#bfe3ff" />
    </svg>
  );
}

export function DirectionArrows({ dir, reverseVisible }: { dir: 1 | -1; reverseVisible:boolean }) {
  return (
    <svg viewBox="0 0 100 100" className={`dir-ring ${dir === 1 ? 'cw' : 'ccw'} ${reverseVisible ? 'direction-changed' : ''}`} aria-hidden focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="2.200" strokeLinecap="round" transform={dir === 1 ? '' : 'translate(100 0) scale(-1 1)'}>
        {[0, 180].map(angle => (
          <path key={angle} transform={`rotate(${angle} 50 50)`} strokeLinejoin="round"
            d="M16 60 A36 36 0 0 1 50 14 M44 9 L50 14 L44 19" />
        ))}
      </g>
    </svg>
  );
}
