# chienda.com · November 2026

_5 – 30 Nov 2026 (Vercel Hobby keeps 31 days)_

## Key numbers

| Metric | This period |
|---|---:|
| Visitors | 334 |
| Page views | 632 |
| Pages / visitor | 1.89 |
| Visitors / day | 12.8 |

Momentum: 2026-11-18 → 2026-11-30 had **166 visitors / 334 page views** vs 168 / 298 in 2026-11-05 → 2026-11-17 (-1% visitors, +12% page views).

## Report cards

<img src="monthly-1.png" width="260"> <img src="monthly-2.png" width="260"> <img src="monthly-3.png" width="260">

[monthly-1.png](monthly-1.png) · [monthly-2.png](monthly-2.png) · [monthly-3.png](monthly-3.png)

## Breakdowns

### Top pages

| | Visitors | Page views |
|---|---:|---:|
| / | 155 | 227 |
| Other pages | 78 | 113 |
| /ai-for-12-million-citizens | 30 | 31 |
| /speaking | 30 | 33 |
| /contact | 28 | 29 |
| /skills | 26 | 29 |
| /projects | 23 | 31 |
| /blog | 22 | 24 |
| /about | 21 | 32 |
| /7-javascript-alternatives-2021 | 15 | 16 |

### Referrers

| | Visitors | Page views |
|---|---:|---:|
| Direct / unknown | 283 | 556 |
| google.com | 29 | 32 |
| aocr.org | 17 | 17 |
| t.co | 14 | 16 |
| youtube.com | 4 | 5 |
| personalwebsitedirectory.com | 2 | 2 |
| github.com | 1 | 1 |
| linkedin.com | 1 | 1 |

### Countries

| | Visitors | Page views |
|---|---:|---:|
| United States | 76 | 120 |
| Other | 67 | 150 |
| Malawi | 48 | 99 |
| Singapore | 35 | 36 |
| United Kingdom | 34 | 112 |
| China | 31 | 31 |
| Brazil | 11 | 11 |
| Germany | 9 | 26 |

### Devices

| | Visitors | Page views |
|---|---:|---:|
| Desktop | 201 | 399 |
| Mobile | 106 | 201 |
| Unknown | 27 | 32 |

### Operating systems

| | Visitors | Page views |
|---|---:|---:|
| Windows | 130 | 169 |
| iOS | 56 | 99 |
| Mac | 55 | 212 |
| Android | 50 | 102 |
| Unknown | 27 | 32 |
| GNU/Linux | 15 | 17 |
| Ubuntu | 1 | 1 |

### Browsers

| | Visitors | Page views |
|---|---:|---:|
| Chrome | 185 | 311 |
| Chrome Mobile | 46 | 98 |
| Chrome Mobile iOS | 29 | 35 |
| Unknown | 27 | 32 |
| Mobile Safari | 27 | 64 |
| Firefox | 8 | 61 |
| Microsoft Edge | 7 | 23 |
| Samsung Browser | 2 | 2 |

## Recommendations

1. **Build channels you own – 85% of traffic is direct.** 283 of 334 visitors had no referrer; X (t.co) sent 14, YouTube 5 (youtube.com 4 + m.youtube.com 1), LinkedIn 1 and GitHub 1. There is no newsletter/subscribe link on the homepage (only LinkedIn, YouTube and X icons). Add an email sign-up, then use X (@liwucodes) and YouTube to drive people to it – it is the main lever for a bigger audience in 2027.
2. **Search is your best identifiable source – feed it.** Google sent 29 visitors (8.7%). Visitors also found older evergreen content: `/ai-for-12-million-citizens` (30 visitors) and `/7-javascript-alternatives-2021` (15). Refresh those two with 2026 updates and internal links, and write 2–3 follow-ups on the same topics.
3. **Capture value from the hire/speak pages.** `/speaking` (30 visitors), `/contact` (28) and `/skills` (26) each draw as many visitors as your best posts. Add a clear "Book Liwu to speak" CTA with email/calendar link on the homepage and post footers, and track clicks as custom events so next month's report can show conversions.
4. **The `/channel/UC…` visits were stray.** 9 visitors (9 page views) hit `/channel/UCaum3Yzdl3TbBt8YUeUGZLQ`. That path carries Nicki Minaj's VEVO channel id (not Liwu's), so the 9 visits were most likely bots or stray links. It now redirects to `https://www.youtube.com/@liwucodes`, so any human lands on his channel. YouTube sent only 5 visitors, so embed or link your videos from related posts and put chienda.com at the top of each video description.
5. **Follow the one-off referral.** `aocr.org` sent 17 visitors (5%) in November (none in W47–W48). Find out what linked to you (a speaking slot or article?), thank them and ask for a repeat or a profile link; similar partner/community links are cheap growth.
6. **Judge growth on real humans, and set a target.** Roughly 20% of visitors look automated: Singapore (35 visitors / 36 views) and China (31 / 31) show about one page view each, and another 27 visitors (8%) have no browser/OS/device. Your human core is US 76, Malawi 48 and UK 34 (UK averages 3.3 pages per visitor). Visitors were flat between halves (168 → 166, −1%) while page views grew +12% (298 → 334), so growth needs new reach: a sensible 2027 goal is to double monthly visitors (≈ 330 → 660) via posts + X + YouTube + a newsletter.

## Data notes

- Source: Vercel Web Analytics (project `personal-site-24`, team `liwu-pro`), production only.
- **Window is Nov 5 – Nov 30 2026, not the full month.** The Vercel Hobby plan only returns the latest 31 days (HTTP 400: "the hobby plan only grants access to the latest 31 days of data"), so 1–4 Nov and all of October are unavailable and **no October comparison is possible**. The "change" shown is 2nd half (18–30 Nov) vs 1st half (5–17 Nov), 13 days each. From December on, run the monthly report on the 1st of the month and it will have a full month plus the previous one only if the previous month's raw JSON was saved – so keep `data/raw/`.
- Visitors are unique within the queried period (334 for the window; not the sum of weeks).
- Not available: bounce rate (not exposed), UTM sources (needs Web Analytics Plus – HTTP 402), Speed Insights / Core Web Vitals (observability queries need Observability Plus – HTTP 402; the public PageSpeed API also returned 429 without an API key).
- No GA4 property for chienda.com exists in the connected Google Analytics account (properties listed: MBC Finance, lifescanner, ppp-conference-app, getalinafe, take, suffixstore, doorbell, mtlapp, centenary, constellation, times360 ×3, mseai, signal, hello-fit), so there is no fallback.
