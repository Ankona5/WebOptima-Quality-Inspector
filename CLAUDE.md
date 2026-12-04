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
- **The UI today is URL-only.** There is no paste or upload input, and the rule engine runs only on page source fetched through the CORS relays.
  `analyzeCurrent(html)` is the entry point that any new input method should call.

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
| `analyzeHTML(markup)` | `DOMParser` and the 13 checks. Score = `max(0, 100 − Σ weight)`, with high 7, medium 4 and low 2 **per failing check** (one issue per check, not per element). |
| `applyTransforms(markup, selected, values)` | Applies the safe fixes. The `FIXES` keys are lang, title, description, viewport, headings, formLabels, buttonNames, links and rel. |
| `populateFixes(report)` | Renders the fix checkboxes, plus suggested title and description fields when needed. |
| `renderReport` / `renderIssues` / `renderAllChecks` | Render the results UI. |
| `runPageSpeed(url)` | PSI v5, mobile, 4 categories, optional key from `#pageSpeedApiKey`, 80 s timeout. |
| `fetchPageHTML(url)` | Tries cors.tools, then allorigins, with a 22 s timeout each and sanity checks on the HTML. |
| `renderPageSpeed(data, url)` | Shows 4 category scores, 6 lab metrics and the 8 lowest-scoring audits. |
| `safePublicUrl(value)` | Rejects private, local and credentialed URLs. |

The 13 check keys are lang, title, description, viewport, h1, headingHierarchy, imageAlt, linkNames, genericLinks, formLabels, buttonNames, safeBlankLinks and uniqueIds.
The manual (no auto-fix) checks are imageAlt, linkNames and uniqueIds.

## Tests

- `tests/fixtures/flawed-sample.html` is the deliberately flawed demo page. **Do not fix it.**
- `node tests/run-fixture.mjs` loads `index.html` in headless Chromium and runs the fixture through `analyzeCurrent` → `applyFixes`, using the default selections.
  It then prints the scores and fails if any baseline check changed or the page logged a console error.
  Use `--write-baseline` to re-record, but only when a change to an old check is intended.
- Baseline (`tests/baseline.json`): **31 → 86, 10 issues resolved, 2 remaining** (imageAlt, linkNames).
- The runner needs Playwright (`npm i playwright` locally; it is preinstalled in the cloud container).

## Rules for changes

- Keep the old 13 checks byte-for-byte equivalent in behaviour. New checks may change the score.
- Each new check needs an entry in the "What is checked?" panel and in the All checks tab, plus a plain-English detail and a suggested fix.
- Never commit an API key. The PSI key stays a user input.
- PSI calls in batch mode must run one at a time, with a delay, a timeout and per-URL errors.
