# chienda.com · Week 48 2026

_Mon 23 – Sun 29 Nov 2026 · vs Week 47_

## Key numbers

| Metric | This period | Previous (2026-11-16 → 2026-11-22) | Change |
|---|---:|---:|---:|
| Visitors | 104 | 68 | +53% |
| Page views | 241 | 118 | +104% |
| Pages / visitor | 2.32 | 1.74 | +33% |
| Visitors / day | 14.9 | 9.7 | +54% |

Current partial week (2026-11-30 → 2026-12-05): 76 visitors, 145 page views.

## Report cards

<img src="weekly-1.png" width="260"> <img src="weekly-2.png" width="260"> <img src="weekly-3.png" width="260">

[weekly-1.png](weekly-1.png) · [weekly-2.png](weekly-2.png) · [weekly-3.png](weekly-3.png)

## Breakdowns

### Top pages

| | Visitors | Page views |
|---|---:|---:|
| / | 69 | 115 |
| /about | 11 | 21 |
| Other pages | 9 | 12 |
| /blog | 8 | 10 |
| /projects | 7 | 11 |
| /projects/signal | 6 | 11 |
| /skills | 6 | 6 |
| /the-power-platform-awakening | 6 | 22 |
| /7-javascript-alternatives-2021 | 5 | 5 |
| /contact | 5 | 5 |

### Referrers

| | Visitors | Page views |
|---|---:|---:|
| Direct / unknown | 96 | 229 |
| google.com | 7 | 7 |
| t.co | 4 | 4 |
| linkedin.com | 1 | 1 |

### Countries

| | Visitors | Page views |
|---|---:|---:|
| Other | 29 | 71 |
| Malawi | 22 | 42 |
| United States | 15 | 47 |
| United Kingdom | 8 | 43 |
| Singapore | 7 | 7 |
| Brazil | 6 | 6 |
| China | 4 | 4 |
| Rwanda | 4 | 5 |

### Devices

| | Visitors | Page views |
|---|---:|---:|
| Desktop | 66 | 149 |
| Mobile | 37 | 91 |
| Unknown | 1 | 1 |

### Operating systems

| | Visitors | Page views |
|---|---:|---:|
| Windows | 43 | 56 |
| iOS | 22 | 57 |
| Mac | 16 | 86 |
| Android | 15 | 34 |
| GNU/Linux | 7 | 7 |
| Unknown | 1 | 1 |

### Browsers

| | Visitors | Page views |
|---|---:|---:|
| Chrome | 59 | 111 |
| Chrome Mobile | 13 | 32 |
| Chrome Mobile iOS | 11 | 12 |
| Mobile Safari | 11 | 45 |
| Firefox | 4 | 24 |
| Microsoft Edge | 3 | 14 |
| Unknown | 1 | 1 |
| Ecosia | 1 | 1 |

## Recommendations

1. **Fix distribution – 92% of visitors are "direct".** 96 of 104 visitors had no referrer; Google sent 7, X (t.co) 4 and LinkedIn 1. Put every new post on X (@liwucodes), LinkedIn and the YouTube description/pinned comment within 24 h of publishing, so traffic comes from places you can measure and grow.
2. **Promote `/the-power-platform-awakening`.** It drew only 6 visitors but 22 page views (3.7 per visitor vs 2.32 site average) – the most engaged page of the week. Turn it into an X thread + LinkedIn post + short YouTube video and link back to it; add a "related posts" block at its end.
3. **Turn the homepage into a funnel.** `/` took 69 of 104 visitors (66%), while `/blog` got 8 and `/projects` 7. Add a "Latest posts" strip and one primary CTA above the fold (read the newest post / subscribe).
4. **Lean into the UK public-sector AI angle.** UK visitors were only 8 but produced 43 page views (5.4 per visitor, vs 1.9 for Malawi: 22 visitors / 42 views). They are your deepest readers – write about AI governance, data and AI in government, and share on LinkedIn UK. Malawi is your biggest named country (21% of visitors), so keep local-interest content in the mix.
5. **Publish on a steady cadence.** Traffic was event-driven: Wed–Fri (25–27 Nov) had 16 / 26 / 25 visitors vs 7–10 on quiet days, falling back to 7 on Sunday. Pick a fixed weekly slot (e.g. Tuesday) and promote each post for 3 days to hold the plateau instead of spiking.
6. **SEO: Google fell from 11 visitors (W47) to 7 (W48), −36%.** Re-submit the new sitemap (`sitemap-index.xml`) in Search Console, add your own verification tag, and strengthen internal links to the evergreen post `/7-javascript-alternatives-2021` (5 visitors this week) and `/ai-for-12-million-citizens` (12 → 4 visitors week on week).

## Data notes

- Source: Vercel Web Analytics (project `personal-site-24`, team `liwu-pro`), production only. Visitors are unique within each queried period, so weekly numbers are not the sum of daily numbers.
- Comparison: W48 (23–29 Nov) vs W47 (16–22 Nov). W46 (9–15 Nov): 79 visitors / 149 page views.
- Not available: bounce rate (not exposed by the API), UTM sources (needs Web Analytics Plus – HTTP 402), Speed Insights / Core Web Vitals (the observability query endpoint needs Observability Plus – HTTP 402; Hobby plan keeps 7 days only).
- "Direct / unknown" = no referrer (typed links, apps, privacy browsers, some bots). "Other" = long tail grouped by Vercel (limit of 15 rows requested).
