import React from 'react';
import {AbsoluteFill} from 'remotion';
import {MONO, P, SANS} from './kit/theme';
import {k01} from './kit/motion';
import {Chip, Heading, Notes, Rich} from './kit/parts';
import type {SceneProps} from './kit/scenes';

// Tally: rows of outcomes that land one by one, with a running score.
// scene.rows: [{label, sub?, at, outcomes: "1001101010"}]  1 = ok, 0 = warn
// scene.legend?: [okText, warnText]   scene.step?: seconds between dots (0.2)
type Row = {label: string; sub?: string; at: number; outcomes: string};
const Tally: React.FC<SceneProps> = ({s, t}) => {
  const step = s.step ?? 0.2;
  const rows: Row[] = s.rows;
  const DX = 92, R = 34, X0 = 740;
  return (
    <AbsoluteFill style={{background: P.paper}}>
      <Heading s={s} t={t} />
      {rows.map((r, ri) => {
        const y = 300 + ri * 250;
        const shown = r.outcomes.split('').filter((_, i) => t >= r.at + i * step);
        const ok = shown.filter((c) => c === '1').length;
        const done = shown.length === r.outcomes.length;
        const all = ok === r.outcomes.length;
        return (
          <div key={ri} style={{position: 'absolute', left: 0, top: y, width: 1920, height: 160, opacity: k01(t, r.at - 0.3, 0.3)}}>
            <div style={{position: 'absolute', left: 96, top: 28, width: 600}}>
              <div style={{fontFamily: SANS, fontWeight: 600, fontSize: 40, color: P.ink, lineHeight: 1.1}}><Rich text={r.label} /></div>
              {r.sub && <div style={{fontFamily: SANS, fontSize: 26, color: P.muted, marginTop: 10, lineHeight: 1.25}}>{r.sub}</div>}
            </div>
            {r.outcomes.split('').map((c, i) => {
              const k = k01(t, r.at + i * step, 0.25);
              if (k <= 0) return <div key={i} style={{position: 'absolute', left: X0 + i * DX, top: 80 - R, width: 2 * R, height: 2 * R, borderRadius: R, border: `2px dashed ${P.rule}`, boxSizing: 'border-box'}} />;
              const good = c === '1';
              return (
                <div key={i} style={{position: 'absolute', left: X0 + i * DX, top: 80 - R, width: 2 * R, height: 2 * R, borderRadius: R, background: good ? P.chipOkBg : P.chipWarnBg,
                  color: good ? P.chipOkFg : P.chipWarnFg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: SANS, fontWeight: 700, fontSize: 34,
                  transform: `scale(${0.6 + 0.4 * k})`, opacity: k}}>{good ? '✓' : '✕'}</div>
              );
            })}
            <div style={{position: 'absolute', left: X0 + r.outcomes.length * DX + 24, top: 38, fontFamily: MONO, fontWeight: 500, fontSize: 56, lineHeight: 1,
              color: done ? (all ? P.accentInk : P.warn) : P.ink}}>
              {ok}<span style={{fontSize: 30, color: P.muted}}>/{r.outcomes.length}</span>
            </div>
          </div>
        );
      })}
      {s.legend && (
        <div style={{position: 'absolute', left: X0, top: 300 + rows.length * 250 - 40, display: 'flex', gap: 18, opacity: k01(t, rows[0].at, 0.3)}}>
          <Chip text={`✓ ${s.legend[0]}`} tone="ok" />
          <Chip text={`✕ ${s.legend[1]}`} tone="warn" />
        </div>
      )}
      <Notes s={s} t={t} />
    </AbsoluteFill>
  );
};

export const CUSTOM: Record<string, React.FC<SceneProps>> = {Tally};
