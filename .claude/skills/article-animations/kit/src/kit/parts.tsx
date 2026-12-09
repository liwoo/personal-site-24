import React from 'react';
import {MONO, P, SANS, lineTone, toneOf} from './theme';
import {k01} from './motion';

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * Inline markup for any figure text:
 * **strong**   ==warn==   ++ok++   ^^highlighter^^
 */
export const Rich: React.FC<{text: string}> = ({text}) => {
  const parts = text.split(/(\*\*[^*]+\*\*|==[^=]+==|\+\+[^+]+\+\+|\^\^[^^]+\^\^)/g).filter(Boolean);
  return (
    <>
      {parts.map((p, i) => {
        if (p.startsWith('**')) return <b key={i} style={{color: P.strong, fontWeight: 700}}>{p.slice(2, -2)}</b>;
        if (p.startsWith('==')) return <b key={i} style={{color: P.warn, fontWeight: 700}}>{p.slice(2, -2)}</b>;
        if (p.startsWith('++')) return <b key={i} style={{color: P.accentInk, fontWeight: 700}}>{p.slice(2, -2)}</b>;
        if (p.startsWith('^^'))
          return <span key={i} style={{background: `linear-gradient(transparent ${P.markStop}, ${P.mark} ${P.markStop})`, color: P.markText, padding: '0 4px'}}>{p.slice(2, -2)}</span>;
        return <React.Fragment key={i}>{p}</React.Fragment>;
      })}
    </>
  );
};

export const Kicker: React.FC<{text: string; color?: string}> = ({text, color}) => (
  <div style={{fontFamily: MONO, fontWeight: 500, fontSize: 22, letterSpacing: 3, textTransform: 'uppercase', color: color ?? P.muted}}>{text}</div>
);

/** Kicker + title, top left. `titles: [[at, kicker, title], ...]` swaps them mid-figure. */
export const Heading: React.FC<{s: Any; t: number}> = ({s, t}) => {
  if (!s.title) return null;
  const cur = s.titles ? ([...s.titles].reverse().find((x: Any) => t >= x[0]) ?? [0, s.kicker, s.title]) : [0, s.kicker, s.title];
  return (
    <div style={{position: 'absolute', left: 96, right: 96, top: 64, opacity: k01(t, 0, 0.3)}}>
      {cur[1] && <Kicker text={cur[1]} />}
      <div style={{fontFamily: SANS, fontWeight: 700, fontSize: 56, letterSpacing: -1.2, color: P.ink, marginTop: 8}}>
        <Rich text={cur[2]} />
      </div>
    </div>
  );
};

export const Chip: React.FC<{text: string; tone?: string; style?: React.CSSProperties}> = ({text, tone, style}) => {
  const [bg, fg] = toneOf(tone);
  return <span style={{fontFamily: MONO, fontWeight: 500, fontSize: 22, color: fg, background: bg, padding: '6px 12px', borderRadius: 6, whiteSpace: 'nowrap', ...style}}>{text}</span>;
};

/** Pull-quote notes with a rule on the left. `notes: [{at, to?, text, x?, y?, w?, tone?}]` */
export const Notes: React.FC<{s: Any; t: number}> = ({s, t}) => (
  <>
    {(s.notes ?? [])
      .filter((n: Any) => t >= n.at && t < (n.to ?? 1e9))
      .map((n: Any, i: number) => (
        <div key={i} style={{position: 'absolute', left: n.x ?? 96, top: n.y ?? 940, maxWidth: n.w ?? 1300, fontFamily: SANS, fontSize: 30, lineHeight: 1.3, color: P.text,
          opacity: k01(t, n.at, 0.3), borderLeft: `5px solid ${lineTone(n.tone)}`, paddingLeft: 18}}>
          <Rich text={n.text} />
        </div>
      ))}
  </>
);
