# WebOptima Quality Inspector

A browser tool that checks the quality of a web page: 18 rule-based checks (SEO, structure, accessibility, performance, security), safe one-click fixes with a before/after score, and, for a live URL, Google Lighthouse scores, real-user Core Web Vitals, page weight and an estimated CO₂ per visit. Part of the B.Tech PBL project "A Comprehensive Framework for Modern Web Optimisation" (Ankona Mukherjee and Ayush Soun, Dept. of AI & DS, SMIT).

**Run it:** open `index.html`, or run `python3 -m http.server 8000` and visit http://localhost:8000/. No build step.

**Use it**
- *Paste or upload HTML*, or click **Load demo sample**, then **Analyse HTML**.
- Or enter a public URL and click **Audit URL** (an optional PageSpeed API key avoids Google's shared quota).
- **Fix workspace** applies selected fixes and shows the new score; **Content** shows readability statistics (informational only).
- **Batch audit** runs up to 30 URLs one at a time and exports CSV/JSON. **Compare two batch CSVs** compares originals with repaired copies. See `benchmark/README.md`.

Never commit an API key; it is only typed into the page. Tests: `node tests/run-fixture.mjs` (and the other `tests/*.mjs`); see `CLAUDE.md` and `PROGRESS.md`.
