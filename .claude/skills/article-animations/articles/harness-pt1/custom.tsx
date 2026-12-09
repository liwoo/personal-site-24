import React from 'react';
import {AbsoluteFill} from 'remotion';
import {MONO, P, SANS} from './kit/theme';
import {k01} from './kit/motion';
import {Chip, Heading, Notes, Rich} from './kit/parts';
import type {SceneProps} from './kit/scenes';

// Spectrum: columns that each build a stack of layers from the bottom up, ending in an outcome chip.
// scene.stages: [{title, sub, at, layers: [{text, at, dark?}], out: {text, tone, at}}]
type Layer = {text: string; at: number; dark?: boolean};
type Stage = {title: string; sub: string; at: number; layers: Layer[]; out: {text: string; tone: string; at: number}};

const COL_W = 520, GAP = 72, BASE = 820, LH = 70;

const Spectrum: React.FC<SceneProps> = ({s, t}) => {
  const stages: Stage[] = s.stages;
  const x0 = (1920 - (stages.length * COL_W + (stages.length - 1) * GAP)) / 2;
  return (
    <AbsoluteFill style={{background: P.paper}}>
      <Heading s={s} t={t} />
      {stages.map((st, i) => {
        const x = x0 + i * (COL_W + GAP);
        const k = k01(t, st.at, 0.35);
        return (
          <div key={i} style={{position: 'absolute', left: x, top: 0, width: COL_W, height: 1080, opacity: k}}>
            <div style={{position: 'absolute', left: 0, top: 220, width: COL_W}}>
              <div style={{fontFamily: MONO, fontSize: 22, letterSpacing: 2, color: P.muted}}>{String(i + 1).padStart(2, '0')}</div>
              <div style={{fontFamily: SANS, fontWeight: 700, fontSize: 42, color: P.ink, marginTop: 4}}><Rich text={st.title} /></div>
              <div style={{fontFamily: SANS, fontSize: 26, color: P.muted, marginTop: 6}}>{st.sub}</div>
            </div>
            {st.layers.map((l, j) => {
              const lk = k01(t, l.at, 0.3);
              if (lk <= 0) return null;
              return (
                <div key={j} style={{position: 'absolute', left: 0, width: COL_W, top: BASE - (j + 1) * LH, height: LH - 10, boxSizing: 'border-box', borderRadius: 10,
                  background: l.dark ? P.nodeDark : P.card, border: `2px solid ${l.dark ? P.nodeDark : P.rule}`, display: 'flex', alignItems: 'center', padding: '0 22px',
                  fontFamily: SANS, fontWeight: l.dark ? 600 : 500, fontSize: 28, color: l.dark ? P.nodeDarkText : P.ink, opacity: lk, transform: `translateY(${(1 - lk) * -18}px)`}}>
                  {l.text}
                </div>
              );
            })}
            {t >= st.out.at && (
              <div style={{position: 'absolute', left: 0, top: BASE + 16, opacity: k01(t, st.out.at, 0.3)}}>
                <Chip text={st.out.text} tone={st.out.tone} style={{fontSize: 26, padding: '8px 16px'}} />
              </div>
            )}
          </div>
        );
      })}
      <Notes s={s} t={t} />
    </AbsoluteFill>
  );
};

export const CUSTOM: Record<string, React.FC<SceneProps>> = {Spectrum};
