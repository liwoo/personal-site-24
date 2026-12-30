#!/usr/bin/env bash
# Rebuild the first reports (2026-W48 and 2026-11) from saved raw data.
set -e
cd "$(dirname "$0")"
python3 build_report.py --period weekly --start 2026-11-23 --end 2026-11-29 --prev-start 2026-11-16 --prev-end 2026-11-22 \
  --context-start 2026-11-30 --context-end 2026-12-05 --title "chienda.com · Week 48 2026" \
  --subtitle "Mon 23 – Sun 29 Nov 2026 · vs Week 47" --out ../weekly/2026-W48 \
  --recs inputs/weekly-2026-W48/recs.md --takeaways inputs/weekly-2026-W48/takeaways.txt --notes inputs/weekly-2026-W48/notes.md
python3 build_report.py --period monthly --start 2026-11-05 --end 2026-11-30 --half-compare --title "chienda.com · November 2026" \
  --subtitle "5 – 30 Nov 2026 (Vercel Hobby keeps 31 days)" --out ../monthly/2026-11 \
  --recs inputs/monthly-2026-11/recs.md --takeaways inputs/monthly-2026-11/takeaways.txt --notes inputs/monthly-2026-11/notes.md
