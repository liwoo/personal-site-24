import {loadFont as loadSans} from '@remotion/google-fonts/Inter';
import {loadFont as loadMono} from '@remotion/google-fonts/IBMPlexMono';

// "Field notes" look: cream paper, forest ink, lime highlighter. The dark set was tuned on
// /agent-drift: lighter warn, dark text on the lime mark, a quieter band, deeper shadows.
export const {fontFamily: SANS} = loadSans('normal', {weights: ['400', '500', '600', '700'], subsets: ['latin']});
export const {fontFamily: MONO} = loadMono('normal', {weights: ['400', '500'], subsets: ['latin']});

const LIGHT = {
  paper: '#F6F3EC', card: '#FFFFFF', ink: '#173E34', text: '#22302A', muted: '#66716B', rule: '#D9D3C6',
  accent: '#B9D58E', accentInk: '#3E6B2E', warn: '#9D4B37', strong: '#173E34',
  // ^^highlight^^: lime band behind the text. Light: a low marker stroke; dark: a full block with dark text.
  mark: '#B9D58E', markText: 'inherit', markStop: '55%', bandOpacity: '0.35',
  code: '#FBFAF6', codeBar: '#F1EEE6', lineNo: '#B7B0A2', fn: '#2F5D8A', codeStr: '#3E6B2E', codeNum: '#9D4B37',
  hlOk: 'rgba(185,213,142,0.45)', hlWarn: 'rgba(157,75,55,0.12)',
  nodeDark: '#173E34', nodeDarkText: '#F6F3EC', nodeDarkSub: 'rgba(246,243,236,0.7)', nodeDarkIcon: '#B9D58E',
  barRoot: '#173E34', barChild: '#3E6B2E', barLocked: '#2E5A4C', barFail: '#9D4B37', barText: '#FFFFFF',
  lockedBg: 'rgba(23,62,52,0.04)', shadow: 'rgba(23,62,52,0.2)',
  chipInkBg: '#173E34', chipInkFg: '#FFFFFF', chipOkBg: '#3E6B2E', chipOkFg: '#FFFFFF', chipWarnBg: '#9D4B37', chipWarnFg: '#FFFFFF',
  chipAccentBg: '#B9D58E', chipAccentFg: '#173E34', chipGhostBg: '#FFFFFF', chipGhostFg: '#173E34',
};
const DARK: typeof LIGHT = {
  paper: '#1B1D1B', card: '#242826', ink: '#E4EEE7', text: '#D3D8D4', muted: '#8F9991', rule: '#3A403C',
  accent: '#B9D58E', accentInk: '#8CC06B', warn: '#E08A6E', strong: '#F1F6F2',
  mark: '#B9D58E', markText: '#17201B', markStop: '8%', bandOpacity: '0.16',
  code: '#1F2220', codeBar: '#272B28', lineNo: '#59615B', fn: '#8DB8E8', codeStr: '#A8D08A', codeNum: '#E8A08A',
  hlOk: 'rgba(185,213,142,0.16)', hlWarn: 'rgba(224,138,110,0.18)',
  nodeDark: '#2D4B3F', nodeDarkText: '#EEF4EF', nodeDarkSub: 'rgba(238,244,239,0.7)', nodeDarkIcon: '#B9D58E',
  barRoot: '#2B5B47', barChild: '#4A7A36', barLocked: '#35594C', barFail: '#A9533C', barText: '#F3F7F4',
  lockedBg: 'rgba(228,238,231,0.04)', shadow: 'rgba(0,0,0,0.45)',
  chipInkBg: '#E4EEE7', chipInkFg: '#17201B', chipOkBg: '#4F7F3A', chipOkFg: '#F3F7F4', chipWarnBg: '#B4583F', chipWarnFg: '#FFFFFF',
  chipAccentBg: '#B9D58E', chipAccentFg: '#17201B', chipGhostBg: '#242826', chipGhostFg: '#E4EEE7',
};

export type Theme = 'light' | 'dark';
export type Palette = typeof LIGHT;

// The live palette. Every component reads P at render time, and each composition calls
// setTheme() before rendering, so one component tree serves both themes. Never hardcode a colour.
export const P: Palette = {...LIGHT};
export const setTheme = (name: Theme) => Object.assign(P, name === 'dark' ? DARK : LIGHT);

export type Tone = 'ink' | 'accent' | 'warn' | 'ok' | 'ghost';
export const toneOf = (k?: string): [string, string] =>
  (({ink: [P.chipInkBg, P.chipInkFg], accent: [P.chipAccentBg, P.chipAccentFg], warn: [P.chipWarnBg, P.chipWarnFg], ok: [P.chipOkBg, P.chipOkFg], ghost: [P.chipGhostBg, P.chipGhostFg]}) as Record<string, [string, string]>)[k ?? 'ink'] ?? [P.chipInkBg, P.chipInkFg];
export const lineTone = (k?: string) => (k === 'warn' ? P.warn : k === 'ok' ? P.accentInk : P.ink);
