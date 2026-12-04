# Benchmark: do the fixes improve real Lighthouse scores?

All commands below run from the repository root. You need a free PageSpeed Insights API key (Google Cloud Console).

1. **Measure the originals.** Run `python3 -m http.server 8000`, open http://localhost:8000/, go to **Batch audit**, paste your key, click **Load benchmark list**, then **Start batch** (about 15–25 minutes). Download the CSV and save it as `benchmark/results/batch-original.csv`.
2. **Pick 5–6 pages to repair.**
   `node benchmark/choose-sites.mjs benchmark/results/batch-original.csv`
   It lists the pages with the most auto-fixable findings.
3. **Repair each chosen page.** In the tool, audit its URL, open **Fix workspace**, click **Apply selected fixes**, then **Download benchmark test copy**. The file is named from the address (for example `iitb-ac-in.html`) and already contains `<meta name="robots" content="noindex">`, a comment saying it is a temporary test copy for academic evaluation, and a `<base href="original-site-url">` so images and styles still load.
4. **Publish the copies.** Put the files in `benchmark/repaired/`, commit and push, and wait for GitHub Pages.
5. **Measure the copies.** In **Batch audit**, paste the hosted addresses (`https://<your-pages-address>/benchmark/repaired/<name>.html`), start, and save the CSV as `benchmark/results/batch-repaired.csv`.
6. **Compare.** Either open **Compare two batch CSVs** in the tool and choose both files, or run
   `node benchmark/compare.mjs benchmark/results/batch-original.csv benchmark/results/batch-repaired.csv`
   Rows are paired by file name; both show the change in the rule score and in each Lighthouse score.

## Limitations
- Relative links and some scripts or fonts can break when a copy is hosted elsewhere. The `<base>` tag fixes most images and styles but not everything, and in-page `#links` point back to the original site. Treat a small score change as noise.
- Some sites block the public HTML relays. Those rows keep their Lighthouse data, and the rule columns say "unavailable".
- Lighthouse scores vary a few points from run to run; compare big differences, not small ones.
- Please keep the copies temporary and delete them after the evaluation.
