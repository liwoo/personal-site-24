import React from 'react';
import {AbsoluteFill} from 'remotion';
import {MONO, P, SANS} from './kit/theme';
import {easeInOut, k01} from './kit/motion';
import {Chip, Heading, Notes} from './kit/parts';
import type {SceneProps} from './kit/scenes';

// Scatter: words land in a 2D "embedding space", then a query word arrives and measures its
// distance to each one; the nearest gets a solid line and a chip.
// scene.points: [{word, x, y, at}]   scene.query: {word, x, y, at, linksAt, nearestAt, nearestText}
// scene.axes?: [xLabel, yLabel]      Coordinates are canvas pixels inside the plot box.
type Pt = {word: string; x: number; y: number; at: number};
const BOX = {x0: 260, y0: 230, x1: 1660, y1: 860};

const Dot: React.FC<{p: Pt; t: number; hot?: boolean}> = ({p, t, hot}) => {
  const k = k01(t, p.at, 0.3);
  if (k <= 0) return null;
  return (
    <>
      <div style={{position: 'absolute', left: p.x - 14, top: p.y - 14, width: 28, height: 28, borderRadius: 14, background: hot ? P.accentInk : P.ink, transform: `scale(${k})`}} />
      <div style={{position: 'absolute', left: p.x + 26, top: p.y - 24, fontFamily: SANS, fontWeight: 600, fontSize: 36, color: hot ? P.accentInk : P.ink, opacity: k}}>{p.word}</div>
    </>
  );
};

const Scatter: React.FC<SceneProps> = ({s, t}) => {
  const pts: Pt[] = s.points;
  const q = s.query;
  const dist = (p: Pt) => Math.hypot(p.x - q.x, p.y - q.y);
  const nearest = [...pts].sort((a, b) => dist(a) - dist(b))[0];
  const axK = k01(t, 0, 0.4);
  const [xl, yl] = s.axes ?? ['dimension 1', 'dimension 2'];
  return (
    <AbsoluteFill style={{background: P.paper}}>
      <Heading s={s} t={t} />
      <svg width={1920} height={1080} style={{position: 'absolute', left: 0, top: 0}}>
        <line x1={BOX.x0} y1={BOX.y1} x2={BOX.x0 + (BOX.x1 - BOX.x0) * axK} y2={BOX.y1} stroke={P.rule} strokeWidth={3} />
        <line x1={BOX.x0} y1={BOX.y1} x2={BOX.x0} y2={BOX.y1 - (BOX.y1 - BOX.y0) * axK} stroke={P.rule} strokeWidth={3} />
        {pts.map((p, i) => {
          const k = easeInOut((t - (q.linksAt + i * 0.15)) / 0.5);
          if (k <= 0) return null;
          const hot = p === nearest && t >= q.nearestAt;
          return (
            <line key={i} x1={q.x} y1={q.y} x2={q.x + (p.x - q.x) * k} y2={q.y + (p.y - q.y) * k} stroke={hot ? P.accentInk : P.muted}
              strokeWidth={hot ? 5 : 2} strokeDasharray={hot ? undefined : '8 8'} opacity={hot ? 1 : 0.8} />
          );
        })}
      </svg>
      <div style={{position: 'absolute', left: BOX.x1 - 200, top: BOX.y1 + 18, width: 200, textAlign: 'right', fontFamily: MONO, fontSize: 22, color: P.muted, opacity: axK}}>{xl}</div>
      <div style={{position: 'absolute', left: BOX.x0 - 20, top: BOX.y0 - 44, fontFamily: MONO, fontSize: 22, color: P.muted, opacity: axK}}>{yl}</div>
      {pts.map((p, i) => <Dot key={i} p={p} t={t} hot={p === nearest && t >= q.nearestAt} />)}
      {t >= q.at && (
        <>
          <div style={{position: 'absolute', left: q.x - 20, top: q.y - 20, width: 40, height: 40, borderRadius: 20, background: P.mark, border: `4px solid ${P.ink}`, boxSizing: 'border-box', transform: `scale(${k01(t, q.at, 0.3)})`}} />
          <div style={{position: 'absolute', left: q.x - 30, top: q.y + 30, transform: 'translateX(-50%)', opacity: k01(t, q.at, 0.3)}}>
            <span style={{fontFamily: SANS, fontWeight: 700, fontSize: 38, color: P.markText === 'inherit' ? P.ink : P.markText, background: P.mark, padding: '2px 12px', borderRadius: 6}}>{q.word}</span>
          </div>
        </>
      )}
      {t >= q.nearestAt && (
        <div style={{position: 'absolute', left: (q.x + nearest.x) / 2 + 30, top: (q.y + nearest.y) / 2 - 70, opacity: k01(t, q.nearestAt, 0.3)}}>
          <Chip text={q.nearestText ?? `nearest: ${nearest.word}`} tone="ok" />
        </div>
      )}
      <Notes s={s} t={t} />
    </AbsoluteFill>
  );
};

export const CUSTOM: Record<string, React.FC<SceneProps>> = {Scatter};
