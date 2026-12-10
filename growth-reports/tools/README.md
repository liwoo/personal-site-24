# Growth report tools

Generates 1080×1920 PNG report cards + a `README.md` (key numbers, breakdown tables, embedded images, recommendations)
for chienda.com from Vercel Web Analytics data. Pure Python 3 stdlib + `google-chrome` (headless) – no matplotlib/playwright.

## 1. Fetch the data (Vercel connector, namespace `user-Vercel`)

Ids: team `liwu-pro` = `team_mlvLjh5pPaBsJzo7IcUWQ4IX`; project `personal-site-24` = `prj_aeboNVF2b5PvKt7R9aWIoWce4m0H`
(found with `list_teams {}` and `list_projects {teamId}`; domains `www.chienda.com`, `chienda.com`).

Tool: **`aggregate_pageviews`** (works on the Hobby plan). Arguments that worked:

```json
{"projectId":"prj_aeboNVF2b5PvKt7R9aWIoWce4m0H","teamId":"team_mlvLjh5pPaBsJzo7IcUWQ4IX",
 "by":["environment"],"since":"2026-11-23T00:00:00.000Z","until":"2026-11-29T23:59:59.000Z","limit":100}
```

Run it for each period with these `by` values (one dimension per call):

| `by` | Purpose | limit |
|---|---|---|
| `["environment"]` | **period totals** (unique visitors + page views, production only) – needed for current, previous, context (partial week) and the two halves of a month | 100 |
| `["day"]` | daily series (one call can cover up to 31 days) | 100 |
| `["requestPath"]` | top pages | 15 |
| `["referrerHostname"]` | sources (empty string = direct/unknown) | 15 |
| `["country"]`, `["deviceType"]`, `["osName"]`, `["browserName"]` | audience | 10 |

Save each response's `result` object as `data/raw/<since-date>_<until-exclusive-date>_<dim>.json`
(e.g. `2026-11-23_2026-11-30_requestPath.json`; the `day` series is e.g. `2026-11-05_2026-12-06_day.json`).
The response's own `query.since/until/groupBy` give the exact name – `until` in the file is the exclusive next day.
(When calling through the box tooling, `write_to_file: true` stores the response; strip the wrapper text before the first `{`.)

Limits on the Hobby plan (all hit and confirmed):
- `aggregate_pageviews` only returns the **latest 31 days** (HTTP 400 "the hobby plan only grants access to the latest 31 days of data"), and max 62 days per query. **Save the raw JSON every run** – older periods cannot be re-fetched.
- `by:["utmSource"]` etc. → HTTP 402 (needs Web Analytics Plus / Enterprise).
- `create_observability_query` (scope `{"type":"project","ownerId":<team>,"projectIds":[<project>]}`; metrics from `get_observability_schema`, e.g. `vercel.speed_insights.lcp_ms`, `vercel.analytics_pageview.count`) → HTTP 402 "Observability Plus is required"; also only 7 days of history on Hobby. So Speed Insights / Core Web Vitals could not be retrieved. If the plan is upgraded, try aggregation `p75` for `vercel.speed_insights.{lcp_ms,inp_ms,cls,fcp_ms,ttfb_ms}`.
- Bounce rate is not exposed by any tool.
- The GA4 connector (`user-Google-analytics` → `list_account_summaries`) has no property for chienda.com.
- Google PageSpeed Insights API without a key → HTTP 429 quota 0.

## 2. Build the cards

```bash
cd /workspace/growth-reports/tools
./run_w48_nov.sh            # rebuilds the first two reports from saved data

# generic usage (dates inclusive):
python3 build_report.py --period weekly --start 2026-12-07 --end 2026-12-13 \
  --prev-start 2026-11-30 --prev-end 2026-12-06 \
  --title "chienda.com · Week 50 2026" --subtitle "Mon 7 – Sun 13 Dec 2026 · vs Week 49" \
  --out ../weekly/2026-W50 --recs inputs/weekly-2026-W50/recs.md \
  --takeaways inputs/weekly-2026-W50/takeaways.txt --notes inputs/weekly-2026-W50/notes.md

python3 build_report.py --period monthly --start 2026-12-01 --end 2026-12-31 \
  --prev-start 2026-11-05 --prev-end 2026-11-30 --title "chienda.com · December 2026" \
  --subtitle "1 – 31 Dec 2026 · vs Nov" --out ../monthly/2026-12 ...
```

Options: `--context-start/--context-end` (adds a "current week so far" box), `--half-compare` (monthly with no prior month: 2nd vs 1st half),
`--topn` (rows in top pages, default 9). `--recs`, `--takeaways` (one short line per recommendation for the card, 4–6 lines) and `--notes` are plain text/markdown files you write after reading the numbers;
the script appends them to the folder `README.md`. Output: `weekly-1..3.png` / `monthly-1..3.png` (1 stats+trend+top pages, 2 sources/countries/devices, 3 next moves+browsers) and `README.md`.

Week mapping: ISO week N Monday–Sunday. Weekly run: every Monday for the previous full week. Monthly: on the 1st for the previous month (fetch before data ages out of the 31-day window!).
Note: Read-tool image previews are cached by path – copy the PNG to a new name to re-check after rebuilding.
