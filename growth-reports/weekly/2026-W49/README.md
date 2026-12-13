# chienda.com · Week 49 2026

_Mon 30 Nov – Sun 6 Dec 2026 · vs Week 48_

## Key numbers

| Metric | This period | Previous (2026-11-23 → 2026-11-29) | Change |
|---|---:|---:|---:|
| Visitors | 96 | 104 | -8% |
| Page views | 197 | 241 | -18% |
| Pages / visitor | 2.05 | 2.32 | -12% |
| Visitors / day | 13.7 | 14.9 | -8% |

## Report cards

<img src="weekly-1.png" width="260"> <img src="weekly-2.png" width="260"> <img src="weekly-3.png" width="260">

[weekly-1.png](weekly-1.png) · [weekly-2.png](weekly-2.png) · [weekly-3.png](weekly-3.png)

## Breakdowns

### Top pages

| | Visitors | Page views |
|---|---:|---:|
| / | 52 | 69 |
| Other pages | 26 | 51 |
| /about | 9 | 10 |
| /agent-drift | 8 | 9 |
| /speaking | 7 | 7 |
| /7-javascript-alternatives-2021 | 5 | 6 |
| /projects | 5 | 7 |
| /skills | 5 | 10 |
| /ai-for-12-million-citizens | 4 | 4 |
| /blog | 4 | 4 |

### Referrers

| | Visitors | Page views |
|---|---:|---:|
| Direct / unknown | 86 | 182 |
| google.com | 9 | 9 |
| t.co | 3 | 3 |
| github.com | 1 | 2 |
| linkedin.com | 1 | 1 |

### Countries

| | Visitors | Page views |
|---|---:|---:|
| Singapore | 20 | 28 |
| Malawi | 17 | 48 |
| United States | 16 | 47 |
| Other | 13 | 13 |
| United Kingdom | 12 | 32 |
| Brazil | 5 | 5 |
| China | 5 | 5 |
| France | 3 | 3 |

### Devices

| | Visitors | Page views |
|---|---:|---:|
| Desktop | 77 | 142 |
| Mobile | 19 | 55 |

### Operating systems

| | Visitors | Page views |
|---|---:|---:|
| Windows | 58 | 76 |
| Android | 17 | 53 |
| Mac | 17 | 60 |
| GNU/Linux | 2 | 6 |
| iOS | 2 | 2 |

### Browsers

| | Visitors | Page views |
|---|---:|---:|
| Chrome | 71 | 118 |
| Chrome Mobile | 17 | 53 |
| Firefox | 4 | 22 |
| Mobile Safari | 2 | 2 |
| Microsoft Edge | 1 | 1 |
| Safari | 1 | 1 |

1. **Push `/agent-drift` and build an AI-agents series around it.** The new post was the top article of the week (8 visitors, 9 page views), and related pages also showed up: `/tag/ai-agents` (4), `/rag-is-all-you-need-2` (3), `/why-your-ai-code-fails-to-scale-pt2` (3). Turn it into an X thread on @liwucodes and a LinkedIn post, and link the posts to each other at the end of each article so one visit leads to the next.
2. **Distribution still hasn't moved: 90% of visitors are "direct".** 86 of 96 visitors had no referrer (92% in W48). X (t.co) sent 3 (down from 4), LinkedIn 1 (no change), GitHub 1. Last week's "share every post" advice isn't showing up in referrers yet. Pin a post with a link to the site on X, add chienda.com to the LinkedIn Featured section and the YouTube channel links, and post a link to each new article within 24 h.
3. **Make `/speaking` an influence page.** It got 7 visitors this week, more than `/projects` (5) and `/blog` (4). Embed the Data Decoded talk from YouTube there, add a "book me to speak" CTA linking to `/contact` (only 3 visitors), and link to `/speaking` from the YouTube video description.
4. **Mobile readers halved. Win them back through social.** Mobile visitors fell from 37 to 19 (iOS 22 → 2), but mobile readers went deeper: 2.9 pages per visitor against 1.8 on desktop (55/19 vs 142/77). Phone traffic mostly comes from social apps, so regular X and LinkedIn posts are the way to grow this group. Check that article pages read well on a phone.
5. **SEO is slowly improving. Keep feeding evergreen posts.** Google sent 9 visitors, up from 7 (+29%), after last week's sitemap advice (I can't confirm the two are linked from this data). Evergreen pages held steady: `/7-javascript-alternatives-2021` 5 visitors (5 in W48) and `/ai-for-12-million-citizens` 4 (4). Link to them from `/agent-drift` and from new posts.
6. **Read the Singapore spike with care.** Singapore was the top country with 20 visitors (7 in W48) but only 1.4 page views each. Windows desktop also rose (43 → 58 visitors). Part of this is probably automated traffic, so the real reader count is likely below 96. Malawi (17 visitors, 2.8 views each) and the UK (12, up from 8; 2.7 views each) are the engaged audiences to write for.

## Data notes

- Source: Vercel Web Analytics (project `personal-site-24`, team `liwu-pro`), production only. Visitors are unique within each queried period, so weekly numbers are not the sum of daily numbers.
- Comparison: W49 (30 Nov – 6 Dec) vs W48 (23–29 Nov). W47 (16–22 Nov): 68 visitors / 118 page views.
- Daily W49: Mon–Thu 10–14 visitors/day. Fri–Sun held at 16/day with 43 / 58 / 37 page views.
- Previous recommendations: Google referrals rose (7 → 9). Direct share barely moved (92% → 90%). X referrals didn't grow (4 → 3). The homepage's share of visitors fell from 66% to 54% (52/96).
- Not available: bounce rate (not exposed by the API), UTM sources (needs Web Analytics Plus, HTTP 402), Speed Insights / Core Web Vitals (needs Observability Plus, HTTP 402).
- "Direct / unknown" = no referrer. "Other" = long tail grouped by Vercel (15 rows requested for pages and referrers, 10 for audience).
