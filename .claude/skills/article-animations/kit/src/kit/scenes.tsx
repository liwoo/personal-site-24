import React from 'react';
import {AbsoluteFill, interpolate} from 'remotion';
import {MONO, P, SANS, lineTone} from './theme';
import {camAt, clamp, easeInOut, easeOut, k01} from './motion';
import {Chip, Heading, Kicker, Notes, Rich} from './parts';

// Data-driven scenes on a 1920x1080 canvas. Times are seconds from the start of the figure.
// Field reference: ../../reference/scenes.md

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
export type SceneProps = {s: Any; t: number};

// ---------- diagram: boxes appear, edges draw, labelled packets travel, nodes change state ----------
const anchor = (a: Any, b: Any) => {
  const acx = a.x + a.w / 2, acy = a.y + a.h / 2, bcx = b.x + b.w / 2, bcy = b.y + b.h / 2;
  if (Math.abs(bcx - acx) > Math.abs(bcy - acy)) {
    const dir = Math.sign(bcx - acx);
    return [[acx + (dir * a.w) / 2, acy], [bcx - (dir * b.w) / 2, bcy]];
  }
  const dir = Math.sign(bcy - acy);
  return [[acx, acy + (dir * a.h) / 2], [bcx, bcy - (dir * b.h) / 2]];
};

export const Diagram: React.FC<SceneProps> = ({s, t}) => {
  const N: Record<string, Any> = Object.fromEntries(s.nodes.map((n: Any) => [n.id, n]));
  const cam = s.cam ? camAt(s.cam, t) : [0, 960, 600, 1];
  const z = cam[3];
  return (
    <AbsoluteFill style={{background: P.paper}}>
      <Heading s={s} t={t} />
      <div style={{position: 'absolute', left: 0, top: 0, width: 1920, height: 1080, transform: `translate(${960 - cam[1] * z}px, ${600 - cam[2] * z}px) scale(${z})`, transformOrigin: '0 0'}}>
        <svg width={1920} height={1080} style={{position: 'absolute', left: 0, top: 0, overflow: 'visible'}}>
          {(s.edges ?? []).map((e: Any, i: number) => {
            const [[x1, y1], [x2, y2]] = anchor(N[e.a], N[e.b]);
            const k = easeInOut((t - e.at) / 0.5);
            if (k <= 0) return null;
            const c = e.warnAt !== undefined && t >= e.warnAt ? P.warn : P.ink;
            return (
              <g key={i}>
                <line x1={x1} y1={y1} x2={x1 + (x2 - x1) * k} y2={y1 + (y2 - y1) * k} stroke={c} strokeWidth={3} strokeDasharray={e.dashed ? '10 8' : undefined} />
                {k >= 1 && <circle cx={x2} cy={y2} r={6} fill={c} />}
                {e.label && k >= 1 && (Math.abs(x2 - x1) < Math.abs(y2 - y1)
                  ? <text x={(x1 + x2) / 2 + 16} y={(y1 + y2) / 2 + 7} textAnchor="start" fontFamily={MONO} fontSize={20} fill={P.muted}>{e.label}</text>
                  : <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 14} textAnchor="middle" fontFamily={MONO} fontSize={20} fill={P.muted}>{e.label}</text>)}
              </g>
            );
          })}
        </svg>
        {s.nodes.map((n: Any) => {
          const k = k01(t, n.at, 0.33);
          if (k <= 0) return null;
          const st = [...(s.states ?? [])].reverse().find((x: Any) => x.node === n.id && t >= x.at);
          const tone = st?.tone ?? n.tone;
          const border = tone === 'warn' ? P.warn : tone === 'ok' ? P.accentInk : st?.hot || n.hot ? P.ink : P.rule;
          return (
            <div key={n.id} style={{position: 'absolute', left: n.x, top: n.y, width: n.w, height: n.h, boxSizing: 'border-box', background: n.dark ? P.nodeDark : P.card,
              border: `${border === P.rule ? 2 : 3}px ${n.dashed ? 'dashed' : 'solid'} ${border}`, borderRadius: 12, padding: '18px 22px', opacity: k,
              transform: `translateY(${(1 - k) * 12}px)`, display: 'flex', flexDirection: 'column', justifyContent: 'center'}}>
              {n.icon && <div style={{fontFamily: MONO, fontSize: 20, color: n.dark ? P.nodeDarkIcon : P.muted, marginBottom: 6}}>{n.icon}</div>}
              <div style={{fontFamily: SANS, fontWeight: 600, fontSize: n.big ? 38 : 32, color: n.dark ? P.nodeDarkText : P.ink, lineHeight: 1.1}}>{st?.title ?? n.title}</div>
              {(st?.sub ?? n.sub) && <div style={{fontFamily: SANS, fontSize: 22, color: n.dark ? P.nodeDarkSub : P.muted, marginTop: 6, lineHeight: 1.25}}>{st?.sub ?? n.sub}</div>}
              {st?.badge && <Chip text={st.badge} tone={st.tone ?? 'accent'} style={{position: 'absolute', right: 12, top: -16}} />}
            </div>
          );
        })}
        {(s.packets ?? []).map((pk: Any, i: number) => {
          if (t < pk.s || t > pk.e) return null;
          const [[x1, y1], [x2, y2]] = anchor(N[pk.a], N[pk.b]);
          const p = easeInOut((t - pk.s) / (pk.e - pk.s));
          const o = interpolate(t, [pk.s, pk.s + 0.12, pk.e - 0.15, pk.e], [0, 1, 1, 0], clamp);
          return (
            <div key={i} style={{position: 'absolute', left: x1 + (x2 - x1) * p, top: y1 + (y2 - y1) * p, transform: 'translate(-50%,-50%)', opacity: o}}>
              <Chip text={pk.label} tone={pk.tone ?? 'ink'} style={{fontSize: 21}} />
            </div>
          );
        })}
      </div>
      {(s.counters ?? []).filter((c: Any) => t >= c.at).map((c: Any, i: number) => {
        const v = Math.round(interpolate(t, [c.at, c.at + c.dur], [c.from, c.to], clamp));
        return (
          <div key={i} style={{position: 'absolute', left: c.x, top: c.y, fontFamily: MONO, fontSize: 26, color: P.ink, background: P.card, padding: '10px 18px', borderRadius: 8, border: `2px solid ${P.rule}`}}>
            {c.label} <b>{v.toLocaleString('en-GB')}</b>
          </div>
        );
      })}
      <Notes s={s} t={t} />
    </AbsoluteFill>
  );
};

// ---------- code: panes that type themselves in, with highlights and run output ----------
const KW = /^(from|import|def|with|as|for|in|if|elif|else|return|range|not|and|or|True|False|None|const|let|await|async|function|export|func|package|type|struct|var|nil|defer|go|interface)$/;
const tokens = (line: string) => {
  const out: [string, string][] = [];
  const re = /(#.*$|\/\/.*$)|(f?"[^"]*"?|'[^']*'?)|(\b\d[\d_.]*\b)|([A-Za-z_][A-Za-z0-9_]*)|(\s+)|(.)/g;
  let m;
  while ((m = re.exec(line))) {
    if (m[1]) out.push([m[1], 'c']);
    else if (m[2]) out.push([m[2], 's']);
    else if (m[3]) out.push([m[3], 'n']);
    else if (m[4]) out.push([m[4], KW.test(m[4]) ? 'k' : line.slice(re.lastIndex).startsWith('(') ? 'f' : 'v']);
    else out.push([m[0], 'v']);
  }
  return out;
};
const col = (k: string): React.CSSProperties =>
  (({c: {color: P.muted, fontStyle: 'italic'}, s: {color: P.codeStr}, n: {color: P.codeNum}, k: {color: P.ink, fontWeight: 500}, f: {color: P.fn}, v: {color: P.text}}) as Record<string, React.CSSProperties>)[k];

const Pane: React.FC<{p: Any; t: number}> = ({p, t}) => {
  const fs = p.fontSize ?? 27, lh = fs * 1.55;
  const outs = (p.outputs ?? []).filter((o: Any) => t >= o.at);
  return (
    <div style={{position: 'absolute', left: p.x, top: p.y ?? 190, width: p.w, height: p.h ?? 700, background: P.code, border: `2px solid ${P.rule}`, borderRadius: 12, overflow: 'hidden', opacity: k01(t, p.at ?? 0, 0.3)}}>
      <div style={{height: 52, borderBottom: `2px solid ${P.rule}`, display: 'flex', alignItems: 'center', padding: '0 22px', gap: 14, fontFamily: MONO, fontSize: 21, color: P.muted, background: P.codeBar}}>
        <span style={{color: P.ink, fontWeight: 500}}>{p.file}</span>
        {p.tag && <span>· {p.tag}</span>}
      </div>
      <div style={{padding: '18px 0', position: 'relative'}}>
        {(p.hl ?? []).filter((h: Any) => t >= h.at && t < (h.to ?? 1e9)).map((h: Any, i: number) => (
          <div key={i} style={{position: 'absolute', left: 0, right: 0, top: 18 + h.from * lh, height: (h.until - h.from + 1) * lh, background: h.tone === 'warn' ? P.hlWarn : P.hlOk, opacity: k01(t, h.at, 0.25)}} />
        ))}
        {p.lines.map((ln: Any, i: number) => {
          if (t < ln.at) return <div key={i} style={{height: lh}} />;
          const n = Math.floor(Math.max(0, (t - ln.at) * (p.cps ?? 38)));
          const typing = n < ln.text.length;
          return (
            <div key={i} style={{display: 'flex', height: lh, alignItems: 'center', fontFamily: MONO, fontSize: fs, whiteSpace: 'pre', position: 'relative'}}>
              <span style={{width: 58, textAlign: 'right', paddingRight: 20, color: P.lineNo, fontSize: fs * 0.8}}>{i + 1}</span>
              {tokens(ln.text.slice(0, n)).map(([tx, k], j) => <span key={j} style={col(k)}>{tx}</span>)}
              {typing && <span style={{display: 'inline-block', width: 3, height: fs * 1.1, background: P.ink, marginLeft: 2}} />}
            </div>
          );
        })}
      </div>
      {outs.length > 0 && (
        <div style={{position: 'absolute', left: 0, right: 0, bottom: 0, borderTop: `2px solid ${P.rule}`, background: P.codeBar, padding: '14px 22px', fontFamily: MONO, fontSize: 23, lineHeight: 1.6}}>
          {outs.map((o: Any, i: number) => (
            <div key={i} style={{color: o.tone === 'warn' ? P.warn : o.tone === 'ok' ? P.accentInk : P.text, opacity: k01(t, o.at, 0.2)}}>{o.text}</div>
          ))}
        </div>
      )}
    </div>
  );
};

export const Code: React.FC<SceneProps> = ({s, t}) => (
  <AbsoluteFill style={{background: P.paper}}>
    <Heading s={s} t={t} />
    {s.panes.map((p: Any, i: number) => <Pane key={i} p={p} t={t} />)}
    {(s.side ?? []).filter((n: Any) => t >= n.at && t < (n.to ?? 1e9)).map((n: Any, i: number) => (
      <div key={i} style={{position: 'absolute', left: s.sideX ?? 1300, top: n.y, width: 1824 - (s.sideX ?? 1300), fontFamily: SANS, fontSize: 30, lineHeight: 1.3, color: P.text,
        opacity: k01(t, n.at, 0.3), transform: `translateY(${(1 - k01(t, n.at, 0.3)) * 10}px)`, borderLeft: `5px solid ${lineTone(n.tone)}`, paddingLeft: 18}}>
        <Rich text={n.text} />
      </div>
    ))}
    {s.caption && <div style={{position: 'absolute', left: 96, top: 1010, fontFamily: MONO, fontSize: 20, color: P.muted}}>{s.caption}</div>}
    <Notes s={s} t={t} />
  </AbsoluteFill>
);

// ---------- trace: a span waterfall that builds, can fail, gets grouped and locked, rejects an edit ----------
export const Trace: React.FC<SceneProps> = ({s, t}) => {
  const X0 = 700, X1 = 1824, Y0 = 300, RH = 92, ms = (v: number) => X0 + (v / s.totalMs) * (X1 - X0);
  const locked = s.lockAt !== undefined && t >= s.lockAt;
  const lockK = s.lockAt !== undefined ? k01(t, s.lockAt, 0.35) : 0;
  return (
    <AbsoluteFill style={{background: P.paper}}>
      <Heading s={s} t={t} />
      {s.header && <div style={{position: 'absolute', left: 96, top: 218, fontFamily: MONO, fontSize: 24, color: P.muted, opacity: k01(t, 0)}}>{s.header}</div>}
      {(s.ticks ?? [0, 0.25, 0.5, 0.75, 1].map((f) => f * s.totalMs)).map((v: number, i: number) => (
        <div key={i} style={{position: 'absolute', left: ms(v), top: Y0 - 20, height: s.rows.length * RH + 20, width: 1, background: P.rule}}>
          <div style={{position: 'absolute', top: -30, left: -60, width: 120, textAlign: 'center', fontFamily: MONO, fontSize: 20, color: P.muted}}>{s.tickLabels?.[i] ?? `${Math.round(v)}ms`}</div>
        </div>
      ))}
      {s.rows.map((r: Any, i: number) => {
        const k = k01(t, r.at, 0.3);
        if (k <= 0) return null;
        const grow = easeOut((t - r.at) / 0.5);
        const fail = r.failAt !== undefined && t >= r.failAt;
        const tam = s.tamper && s.tamper.row === i && t >= s.tamper.at;
        const rej = tam && t >= s.tamper.at + 0.9;
        const bg = fail ? P.barFail : r.depth === 0 ? P.barRoot : locked ? P.barLocked : P.barChild;
        return (
          <div key={i} style={{position: 'absolute', left: 0, top: Y0 + i * RH, width: 1920, height: RH, opacity: k}}>
            <div style={{position: 'absolute', left: 96 + r.depth * 40, top: 24, fontFamily: MONO, fontSize: 26, color: P.ink}}>{r.depth > 0 ? '└ ' : ''}{r.name}</div>
            <div style={{position: 'absolute', left: ms(r.start), top: 20, height: 46, width: Math.max(4, (ms(r.start + r.dur) - ms(r.start)) * grow), background: bg, borderRadius: 6,
              display: 'flex', alignItems: 'center', paddingLeft: 14, boxSizing: 'border-box', overflow: 'hidden'}}>
              <span style={{fontFamily: MONO, fontSize: 20, color: P.barText, whiteSpace: 'nowrap', opacity: grow}}>{fail ? r.failLabel : tam && !rej ? s.tamper.label : r.label}</span>
            </div>
            {rej && <Chip text={s.tamper.rejected} tone="warn" style={{position: 'absolute', left: ms(r.start + r.dur) + 20, top: 30}} />}
          </div>
        );
      })}
      {s.groupAt !== undefined && t >= s.groupAt && (
        <div style={{position: 'absolute', left: 72, top: Y0 - 8, width: 1776, height: s.rows.filter((r: Any) => t >= r.at).length * RH + 10, border: `3px solid ${locked ? P.ink : P.accentInk}`,
          borderRadius: 14, opacity: k01(t, s.groupAt, 0.3), background: locked ? P.lockedBg : 'transparent'}} />
      )}
      {lockK > 0 && (
        <div style={{position: 'absolute', right: 96, top: 206, display: 'flex', alignItems: 'center', gap: 14, opacity: lockK, transform: `translateY(${(1 - lockK) * -10}px)`}}>
          <svg width={34} height={42} viewBox="0 0 34 42">
            <rect x={3} y={18} width={28} height={22} rx={4} fill={P.ink} />
            <path d={`M9 18 V12 a8 8 0 0 1 16 0 V${18 - 6 * (1 - lockK)}`} stroke={P.ink} strokeWidth={4} fill="none" />
          </svg>
          <Chip text={s.lockLabel ?? 'write once · read many'} tone="ink" />
        </div>
      )}
      <Notes s={s} t={t} />
    </AbsoluteFill>
  );
};

// ---------- chart: points plot in, a "normal" band fades up, a flag marks the change ----------
export const Chart: React.FC<SceneProps> = ({s, t}) => {
  const X0 = 220, X1 = 1700, Y0 = 860, Y1 = 300;
  const x = (v: number) => X0 + ((v - s.xMin) / (s.xMax - s.xMin)) * (X1 - X0);
  const y = (v: number) => Y0 - ((v - s.yMin) / (s.yMax - s.yMin)) * (Y0 - Y1);
  const pts = s.points.filter((p: Any) => t >= p.at);
  return (
    <AbsoluteFill style={{background: P.paper}}>
      <Heading s={s} t={t} />
      <svg width={1920} height={1080} style={{position: 'absolute', left: 0, top: 0}}>
        <line x1={X0} y1={Y0} x2={X1} y2={Y0} stroke={P.rule} strokeWidth={2} />
        {s.band && t >= s.band.at && <rect x={X0} y={y(s.band.hi)} width={X1 - X0} height={y(s.band.lo) - y(s.band.hi)} fill={P.accent} opacity={Number(P.bandOpacity) * k01(t, s.band.at)} />}
        {(s.yTicks ?? []).map((v: number) => (
          <g key={v}>
            <line x1={X0} y1={y(v)} x2={X1} y2={y(v)} stroke={P.rule} strokeWidth={1} strokeDasharray="4 6" />
            <text x={X0 - 18} y={y(v) + 8} textAnchor="end" fontFamily={MONO} fontSize={22} fill={P.muted}>{v}</text>
          </g>
        ))}
        {(s.xTicks ?? []).map((v: number) => (
          <text key={v} x={x(v)} y={Y0 + 38} textAnchor="middle" fontFamily={MONO} fontSize={20} fill={P.muted}>{(s.xFmt ?? '{}').replace('{}', String(v))}</text>
        ))}
        {pts.length > 1 && <polyline points={pts.map((p: Any) => `${x(p.x)},${y(p.y)}`).join(' ')} fill="none" stroke={P.ink} strokeWidth={3} />}
        {pts.map((p: Any, i: number) => <circle key={i} cx={x(p.x)} cy={y(p.y)} r={11 * k01(t, p.at, 0.25)} fill={p.tone === 'warn' ? P.warn : P.ink} />)}
        {s.flag && t >= s.flag.at && <line x1={x(s.flag.x)} y1={Y1 - 20} x2={x(s.flag.x)} y2={Y0} stroke={P.warn} strokeWidth={3} strokeDasharray="8 6" opacity={k01(t, s.flag.at)} />}
      </svg>
      {s.yLabel && <div style={{position: 'absolute', left: 96, top: 200, fontFamily: MONO, fontSize: 22, color: P.muted}}>{s.yLabel}</div>}
      {s.flag && t >= s.flag.at && (
        <div style={{position: 'absolute', left: x(s.flag.x) - 430, top: Y1 - 70, width: 410, textAlign: 'right', opacity: k01(t, s.flag.at, 0.3)}}>
          <Chip text={s.flag.text} tone="warn" style={{fontSize: 24}} />
        </div>
      )}
      <Notes s={s} t={t} />
    </AbsoluteFill>
  );
};

// ---------- cover: the post's hero image (a still) ----------
export const Cover: React.FC<{s: Any}> = ({s}) => (
  <AbsoluteFill style={{background: P.paper}}>
    <div style={{position: 'absolute', left: 140, top: 330}}><Kicker text={s.kicker} /></div>
    <div style={{position: 'absolute', left: 140, right: 140, top: 380, fontFamily: SANS, fontWeight: 700, fontSize: s.size ?? 170, letterSpacing: -6, lineHeight: 1.05, color: P.ink}}>
      <Rich text={s.title} />
    </div>
    {s.line && (
      <div style={{position: 'absolute', left: 140, right: 300, top: s.lineTop ?? 620, fontFamily: SANS, fontSize: 50, lineHeight: 1.25, color: P.text}}>
        <Rich text={s.line} />
      </div>
    )}
  </AbsoluteFill>
);
