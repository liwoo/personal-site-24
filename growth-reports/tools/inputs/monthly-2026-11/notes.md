## Data notes

- Source: Vercel Web Analytics (project `personal-site-24`, team `liwu-pro`), production only.
- **Window is Nov 5 – Nov 30 2026, not the full month.** The Vercel Hobby plan only returns the latest 31 days (HTTP 400: "the hobby plan only grants access to the latest 31 days of data"), so 1–4 Nov and all of October are unavailable and **no October comparison is possible**. The "change" shown is 2nd half (18–30 Nov) vs 1st half (5–17 Nov), 13 days each. From December on, run the monthly report on the 1st of the month and it will have a full month plus the previous one only if the previous month's raw JSON was saved – so keep `data/raw/`.
- Visitors are unique within the queried period (334 for the window; not the sum of weeks).
- Not available: bounce rate (not exposed), UTM sources (needs Web Analytics Plus – HTTP 402), Speed Insights / Core Web Vitals (observability queries need Observability Plus – HTTP 402; the public PageSpeed API also returned 429 without an API key).
- No GA4 property for chienda.com exists in the connected Google Analytics account (properties listed: MBC Finance, lifescanner, ppp-conference-app, getalinafe, take, suffixstore, doorbell, mtlapp, centenary, constellation, times360 ×3, mseai, signal, hello-fit), so there is no fallback.
