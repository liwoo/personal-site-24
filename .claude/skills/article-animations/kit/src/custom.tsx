import React from 'react';
import {AbsoluteFill} from 'remotion';
import {MONO, P, SANS} from './kit/theme';
import {k01} from './kit/motion';
import {Heading, Notes, Rich} from './kit/parts';
import type {SceneProps} from './kit/scenes';

// Bespoke scenes for this article. Use them with {"scene": {"kind": "custom", "name": "<key>", ...}}
// and give the figure an explicit "play" (seconds of motion). Read colours from P, never hardcode them,
// and drive everything from t so the scene renders the same in both themes and at any frame.

// Example: numbered steps that land one by one. scene.steps: [{at, text}]
const Steps: React.FC<SceneProps> = ({s, t}) => (
  <AbsoluteFill style={{background: P.paper}}>
    <Heading s={s} t={t} />
    {s.steps.map((st: {at: number; text: string}, i: number) => {
      const k = k01(t, st.at, 0.35);
      return (
        <div key={i} style={{position: 'absolute', left: 96, right: 96, top: 250 + i * 150, display: 'flex', alignItems: 'center', gap: 36, opacity: k, transform: `translateX(${(1 - k) * -24}px)`}}>
          <div style={{width: 92, height: 92, borderRadius: 46, background: P.ink, color: P.paper, fontFamily: MONO, fontWeight: 500, fontSize: 40, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0}}>{i + 1}</div>
          <div style={{fontFamily: SANS, fontSize: 46, fontWeight: 600, color: P.ink, lineHeight: 1.15}}><Rich text={st.text} /></div>
        </div>
      );
    })}
    <Notes s={s} t={t} />
  </AbsoluteFill>
);

export const CUSTOM: Record<string, React.FC<SceneProps>> = {Steps};
