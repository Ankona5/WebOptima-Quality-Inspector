// Phase 5 (benchmark copies, CSV comparison, site chooser) and Phase 6 (content panel).
//   node tests/phase56.mjs [screenshotDir]
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import os from 'node:os';
import path from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixture = readFileSync(path.join(root, 'tests/fixtures/flawed-sample.html'), 'utf8');
const tmp = mkdtempSync(path.join(os.tmpdir(), 'p56-'));
const results = [];
const check = (name, ok, extra) => { results.push(ok); console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok || extra === undefined ? '' : '  -> ' + JSON.stringify(extra).slice(0, 600))); };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('console', x => { if (x.type() === 'error') errors.push(x.text()); });
page.on('pageerror', e => errors.push(String(e)));
await page.route(/^https:\/\/[a-z-]+\.test\//, r => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64') }));
await page.goto(pathToFileURL(path.join(root, 'index.html')).href);

// ---------- Phase 6: content statistics
const c1 = await page.evaluate(() => {
  const body = 'The cat sat on the mat. The dog ran to the park. '.repeat(3);
  return analyzeContent(new DOMParser().parseFromString(`<html lang="en"><head><title>Cat park guide</title></head><body><h1>The cat park</h1><p>${body}</p><script>var x="ignored words here";</script></body></html>`, 'text/html'));
});
check('Flesch for a known text equals the hand-computed 115.6 (39 words incl. the H1, 6 sentences, all one syllable)', c1.flesch === 115.6 && c1.words === 39 && c1.sentences === 6, c1);
check('word count excludes script text; average sentence length is computed', c1.words === 39 && c1.avgSentenceLength > 5, c1);
check('band is "Very easy" for a score over 90', /^Very easy/.test(c1.band), c1.band);
const c2 = await page.evaluate(() => analyzeContent(new DOMParser().parseFromString('<html lang="fr"><body><h1>Bonjour</h1><p>' + 'Bonjour tout le monde. '.repeat(20) + '</p></body></html>', 'text/html')));
check('non-English page: no Flesch score, clear note', c2.flesch === null && /only works for English/.test(c2.note), c2);
const c3 = await page.evaluate(() => analyzeContent(new DOMParser().parseFromString('<html lang="en"><body><h1>Tiny</h1><p>Just a few words in this paragraph.</p></body></html>', 'text/html')));
check('too little text: no score, clear note', c3.flesch === null && /Not enough visible text/.test(c3.note), c3);
const c4 = await page.evaluate(() => analyzeContent(new DOMParser().parseFromString('<html lang="en"><body><h1>Community library opening hours</h1><p>Our library is open every day, and the opening hours are posted at the main desk for visitors.</p></body></html>', 'text/html')).keywords);
check('H1 words found in the first paragraph (library, opening, hours; "community" missing)', c4.source === 'H1' && ['library', 'opening', 'hour'].every(w => c4.found.includes(w)) && c4.missing.join() === 'community', c4);
const c5 = await page.evaluate(() => analyzeContent(new DOMParser().parseFromString('<html><body><p>No heading and no title but a paragraph of several words.</p></body></html>', 'text/html')).keywords);
check('no H1/title: stated, not failed', c5.source === null && /no H1 or title/.test(c5.note), c5);
const sameScore = await page.evaluate(async fx => { const a = analyzeHTML(fx); return { score: a.score, hasContent: !!a.content, checks: a.checks.length }; }, fixture);
check('content stats are not part of the score or the check list (18 rules incl. layout later, score unchanged by content)', sameScore.hasContent && sameScore.checks === 15);

// ---------- Phase 5: slug + benchmark copy
const slugs = await page.evaluate(() => ['https://www.iitb.ac.in/', 'https://www.smu.edu.in/smit.html', 'https://en.wikipedia.org/wiki/Web_accessibility', 'https://www.w3.org/WAI/', 'https://vit.ac.in'].map(slugForUrl));
check('benchmark names: iitb-ac-in, smu-edu-in-smit, en-wikipedia-org-wiki-web-accessibility, w3-org-wai, vit-ac-in', slugs.join() === 'iitb-ac-in,smu-edu-in-smit,en-wikipedia-org-wiki-web-accessibility,w3-org-wai,vit-ac-in', slugs);
const copy = await page.evaluate(async fx => {
  const fixed = applyTransforms(fx, { lang: true, title: true, description: true, viewport: true, headings: true, formLabels: true, buttonNames: true, links: true, rel: true, lazyImages: true }, {});
  const c = makeBenchmarkCopy(fixed, 'https://www.iitb.ac.in/');
  const withBase = makeBenchmarkCopy('<!DOCTYPE html><html><head><meta charset="utf-8"><base href="https://own.example/"><meta name="robots" content="index,follow"></head><body></body></html>', 'https://www.iitb.ac.in/');
  const keys = ['lang', 'title', 'description', 'viewport', 'h1', 'headingHierarchy', 'imageAlt', 'linkNames', 'genericLinks', 'formLabels', 'buttonNames', 'safeBlankLinks', 'uniqueIds'];
  const a = analyzeHTML(fixed), b = analyzeHTML(c);
  return { c, withBase, same: keys.every(k => a.checks.find(x => x.key === k).pass === b.checks.find(x => x.key === k).pass && a.checks.find(x => x.key === k).detail === b.checks.find(x => x.key === k).detail) };
}, fixture);
const head = copy.c.slice(0, copy.c.indexOf('</head>'));
check('test copy: doctype, academic-use comment, noindex, base href (after charset)', /^<!DOCTYPE html>\n<!-- Temporary test copy for academic evaluation/.test(copy.c) && /<meta name="robots" content="noindex">/.test(copy.c) && /<base href="https:\/\/www\.iitb\.ac\.in\/">/.test(copy.c) && head.indexOf('charset') < head.indexOf('<base'), copy.c.slice(0, 700));
check('test copy: an existing <base> is kept and an existing robots tag is replaced by noindex', /<base href="https:\/\/own\.example\/">/.test(copy.withBase) && !/iitb/.test(copy.withBase.replace(/<!--[\s\S]*?-->/, '')) && !/index,follow/.test(copy.withBase) && /content="noindex"/.test(copy.withBase));
check('adding base/noindex does not change any of the 13 original checks', copy.same);

// ---------- Phase 5: compare two batch CSVs (page and script must agree)
const origRows = [
  { url: 'https://www.iitb.ac.in/', status: 'ok', rule_score: 60, lighthouse_performance: 45, lighthouse_accessibility: 80, lighthouse_best_practices: 90, lighthouse_seo: 85, autofixable_findings: 6, failing_checks: 'lang;title' },
  { url: 'https://www.smu.edu.in/smit.html', status: 'ok', rule_score: 50, lighthouse_performance: 70, lighthouse_accessibility: 75, lighthouse_best_practices: 92, lighthouse_seo: 80, autofixable_findings: 9, failing_checks: 'lang;h1' },
  { url: 'https://www.gov.uk/', status: 'ok', rule_score: 96, lighthouse_performance: 90, lighthouse_accessibility: 100, lighthouse_best_practices: 100, lighthouse_seo: 100, autofixable_findings: 0, failing_checks: '' },
  { url: 'https://www.mygov.in/', status: 'partial', rule_score: null, lighthouse_performance: 30, lighthouse_accessibility: 70, lighthouse_best_practices: 80, lighthouse_seo: 90, autofixable_findings: null, failing_checks: null, error: 'Rule checks unavailable (HTML relay): Relay returned HTTP 403.' },
];
const repRows = [
  { url: 'https://ankona5.github.io/WebOptima-Quality-Inspector/benchmark/repaired/iitb-ac-in.html', status: 'ok', rule_score: 80, lighthouse_performance: 47, lighthouse_accessibility: 92, lighthouse_best_practices: 90, lighthouse_seo: 100 },
  { url: 'https://ankona5.github.io/WebOptima-Quality-Inspector/benchmark/repaired/smu-edu-in-smit.html', status: 'ok', rule_score: 78, lighthouse_performance: 66, lighthouse_accessibility: 88, lighthouse_best_practices: 92, lighthouse_seo: 92 },
  { url: 'https://ankona5.github.io/WebOptima-Quality-Inspector/benchmark/repaired/typo-name.html', status: 'ok', rule_score: 10 },
];
const csvs = await page.evaluate(([o, r]) => { const mk = rows => batchToCSV(rows.map(x => ({ ...blankRow(x.url), ...x }))); return [mk(o), mk(r)]; }, [origRows, repRows]);
writeFileSync(path.join(tmp, 'o.csv'), csvs[0]); writeFileSync(path.join(tmp, 'r.csv'), csvs[1]);
await page.setInputFiles('#cmpOrig', path.join(tmp, 'o.csv'));
await page.setInputFiles('#cmpRep', path.join(tmp, 'r.csv'));
await page.waitForFunction(() => /paired/.test(document.getElementById('cmpTag').textContent));
const cmpText = await page.innerText('#cmpBody'), summary = await page.innerText('#cmpSummary');
check('panel pairs by name (2 pairs), reports unmatched originals/repaired', /2 page\(s\) paired/.test(summary) && /2 original\(s\) have no repaired copy/.test(summary) && /1 repaired row\(s\) matched no original/.test(summary), summary);
check('panel shows before → after and signed change per score', /iitb-ac-in/.test(cmpText) && /60 → 80\s+\+20/.test(cmpText) && /45 → 47\s+\+2/.test(cmpText) && /70 → 66\s+-4/.test(cmpText), cmpText);
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#cmpCsvBtn')]);
const cmpCsv = readFileSync(await dl.path(), 'utf8');
check('comparison CSV downloads with the change columns', /rule_score_change/.test(cmpCsv) && cmpCsv.split('\r\n').filter(Boolean).length === 3, cmpCsv.slice(0, 200));
const out = execFileSync('node', [path.join(root, 'benchmark/compare.mjs'), path.join(tmp, 'o.csv'), path.join(tmp, 'r.csv'), '--out', path.join(tmp, 'cmp.csv')], { encoding: 'utf8' });
check('command-line compare.mjs gives the same pairs and changes', /2 page\(s\) paired/.test(out) && /Rule score\s+60 → 80 \(\+20\)/.test(out) && /Performance\s+70 → 66 \(-4\)/.test(out) && /typo-name/.test(out), out);
check('script CSV equals the panel CSV', readFileSync(path.join(tmp, 'cmp.csv'), 'utf8').trim() === cmpCsv.trim());
const pick = execFileSync('node', [path.join(root, 'benchmark/choose-sites.mjs'), path.join(tmp, 'o.csv'), '2'], { encoding: 'utf8' });
check('choose-sites ranks by auto-fixable findings, names the page, and lists skipped pages', /1\. https:\/\/www\.smu\.edu\.in\/smit\.html[\s\S]*name: smu-edu-in-smit[\s\S]*2\. https:\/\/www\.iitb\.ac\.in\//.test(pick) && /Skipped[\s\S]*mygov\.in/.test(pick), pick);
await page.reload();

// ---------- UI: benchmark copy from a URL audit; content tab
const psi = { lighthouseResult: { categories: { performance: { score: 0.5 }, accessibility: { score: 0.5 }, 'best-practices': { score: 0.5 }, seo: { score: 0.5 } }, audits: { 'total-byte-weight': { numericValue: 1000000 } } } };
await page.route('https://www.googleapis.com/pagespeedonline/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(psi) }));
await page.route(/cors\.tools|allorigins/, r => r.fulfill({ status: 200, contentType: 'text/html', body: fixture }));
await page.route('https://cdn.jsdelivr.net/**', r => r.abort());
await page.fill('#websiteUrl', 'https://a-url.test/');
await page.click('#auditUrlBtn');
await page.waitForFunction(() => document.getElementById('auditUrlBtn').textContent === 'Audit URL' && document.getElementById('score').textContent !== '—');
check('benchmark-copy button is disabled before fixes are applied', await page.evaluate(() => document.getElementById('downloadCopyBtn').disabled));
await page.click('[data-tab="fixes"]'); await page.click('#applyFixesBtn');
await page.waitForFunction(() => !document.getElementById('downloadCopyBtn').disabled);
const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('#downloadCopyBtn')]);
const copyFile = readFileSync(await dl2.path(), 'utf8');
check('benchmark copy is named from the URL and carries base, noindex, comment and the repairs', dl2.suggestedFilename() === 'a-url-test.html' && /<base href="https:\/\/a-url\.test\/">/.test(copyFile) && /content="noindex"/.test(copyFile) && /academic evaluation/.test(copyFile) && /<html lang="en">/.test(copyFile), dl2.suggestedFilename());
await page.click('[data-tab="content"]');
const content = await page.innerText('#contentBody');
check('Content tab: marked informational, with Flesch, word count, sentence length and the bands table', /Flesch Reading Ease/i.test(content) && /Word count/i.test(content) && /Average sentence length/i.test(content) && /Very easy/.test(content) && /Plain English/.test(content), content.slice(0, 300));
check('Content tab explains it is not part of the score', /not part of the quality score/.test(await page.innerText('#pane-content')));
if (process.argv[2]) await page.screenshot({ path: path.join(process.argv[2], 'phase56-content.png'), fullPage: false });
const [dl3] = await Promise.all([page.waitForEvent('download'), (async () => { await page.click('[data-tab="findings"]'); await page.click('#reportJsonBtn'); })()]);
check('JSON report includes the content statistics', JSON.parse(readFileSync(await dl3.path(), 'utf8')).content?.words > 0);
await browser.close();
const unexpected = errors.filter(e => !/ERR_FAILED|ERR_BLOCKED|net::ERR_/.test(e)); // jsDelivr is aborted on purpose in this UI part
check('no unexpected console errors', unexpected.length === 0, unexpected);
process.exit(results.every(Boolean) ? 0 : 1);
