#!/usr/bin/env python3
"""Build vertical (1080x1920) analytics report cards + README for chienda.com.

Input  : raw JSON saved from the Vercel `aggregate_pageviews` tool (see tools/README.md)
         in  growth-reports/data/raw/  named  <since>_<untilExclusive>_<dimension>.json
Output : <out>/<label>-1.png, <label>-2.png, README.md  (+ the HTML used for rendering)

Usage:
  python3 build_report.py --period weekly --start 2026-11-23 --end 2026-11-29 \
      --prev-start 2026-11-16 --prev-end 2026-11-22 \
      --context-start 2026-11-30 --context-end 2026-12-05 \
      --title "chienda.com · Week 48 2026" --subtitle "Mon 23 – Sun 29 Nov 2026" \
      --out ../weekly/2026-W48 --recs recs.md --takeaways takeaways.txt --notes notes.md

--end / --prev-end / --context-end are INCLUSIVE dates. Needs only the stdlib + google-chrome.
"""
import argparse, glob, html, json, os, subprocess, sys, tempfile
from datetime import date, datetime, timedelta

ACCENT = "#6d28d9"       # rgb(109 40 217) – site violet
ACCENT_L = "#a78bfa"
HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_DATA = os.path.join(HERE, "..", "data", "raw")


def d(s): return datetime.strptime(s, "%Y-%m-%d").date()
def excl(s): return (d(s) + timedelta(days=1)).isoformat()


def load(data_dir, start, end, dim):
    """Load <start>_<end+1>_<dim>.json -> list of rows ([] if missing)."""
    p = os.path.join(data_dir, f"{start}_{excl(end)}_{dim}.json")
    if not os.path.exists(p):
        return None
    return json.load(open(p))["data"]


def totals(data_dir, start, end):
    rows = load(data_dir, start, end, "environment")
    if not rows:
        return None
    return {"visitors": sum(r["visitors"] for r in rows), "pageviews": sum(r["pageviews"] for r in rows)}


def daily(data_dir, start, end):
    out = {}
    for p in glob.glob(os.path.join(data_dir, "*_day.json")):
        for r in json.load(open(p))["data"]:
            day = r["timestamp"][:10]
            if start <= day <= end:
                out[day] = (r["visitors"], r["pageviews"])
    days, cur = [], d(start)
    while cur <= d(end):
        k = cur.isoformat()
        days.append((cur, *(out.get(k, (None, None)))))
        cur += timedelta(days=1)
    return days


def pct(cur, prev):
    if prev in (None, 0) or cur is None:
        return None
    return (cur - prev) / prev * 100


def chip(p, label="vs prev"):
    if p is None:
        return '<span class="chip na">n/a</span>'
    cls = "up" if p >= 0 else "down"
    arrow = "▲" if p >= 0 else "▼"
    return f'<span class="chip {cls}">{arrow} {abs(p):.0f}%</span><span class="vs">{label}</span>'


NAMES = {"": "Direct / unknown", "Others": "Other", "US": "United States", "MW": "Malawi", "SG": "Singapore",
         "GB": "United Kingdom", "CN": "China", "BR": "Brazil", "DE": "Germany", "ZA": "South Africa",
         "RW": "Rwanda", "IN": "India", "NL": "Netherlands", "RU": "Russia", "CO": "Colombia",
         "FR": "France", "CA": "Canada", "KE": "Kenya", "NG": "Nigeria", "ZM": "Zambia", "TZ": "Tanzania"}


def label(dim, v):
    if dim == "requestPath":
        return "Other pages" if v == "Others" else v
    if dim == "referrerHostname":
        return NAMES.get(v, v)
    if dim == "country":
        return NAMES.get(v, v)
    if dim in ("deviceType", "osName", "browserName"):
        return {"": "Unknown", "Others": "Other"}.get(v, v.capitalize() if dim == "deviceType" else v)
    return v


def bars(rows, dim, total_v, n, color=ACCENT):
    rows = list(rows or [])
    show = [r for r in rows if r[dim] != "Others"][:n]
    if not show:
        return '<div class="empty">No data</div>'
    mx = max(r["visitors"] for r in show) or 1
    out = []
    for r in show:
        w = max(r["visitors"] / mx * 100, 2)
        share = r["visitors"] / total_v * 100 if total_v else 0
        out.append(
            f'<div class="row"><div class="rl"><span class="name">{html.escape(label(dim, r[dim]))}</span>'
            f'<span class="val">{r["visitors"]:,}<i>{share:.0f}%</i></span></div>'
            f'<div class="track"><div class="fill" style="width:{w:.1f}%;background:{color}"></div></div></div>')
    return "".join(out)


def trend_svg(days, prev_days, weekly):
    W, H, L, R, T, B = 940, 290, 44, 10, 20, 42
    vals = [v for _, v, _ in days if v is not None] + [p for _, _, p in days if p is not None]
    mx = max(vals) if vals else 1
    mx = int((mx // 10 + 1) * 10) if mx > 20 else mx + 2
    n = len(days)
    cw = (W - L - R) / n
    def y(v): return T + (H - T - B) * (1 - v / mx)
    g = []
    for i in range(5):
        v = mx * i / 4
        g.append(f'<line x1="{L}" x2="{W-R}" y1="{y(v):.1f}" y2="{y(v):.1f}" stroke="#ffffff14"/>'
                 f'<text x="{L-8}" y="{y(v)+4:.1f}" text-anchor="end" class="ax">{v:.0f}</text>')
    bw = min(cw * 0.62, 46)
    bar, lab, pts, dots, ann = [], [], [], [], []
    best = max(((v or 0, i) for i, (_, v, _) in enumerate(days)), default=(0, 0))
    for i, (dt, v, p) in enumerate(days):
        cx = L + cw * i + cw / 2
        if p is not None:
            bar.append(f'<rect x="{cx-bw/2:.1f}" y="{y(p):.1f}" width="{bw:.1f}" height="{H-B-y(p):.1f}" rx="5" fill="{ACCENT}" opacity=".85"/>')
        if v is not None:
            pts.append(f"{cx:.1f},{y(v):.1f}")
            dots.append(f'<circle cx="{cx:.1f}" cy="{y(v):.1f}" r="5.5" fill="#fff" stroke="#0b0b12" stroke-width="2.5"/>')
        t = dt.strftime("%a")[0] + "\n" if weekly else ""
        top = dt.strftime("%a")[:3] if weekly else ""
        bot = dt.strftime("%-d") if (weekly or n <= 16 or dt.day % 2 == 1) else ""
        if weekly:
            lab.append(f'<text x="{cx:.1f}" y="{H-24}" text-anchor="middle" class="ax">{top}</text>')
            lab.append(f'<text x="{cx:.1f}" y="{H-6}" text-anchor="middle" class="ax dim">{dt.strftime("%-d %b")}</text>')
        elif bot and (dt.day % 3 == 1 or n <= 16):
            lab.append(f'<text x="{cx:.1f}" y="{H-14}" text-anchor="middle" class="ax">{dt.strftime("%-d")}</text>')
    if v_best := best[0]:
        i = best[1]; cx = L + cw * i + cw / 2
        ann.append(f'<text x="{cx:.1f}" y="{y(v_best)-12:.1f}" text-anchor="middle" class="peak">{v_best}</text>')
    prevl = ""
    if prev_days:
        pp = []
        for i, (dt, v, p) in enumerate(prev_days):
            if v is not None:
                pp.append(f"{L + cw*i + cw/2:.1f},{y(v):.1f}")
        if pp:
            prevl = f'<polyline points="{" ".join(pp)}" fill="none" stroke="#ffffff55" stroke-width="3" stroke-dasharray="7 7"/>'
    return (f'<svg viewBox="0 0 {W} {H}" width="{W}" height="{H}">{"".join(g)}{"".join(bar)}{prevl}'
            f'<polyline points="{" ".join(pts)}" fill="none" stroke="#fff" stroke-width="4" stroke-linejoin="round"/>'
            f'{"".join(dots)}{"".join(ann)}{"".join(lab)}</svg>')


CSS = """
*{box-sizing:border-box;margin:0;padding:0}
body{width:1080px;height:1920px;background:radial-gradient(1200px 700px at 90% -5%,#3b1a7a 0%,#0b0b12 60%) #0b0b12;
 font-family:Inter,'Noto Sans',sans-serif;color:#f4f4f8;padding:56px 70px 44px;display:flex;flex-direction:column;gap:24px;position:relative;overflow:hidden}
.brand{display:flex;align-items:center;gap:14px;font-weight:700;font-size:28px;letter-spacing:.4px;color:#c4b5fd}
.dot{width:16px;height:16px;border-radius:50%;background:#6d28d9;box-shadow:0 0 22px #6d28d9}
.pg{margin-left:auto;font-size:22px;color:#8b8ba3;font-weight:500}
h1{font-size:64px;line-height:1.05;font-weight:800;letter-spacing:-1.5px;margin-top:6px}
h1 b{color:#a78bfa;font-weight:800}
.sub{font-size:28px;color:#9a9ab3;margin-top:12px;font-weight:500}
.stats{display:grid;grid-template-columns:1fr 1fr;gap:20px}
.stat{background:#ffffff0d;border:1px solid #ffffff14;border-radius:28px;padding:20px 28px}
.stat .k{font-size:22px;color:#9a9ab3;text-transform:uppercase;letter-spacing:1.6px;font-weight:600}
.stat .v{font-size:72px;font-weight:800;letter-spacing:-2px;margin:6px 0 8px;line-height:1}
.chip{display:inline-block;padding:5px 14px;border-radius:99px;font-size:23px;font-weight:700}
.chip.up{background:#22c55e26;color:#4ade80}.chip.down{background:#ef444426;color:#f87171}.chip.na{background:#ffffff14;color:#9a9ab3}
.vs{font-size:20px;color:#7d7d96;margin-left:10px}
.card{background:#ffffff09;border:1px solid #ffffff12;border-radius:28px;padding:24px 30px}
.card h2{font-size:25px;text-transform:uppercase;letter-spacing:1.6px;color:#c4b5fd;font-weight:700;margin-bottom:14px;display:flex;justify-content:space-between;align-items:baseline}
.card h2 small{font-size:20px;letter-spacing:.3px;text-transform:none;color:#7d7d96;font-weight:500}
.legend{display:flex;gap:26px;font-size:20px;color:#9a9ab3;margin-top:6px}
.legend i{display:inline-block;width:18px;height:10px;border-radius:3px;margin-right:8px;vertical-align:middle}
.ax{fill:#9a9ab3;font-size:19px;font-family:Inter,sans-serif}.ax.dim{fill:#6f6f88;font-size:16px}
.peak{fill:#fff;font-size:21px;font-weight:700;font-family:Inter,sans-serif}
.row{margin-bottom:12px}.rl{display:flex;justify-content:space-between;font-size:26px;margin-bottom:7px;gap:16px}
.name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:700px;font-weight:600}
.val{font-weight:700;font-variant-numeric:tabular-nums}.val i{font-style:normal;color:#7d7d96;font-weight:500;margin-left:10px;font-size:22px}
.track{height:11px;border-radius:9px;background:#ffffff12;overflow:hidden}.fill{height:100%;border-radius:9px}
.muted .name{color:#8b8ba3;font-weight:500}.empty{color:#7d7d96;font-size:24px}
.two{display:grid;grid-template-columns:1fr 1fr;gap:20px}
.two .row .name{max-width:260px}.two .rl{font-size:23px}
.take{list-style:none;counter-reset:t}.take li{counter-increment:t;font-size:31px;line-height:1.35;margin-bottom:28px;padding-left:68px;position:relative;color:#e6e6f2}
.take li::before{content:counter(t);position:absolute;left:0;top:1px;width:48px;height:48px;border-radius:14px;background:#6d28d9;color:#fff;font-weight:800;text-align:center;line-height:48px;font-size:26px}
.foot{margin-top:auto;font-size:20px;color:#6f6f88;line-height:1.4;display:flex;justify-content:space-between;gap:20px}
.ctx{font-size:23px;color:#c4b5fd;background:#6d28d91f;border:1px solid #6d28d94d;border-radius:20px;padding:16px 22px}
.ctx b{color:#fff}
"""


def page(inner, n, total):
    return (f'<!doctype html><html><head><meta charset="utf-8"><style>{CSS}</style></head><body>'
            f'<div class="brand"><span class="dot"></span>chienda.com · growth report<span class="pg">{n}/{total}</span></div>{inner}</body></html>')


def render(html_path, png_path):
    subprocess.run(["google-chrome", "--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
                    "--force-device-scale-factor=1", "--window-size=1080,1920", "--virtual-time-budget=2000",
                    f"--screenshot={png_path}", "file://" + os.path.abspath(html_path)],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--period", choices=["weekly", "monthly"], required=True)
    a.add_argument("--start", required=True); a.add_argument("--end", required=True)
    a.add_argument("--prev-start"); a.add_argument("--prev-end")
    a.add_argument("--context-start"); a.add_argument("--context-end")
    a.add_argument("--half-compare", action="store_true", help="monthly: compare 2nd half vs 1st half when no prior month exists")
    a.add_argument("--title", required=True); a.add_argument("--subtitle", default="")
    a.add_argument("--out", required=True); a.add_argument("--data", default=DEFAULT_DATA)
    a.add_argument("--recs"); a.add_argument("--takeaways"); a.add_argument("--notes")
    a.add_argument("--footer", default="Source: Vercel Web Analytics · production only · visitors are unique per period")
    a.add_argument("--topn", type=int, default=9)
    A = a.parse_args()

    os.makedirs(A.out, exist_ok=True)
    cur = totals(A.data, A.start, A.end)
    if not cur:
        sys.exit(f"missing environment file for {A.start}..{A.end} in {A.data}")
    prev = totals(A.data, A.prev_start, A.prev_end) if A.prev_start else None
    ndays = (d(A.end) - d(A.start)).days + 1
    days = daily(A.data, A.start, A.end)
    pdays = daily(A.data, A.prev_start, A.prev_end) if A.prev_start else None

    vs_label = "vs prev week" if A.period == "weekly" else "vs prev month"
    dv = dp = None; dvl = vs_label
    half = None
    if prev:
        dv, dp = pct(cur["visitors"], prev["visitors"]), pct(cur["pageviews"], prev["pageviews"])
    elif A.half_compare:
        h = ndays // 2
        s1, e1 = A.start, (d(A.start) + timedelta(days=h - 1)).isoformat()
        s2, e2 = (d(A.end) - timedelta(days=h - 1)).isoformat(), A.end
        t1, t2 = totals(A.data, s1, e1), totals(A.data, s2, e2)
        if t1 and t2:
            half = (s1, e1, s2, e2, t1, t2)
            dv, dp = pct(t2["visitors"], t1["visitors"]), pct(t2["pageviews"], t1["pageviews"])
            dvl = f"2nd vs 1st half"
    ppv = cur["pageviews"] / cur["visitors"]
    pppv = prev["pageviews"] / prev["visitors"] if prev else None
    avg = cur["visitors"] / ndays
    pavg = prev["visitors"] / ((d(A.prev_end) - d(A.prev_start)).days + 1) if prev else None

    dims = {k: load(A.data, A.start, A.end, k) for k in ["requestPath", "referrerHostname", "country", "deviceType", "osName", "browserName"]}
    tv = cur["visitors"]

    ctx_html = ""
    if A.context_start:
        c = totals(A.data, A.context_start, A.context_end)
        if c:
            ctx_html = (f'<div class="ctx">Current week so far ({d(A.context_start).strftime("%-d %b")} – {d(A.context_end).strftime("%-d %b")}): '
                        f'<b>{c["visitors"]}</b> visitors · <b>{c["pageviews"]}</b> page views</div>')

    sub = f'<div class="sub">{html.escape(A.subtitle)}</div>' if A.subtitle else ""
    t_parts = A.title.split(" · ")
    h1 = f'{t_parts[0]}<br><b>{" · ".join(t_parts[1:])}</b>' if len(t_parts) > 1 else A.title
    legend = (f'<div class="legend"><span><i style="background:{ACCENT}"></i>Page views</span>'
              f'<span><i style="background:#fff"></i>Visitors</span>' +
              ('<span><i style="background:#ffffff66"></i>Prev week visitors</span>' if pdays else "") + "</div>")
    peak = max(((v or 0, dt) for dt, v, _ in days), default=(0, None))
    page1 = f"""
<div><h1>{h1}</h1>{sub}</div>
<div class="stats">
 <div class="stat"><div class="k">Visitors</div><div class="v">{cur['visitors']:,}</div>{chip(dv, dvl)}</div>
 <div class="stat"><div class="k">Page views</div><div class="v">{cur['pageviews']:,}</div>{chip(dp, dvl)}</div>
 <div class="stat"><div class="k">Pages / visitor</div><div class="v">{ppv:.2f}</div>{chip(pct(ppv, pppv), vs_label) if prev else '<span class="chip na">n/a</span>'}</div>
 <div class="stat"><div class="k">Visitors / day</div><div class="v">{avg:.1f}</div>{chip(pct(avg, pavg), vs_label) if prev else f'<span class="vs" style="margin:0">peak {peak[0]} on {peak[1].strftime("%-d %b") if peak[1] else ""}</span>'}</div>
</div>
<div class="card"><h2>Daily trend<small>{ndays} days</small></h2>{trend_svg(days, pdays, A.period == 'weekly')}{legend}</div>
<div class="card"><h2>Top pages<small>visitors · share</small></h2>{bars(dims['requestPath'], 'requestPath', tv, A.topn)}</div>
<div class="foot"><span>{html.escape(A.footer)}</span></div>
"""
    take = []
    if A.takeaways and os.path.exists(A.takeaways):
        take = [l.strip() for l in open(A.takeaways) if l.strip()]
    take_html = ('<div class="card"><h2>Recommended next moves</h2><ol class="take">' +
                 "".join(f"<li>{html.escape(t)}</li>" for t in take) + "</ol></div>") if take else ""
    page2 = f"""
<div><h1>Who’s <b>visiting</b></h1>{sub}</div>
<div class="card"><h2>Top sources<small>referrer · visitors · share</small></h2>{bars(dims['referrerHostname'], 'referrerHostname', tv, 6, '#a78bfa')}</div>
<div class="card"><h2>Countries<small>visitors · share</small></h2>{bars(dims['country'], 'country', tv, 8)}</div>
<div class="two">
 <div class="card"><h2>Devices</h2>{bars(dims['deviceType'], 'deviceType', tv, 3)}</div>
 <div class="card"><h2>OS</h2>{bars(dims['osName'], 'osName', tv, 5, '#a78bfa')}</div>
</div>
<div class="foot"><span>{html.escape(A.footer)}</span></div>
"""
    page3 = f"""
<div><h1>What to <b>do next</b></h1>{sub}</div>
{take_html}
<div class="card"><h2>Browsers<small>visitors · share</small></h2>{bars(dims['browserName'], 'browserName', tv, 5)}</div>
{ctx_html}
<div class="foot"><span>{html.escape(A.footer)}</span></div>
"""
    stem = "weekly" if A.period == "weekly" else "monthly"
    for i, content in enumerate([page1, page2, page3], 1):
        hp = os.path.join(A.out, f".{stem}-{i}.html")
        open(hp, "w").write(page(content, i, 3))
        render(hp, os.path.join(A.out, f"{stem}-{i}.png"))
        os.remove(hp)

    # README
    def row(name, c, p, fmt="{:,}"):
        ch = "n/a" if p in (None, 0) else f"{pct(c, p):+.0f}%"
        return f"| {name} | {fmt.format(c)} | {fmt.format(p) if p is not None else 'n/a'} | {ch} |"
    lines = [f"# {A.title}", "", f"_{A.subtitle}_", "", "## Key numbers", ""]
    if prev:
        lines += [f"| Metric | This period | Previous ({A.prev_start} → {A.prev_end}) | Change |", "|---|---:|---:|---:|",
                  row("Visitors", cur["visitors"], prev["visitors"]),
                  row("Page views", cur["pageviews"], prev["pageviews"]),
                  row("Pages / visitor", round(ppv, 2), round(pppv, 2), "{:.2f}"),
                  row("Visitors / day", round(avg, 1), round(pavg, 1), "{:.1f}")]
    else:
        lines += ["| Metric | This period |", "|---|---:|", f"| Visitors | {cur['visitors']:,} |",
                  f"| Page views | {cur['pageviews']:,} |", f"| Pages / visitor | {ppv:.2f} |", f"| Visitors / day | {avg:.1f} |"]
    if half:
        s1, e1, s2, e2, t1, t2 = half
        lines += ["", f"Momentum: {s2} → {e2} had **{t2['visitors']} visitors / {t2['pageviews']} page views** vs "
                  f"{t1['visitors']} / {t1['pageviews']} in {s1} → {e1} ({pct(t2['visitors'], t1['visitors']):+.0f}% visitors, "
                  f"{pct(t2['pageviews'], t1['pageviews']):+.0f}% page views)."]
    if A.context_start:
        c = totals(A.data, A.context_start, A.context_end)
        if c:
            lines += ["", f"Current partial week ({A.context_start} → {A.context_end}): {c['visitors']} visitors, {c['pageviews']} page views."]
    lines += ["", "## Report cards", ""]
    lines += [f"<img src=\"{stem}-1.png\" width=\"260\"> <img src=\"{stem}-2.png\" width=\"260\"> <img src=\"{stem}-3.png\" width=\"260\">", "",
              f"[{stem}-1.png]({stem}-1.png) · [{stem}-2.png]({stem}-2.png) · [{stem}-3.png]({stem}-3.png)", ""]
    def table(title, dim, n=8):
        rows = dims[dim] or []
        out = [f"### {title}", "", "| | Visitors | Page views |", "|---|---:|---:|"]
        for r in rows[:n]:
            out.append(f"| {label(dim, r[dim])} | {r['visitors']:,} | {r['pageviews']:,} |")
        return out + [""]
    lines += ["## Breakdowns", ""] + table("Top pages", "requestPath", 10) + table("Referrers", "referrerHostname", 8) + \
        table("Countries", "country", 8) + table("Devices", "deviceType") + table("Operating systems", "osName") + table("Browsers", "browserName")
    if A.recs and os.path.exists(A.recs):
        lines += [open(A.recs).read().rstrip(), ""]
    if A.notes and os.path.exists(A.notes):
        lines += [open(A.notes).read().rstrip(), ""]
    open(os.path.join(A.out, "README.md"), "w").write("\n".join(lines))
    print("built", A.out)


if __name__ == "__main__":
    main()
