# WebOptima Quality Inspector

B.Tech PBL project "A Comprehensive Framework for Modern Web Optimisation" (Dept. of AI & DS, SMIT).
A client-side website quality tool, served from GitHub Pages (`Ankona5/WebOptima-Quality-Inspector`).

## Architecture

- **One file:** `index.html` holds the markup, inline CSS (lines ~8–19) and one inline `<script>` (no modules).
  The script uses `'use strict'`, and its top-level functions are globals.
- No framework, no build step and no npm dependencies for the app itself. External libraries may come only from jsDelivr, pinned to a version.
- Run it by opening `index.html` directly, or:
  ```bash
  python3 -m http.server 8000   # then open http://localhost:8000/
  ```
- **Inputs:** a public URL (PSI plus HTML fetched through CORS relays) or the "Paste or upload HTML" panel (textarea, file picker, "Load demo sample").
  Both call `analyzeCurrent(html, baseUrl)`, which is async. The demo sample is embedded in `<script type="text/plain" id="demoSample">` and must stay identical to `tests/fixtures/flawed-sample.html` (the fixture runner checks this).

## Data flow

```
URL input ──auditWebsiteUrl()──┬─ runPageSpeed(url) ──> renderPageSpeed()        (Live URL panel)
                               └─ fetchPageHTML(url) ──> analyzeCurrent(html)
                                                          ├─ analyzeHTML()  -> currentReport
                                                          ├─ renderReport() -> metrics, renderIssues(), renderAllChecks()
                                                          └─ populateFixes() -> Fix workspace checkboxes
"Apply selected fixes" ──applyFixes()── applyTransforms(html, selected, values) -> afterHTML
                                        analyzeHTML(afterHTML) -> afterReport -> before/after stats + previews
Exports: exportCSV() (Check, Category, Severity, Status, Details), exportJSON(), download repaired HTML
```

The two live requests run in parallel. Each one fails independently and reports its own message in `#urlStatus` and `#liveSourceNote`.

## Main functions (in `index.html`)

| Function | Role |
|---|---|
| `addCheck(report, {...})` | Pushes to `report.checks`; a failing check also becomes one entry in `report.issues`. |
| `analyzePage(markup, baseUrl)` | `analyzeHTML()` plus the layout checks (contrast, tap targets, image dimensions) measured in a hidden sandboxed iframe (`renderInSandbox`: `sandbox="allow-same-origin"`, 375 px, scripts stripped and disabled, removed afterwards). Always use this, not `analyzeHTML`, for a full audit. |
| `analyzeHTML(markup)` | `DOMParser` and the 13 original checks plus the two static Performance checks (renderBlocking, lazyImages). Score = `max(0, 100 − Σ weight)`, with high 7, medium 4 and low 2 **per failing check** (one issue per check, not per element). |
| `applyTransforms(markup, selected, values)` | Applies the safe fixes. The `FIXES` keys are lang, title, description, viewport, headings, formLabels, buttonNames, links and rel. |
| `populateFixes(report)` | Renders the fix checkboxes, plus suggested title and description fields when needed. |
| `renderReport` / `renderIssues` / `renderAllChecks` | Render the results UI. |
| `runPageSpeed(url)` | PSI v5, mobile, 4 categories, optional key from `#pageSpeedApiKey`, 80 s timeout. |
| `fetchPageHTML(url)` | Tries cors.tools, then allorigins, with a 22 s timeout each and sanity checks on the HTML. |
| `renderPageSpeed(data, url)` | Shows 4 category scores, 6 lab metrics and the 8 lowest-scoring audits. |
| `extractFieldData(data)` / `renderFieldData(f)` | Phase 2. Real-user CrUX data from the PSI response: URL-level if present (and not `origin_fallback`), else origin-level, else `source:'none'` ("Not enough real-user data for this URL"). Categories come from PSI (FAST/AVERAGE/SLOW → Good/Needs improvement/Poor). CLS percentile is PSI's value ÷ 100. |
| `extractPageWeight(data)` / `estimateCo2(bytes)` / `renderCo2Panel()` | Phase 3. Bytes come from the `total-byte-weight` audit. `@tgwf/co2` 0.19.0 is dynamically imported from jsDelivr (`dist/esm/co2.js`), `new CO2({model:'swd',version:4}).perVisit(bytes)`. If the CDN fails, the page weight is still shown. `liveSummary` holds the live results and is included in the JSON export (`live`). |
| `startBatch()` / `auditOneUrl()` / `psiWithRetry()` / `batchToCSV()` | Phase 4. Batch panel (full width, below the grid). With a key, `BATCH_CONCURRENCY_WITH_KEY` (4) URLs are audited at once, without a key one at a time; `psiThrottle` keeps `BATCH_DELAY_MS` (2000 ms, never lower in production) between PSI call starts, each call is capped at `BATCH_PSI_TIMEOUT_MS` (60 s) and a failed (not timed-out) call is retried once. `fetchBody` keeps the timeout running while the body is read, `fetchPageHTML` asks both relays at once (first valid page wins), and `runPageSpeed(url,{cache:true})` keeps results 30 min in memory for single-URL audits. `auditOneUrl` never throws (except on Stop): it records PSI + CrUX + weight/CO₂ + the 18 rule checks as one flat row (`BATCH_COLUMNS`); a failed relay leaves rule columns `unavailable`, a failed PSI leaves Lighthouse columns `unavailable`. The Stop button aborts in-flight requests via an `AbortSignal`. Max 30 URLs; `#` lines ignored. `benchmark/urls.txt` is the benchmark list ("Load benchmark list" fetches it over HTTP). |
| `safePublicUrl(value)` | Rejects private, local and credentialed URLs. |

Phase 1 added 5 checks (18 total): contrast, tapTargets, imageDimensions (all measured in the iframe, no auto-fix), renderBlocking (fix `deferScripts`, off by default, per-script selection) and lazyImages (fix `lazyImages`).
A check can be `review: true` (status "review", shown as MANUAL CHECK): the value could not be measured reliably (e.g. text on a gradient). It is not an issue and does not change the score.
The 13 original check keys are lang, title, description, viewport, h1, headingHierarchy, imageAlt, linkNames, genericLinks, formLabels, buttonNames, safeBlankLinks and uniqueIds.
The manual (no auto-fix) checks are imageAlt, linkNames and uniqueIds.

## Tests

- `tests/fixtures/flawed-sample.html` is the deliberately flawed demo page. **Do not fix it.**
- `node tests/run-fixture.mjs` loads `index.html` in headless Chromium and runs the fixture through `analyzeCurrent` → `applyFixes`, using the default selections.
  It then prints the scores and fails if any baseline check changed or the page logged a console error.
  Use `--write-baseline` to re-record, but only when a change to an old check is intended.
- `node tests/phase1-checks.mjs` tests the five new checks and both new fixes against `tests/fixtures/phase1-checks.html`; `node tests/ui-smoke.mjs [dir]` clicks through the paste panel (optional screenshots).
- `node tests/phase23.mjs [dir]` tests Phases 2 and 3 in the browser with mocked network (synthetic PSI JSON, relay serving the fixture, and the genuine `@tgwf/co2` files from npm served at the jsDelivr URL; it compares the displayed CO₂ with the library's own result). It downloads the package to the OS temp dir on first run.
- `node tests/phase4.mjs [dir]` tests batch mode (sequential calls, spacing, retry, relay/PSI failures kept as rows, invalid lines, 30-URL cap, Stop, CSV/JSON) with mocked network.
- `node tests/phase56.mjs [dir]` tests the benchmark copy, CSV comparison (`benchmark/compare.mjs`, `benchmark/choose-sites.mjs`) and the Phase 6 content tab (`analyzeContent`, informational, not scored).
- Baseline (`tests/baseline.json`) is the **original 13 checks**: 31 → 86, 10 resolved, 2 remaining (imageAlt, linkNames). With all 18 checks the fixture scores **23 → 78** (10 resolved, 4 remaining: the 2 above plus imageDimensions and tapTargets); the 8-point drop is exactly the two new medium findings.
- The runner needs Playwright (`npm i playwright` locally; it is preinstalled in the cloud container).

## Rules for changes

- Keep the old 13 checks byte-for-byte equivalent in behaviour. New checks may change the score.
- Each new check needs an entry in the "What is checked?" panel and in the All checks tab, plus a plain-English detail and a suggested fix.
- Never commit an API key. The PSI key stays a user input.
- PSI calls in batch mode keep a delay (`BATCH_DELAY_MS` between call starts), a hard timeout (`BATCH_PSI_TIMEOUT_MS`, 60 s, never retried) and per-URL errors. Without an API key they run one at a time; with a key up to `BATCH_CONCURRENCY_WITH_KEY` (4) run at once.
