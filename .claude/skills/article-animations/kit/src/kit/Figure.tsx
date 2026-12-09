import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame} from 'remotion';
import {P, setTheme, type Theme} from './theme';
import {FADE, FPS, clamp, lastBeat, loopTiming} from './motion';
import {Chart, Code, Cover, Diagram, Trace, type SceneProps} from './scenes';
import {CUSTOM} from '../custom';
import ARTICLE from '../article.json';

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
export type FigureDef = {id: string; alt: string; scene: Any; play?: number; speed?: number};

export const article = ARTICLE as {slug: string; cover: Any; figures: FigureDef[]};
const KINDS: Record<string, React.FC<SceneProps>> = {diagram: Diagram, code: Code, trace: Trace, chart: Chart};
const sceneOf = (f: FigureDef) => (f.scene.kind === 'custom' ? CUSTOM[f.scene.name] : KINDS[f.scene.kind]);

/** Seconds of motion before the hold. Custom scenes must set `play`. */
export const playOf = (f: FigureDef) => f.play ?? (f.scene.kind === 'custom' ? 4 : lastBeat(f.scene));
export const timingOf = (f: FigureDef) => loopTiming(playOf(f), f.speed);

// One loop: play the scene, settle, hold the final state (the poster), fade to paper.
export const Figure: React.FC<{id: string; theme: Theme}> = ({id, theme}) => {
  setTheme(theme);
  const f = article.figures.find((x) => x.id === id);
  if (!f) throw new Error(`No figure "${id}" in article.json`);
  const C = sceneOf(f);
  if (!C) throw new Error(`Figure "${id}": unknown scene kind "${f.scene.kind}${f.scene.name ? `:${f.scene.name}` : ''}"`);
  const {playEnd, fadeAt} = timingOf(f);
  const tau = useCurrentFrame() / FPS;
  const t = Math.min(tau, playEnd) * (f.speed ?? 1);
  const fade = interpolate(tau, [fadeAt, fadeAt + FADE], [1, 0], clamp);
  return (
    <AbsoluteFill style={{background: P.paper}}>
      <AbsoluteFill style={{opacity: fade}}>
        <C s={f.scene} t={t} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export const CoverStill: React.FC<{theme: Theme}> = ({theme}) => {
  setTheme(theme);
  return <Cover s={article.cover} />;
};
