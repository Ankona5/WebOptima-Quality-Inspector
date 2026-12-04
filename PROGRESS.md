# Progress report

## Features and how each was tested
All tests run in headless Chromium against the real page (`node tests/<file>.mjs`) and check for console errors.

| Feature | Main functions | Test |
|---|---|---|
| Paste / upload HTML, demo sample | `analyzePasted`, `analyzeCurrent` | `ui-smoke.mjs` |
| 5 new checks: contrast, tap targets, image size, render-blocking scripts, lazy images (13 → 18) | `analyzePage`, `renderInSandbox`, `checkContrast`, `checkTapTargets`, `imagesWithoutDimensions`, `renderBlockingScripts`, `offscreenImagesWithoutLazy` | `phase1-checks.mjs`, `run-fixture.mjs` |
| New fixes: defer scripts, lazy-load images | `applyTransforms` | `phase1-checks.mjs` |
| Real-user Core Web Vitals (CrUX) | `extractFieldData`, `renderFieldData` | `phase23.mjs` |
| Page weight and CO₂ per visit | `extractPageWeight`, `estimateCo2`, `renderCo2Panel` | `phase23.mjs` (real `@tgwf/co2` 0.19.0) |
| Batch audit, CSV/JSON | `startBatch`, `auditOneUrl`, `psiWithRetry`, `batchToCSV` | `phase4.mjs` |
| Benchmark test copy, CSV comparison, site chooser | `makeBenchmarkCopy`, `compareBatches`, `benchmark/compare.mjs`, `benchmark/choose-sites.mjs` | `phase56.mjs` |
| Content panel (not scored) | `analyzeContent`, `renderContent` | `phase56.mjs` |

## Fixture scores (`tests/fixtures/flawed-sample.html`)
| Checks | Before | After fixes | Cleared | Left for review |
|---|---|---|---|---|
| Original 13 | 31 | 86 | 10 | 2 (image alt, link names) |
| All 18 | 23 | 78 | 10 | 4 (those 2 + image size, tap targets) |

The drop is exactly the two new medium findings on the demo page (4 points each). The original 13 checks behave exactly as before (`tests/baseline.json`).

## Known limitations
- **HTML relays:** the page source comes from public relays (cors.tools, allorigins). Some sites block them; those rows keep their Lighthouse data and the rule columns say "unavailable".
- **PageSpeed limits:** without a personal API key Google's shared quota is usually exhausted. Batch mode runs one URL at a time, at least 2 s apart, with one retry.
- **Layout checks** (contrast, tap targets, image size) render the HTML in a sandboxed frame without scripts, so pages that build their layout with JavaScript may be measured incompletely. Text on images or gradients is marked "Manual check".
- **CO₂** is an estimate (Sustainable Web Design v4, average electricity, first visit, no hosting check).
- **Not verified live:** the PageSpeed, CrUX and benchmark numbers were tested with mocked responses, because this build environment could not use the PageSpeed API or reach the benchmark sites. The real benchmark run is still to be done (see `benchmark/README.md`).

## Screenshots to take
1. Demo sample after **Analyse HTML**: score 23 and the findings list.
2. The same page after **Apply selected fixes** (before/after stats).
3. **All checks** tab showing the 18 rules, including a "Manual check".
4. A live URL audit: Lighthouse scores, real-user data panel, Green Web estimate.
5. **Batch audit** with the results table filled.
6. **Compare two batch CSVs** with the changes.
7. **Content** tab.
