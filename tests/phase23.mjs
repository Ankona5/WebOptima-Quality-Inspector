// Phase 2 (CrUX field data) and Phase 3 (page weight + CO2) in a real browser, with mocked network:
//  - PageSpeed responses are synthetic (same JSON shape as the PSI v5 API), because live calls need a quota/key;
//  - the HTML relay returns tests/fixtures/flawed-sample.html;
//  - the jsDelivr URL is answered with the genuine @tgwf/co2 files from npm (downloaded once to the OS temp dir),
//    and the number shown in the UI is compared with what the library itself computes.
//   node tests/phase23.mjs
import { createRequire } from 'node:module';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import os from 'node:os';
import path from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixture = readFileSync(path.join(root, 'tests/fixtures/flawed-sample.html'), 'utf8');
const VERSION = '0.19.0';

const dir = path.join(os.tmpdir(), 'co2-' + VERSION);
if (!existsSync(path.join(dir, 'package/dist/esm/co2.js'))) {
  mkdirSync(dir, { recursive: true });
  execFileSync('curl', ['-sSfL', '-m', '60', '-o', path.join(dir, 'c.tgz'), `https://registry.npmjs.org/@tgwf/co2/-/co2-${VERSION}.tgz`]);
  execFileSync('tar', ['xzf', path.join(dir, 'c.tgz'), '-C', dir]);
}
const lib = path.join(dir, 'package/dist/esm');
const { default: CO2 } = await import(pathToFileURL(path.join(lib, 'co2.js')).href);
const BYTES = 2457600;
const expectedG = new CO2({ model: 'swd', version: 4 }).perVisit(BYTES);

const audit = (id, display, extra = {}) => ({ id, title: id, score: 0.5, scoreDisplayMode: 'numeric', displayValue: display, ...extra });
function psi({ url, origin, bytes = BYTES }) {
  return {
    id: 'https://example.test/',
    ...(url !== undefined && { loadingExperience: url }),
    ...(origin !== undefined && { originLoadingExperience: origin }),
    lighthouseResult: {
      fetchTime: '2026-12-04T05:00:00.000Z',
      categories: { performance: { score: 0.62 }, accessibility: { score: 0.88 }, 'best-practices': { score: 0.93 }, seo: { score: 0.9 } },
      audits: {
        'first-contentful-paint': audit('first-contentful-paint', '1.9 s'), 'largest-contentful-paint': audit('largest-contentful-paint', '4.1 s'),
        'total-blocking-time': audit('total-blocking-time', '210 ms'), 'cumulative-layout-shift': audit('cumulative-layout-shift', '0.12'),
        'speed-index': audit('speed-index', '3.3 s'), interactive: audit('interactive', '5.0 s'),
        'total-byte-weight': { id: 'total-byte-weight', score: 0.3, scoreDisplayMode: 'numeric', numericValue: bytes, displayValue: 'Total size was 2,400 KiB' },
      },
    },
  };
}
const m = (lcp, lcpCat, inp, inpCat, cls, clsCat) => ({
  LARGEST_CONTENTFUL_PAINT_MS: { percentile: lcp, category: lcpCat },
  INTERACTION_TO_NEXT_PAINT: { percentile: inp, category: inpCat },
  CUMULATIVE_LAYOUT_SHIFT_SCORE: { percentile: cls, category: clsCat },
});
const responses = {
  'a-url.test': psi({ url: { id: 'https://a-url.test/', metrics: m(2400, 'FAST', 250, 'AVERAGE', 5, 'FAST') }, origin: { id: 'https://a-url.test', metrics: m(9999, 'SLOW', 9999, 'SLOW', 99, 'SLOW') } }),
  'b-origin.test': psi({ url: { id: 'https://b-origin.test/', origin_fallback: true, metrics: m(3100, 'AVERAGE', 620, 'SLOW', 31, 'AVERAGE') }, origin: { id: 'https://b-origin.test', metrics: m(3100, 'AVERAGE', 620, 'SLOW', 31, 'AVERAGE') } }),
  'c-none.test': psi({ url: { id: 'https://c-none.test/' }, origin: { id: 'https://c-none.test' } }),
  'd-noweight.test': psi({ bytes: undefined }),
};
delete responses['d-noweight.test'].lighthouseResult.audits['total-byte-weight'];

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('console', x => { if (x.type() === 'error') errors.push(x.text()); });
page.on('pageerror', e => errors.push(String(e)));
let cdnBlocked = false;
await page.route('https://www.googleapis.com/pagespeedonline/**', r => {
  const u = new URL(r.request().url()).searchParams.get('url');
  const body = responses[new URL(u).hostname];
  r.fulfill({ status: body ? 200 : 404, contentType: 'application/json', body: JSON.stringify(body || { error: { message: 'unknown test host' } }) });
});
await page.route(/cors\.tools|allorigins/, r => r.fulfill({ status: 200, contentType: 'text/html', body: fixture }));
await page.route(`https://cdn.jsdelivr.net/npm/@tgwf/co2@${VERSION}/dist/esm/**`, r => {
  if (cdnBlocked) return r.abort();
  const f = new URL(r.request().url()).pathname.split('/dist/esm/')[1];
  r.fulfill({ status: 200, contentType: 'application/javascript', headers: { 'access-control-allow-origin': '*' }, body: readFileSync(path.join(lib, f)) });
});
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
await page.route(/^https:\/\/[a-z-]+\.test\//, r => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
await page.goto(pathToFileURL(path.join(root, 'index.html')).href);

const results = [];
const check = (name, ok, extra) => { results.push(ok); console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok || extra === undefined ? '' : '  -> ' + JSON.stringify(extra))); };
async function run(host) {
  await page.fill('#websiteUrl', 'https://' + host + '/');
  await page.click('#auditUrlBtn');
  await page.waitForFunction(() => !document.getElementById('auditUrlBtn').disabled && document.getElementById('auditUrlBtn').textContent === 'Audit URL', null, { timeout: 30000 });
  await page.waitForFunction(() => !/Estimating|Measuring/.test(document.getElementById('co2Tag').textContent), null, { timeout: 15000 });
  return { field: await page.innerText('#liveField'), co2: await page.innerText('#co2Body'), tag: await page.innerText('#co2Tag') };
}

console.log('Expected CO2 from the real library for ' + BYTES + ' bytes: ' + expectedG + ' g');
let r = await run('a-url.test');
check('URL-level data is labelled and preferred over origin data', /URL-level data \(this exact page\)/.test(r.field) && !/Origin-level/.test(r.field) && !/9999|10\.0 s/.test(r.field), r.field);
check('LCP 2400 ms -> "2.4 s" Good', /Largest Contentful Paint[\s\S]*2\.4 s[\s\S]*Good/i.test(r.field), r.field);
check('INP 250 ms AVERAGE -> Needs improvement', /Interaction to Next Paint[\s\S]*250 ms[\s\S]*Needs improvement/i.test(r.field), r.field);
check('CLS percentile 5 -> 0.05 Good', /Cumulative Layout Shift[\s\S]*0\.05[\s\S]*Good/i.test(r.field), r.field);
const g = n => n >= 10 ? n.toFixed(1) : n.toFixed(2);
check('page weight shown (2.34 MB)', /2\.34 MB/.test(r.co2), r.co2);
check('CO2 shown equals the @tgwf/co2 library result (' + g(expectedG) + ' g)', r.co2.includes(g(expectedG) + ' g'), r.co2);
check('comparison line "x g per visit ≈ y kg per 10,000 visits"', r.co2.includes(`${g(expectedG)} g per visit ≈ ${(expectedG * 10).toFixed(2)} kg per 10,000 visits`), r.co2);
check('model, library version and "estimate" are stated', /Sustainable Web Design v4/.test(r.co2) && /@tgwf\/co2 0\.19\.0/.test(r.co2) && /estimate/i.test(r.co2), r.co2);
check('rule-based checks also ran on the fetched HTML', (await page.innerText('#auditMeta')) === '18 rules evaluated');

if (process.argv[2]) await page.screenshot({ path: path.join(process.argv[2], 'phase23-live.png'), fullPage: true });
// exports
await page.click('[data-tab="findings"]');
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#reportJsonBtn')]);
const json = JSON.parse(readFileSync(await dl.path(), 'utf8'));
check('JSON report holds field data, page weight and CO2', json.live?.fieldData?.source === 'url' && json.live.fieldData.metrics.cls.value === 0.05 && json.live.pageWeight?.bytes === BYTES && Math.abs(json.live.co2?.grams - expectedG) < 1e-9 && json.live.co2.library === '@tgwf/co2 0.19.0', json.live);

r = await run('b-origin.test');
check('origin_fallback response is labelled origin-level', /Origin-level data/.test(r.field) && /3\.1 s/.test(r.field) && /620 ms[\s\S]*Poor/i.test(r.field), r.field);

r = await run('c-none.test');
check('no field data -> "Not enough real-user data for this URL", no zeros', /Not enough real-user data for this URL/.test(r.field) && !/\b0\.00\b|\b0 ms\b|0\.0 s/.test(r.field), r.field);

r = await run('d-noweight.test');
check('missing total-byte-weight -> clear message, no fake number', /did not report the total transfer size/.test(r.co2) && !/ g\b/.test(r.co2), r.co2);

// CO2 library unavailable (fresh page: an already-imported module stays cached in the browser)
{
  const p2 = await ctx.newPage();
  p2.on('pageerror', e => errors.push(String(e)));
  await p2.route('https://www.googleapis.com/pagespeedonline/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(responses['a-url.test']) }));
  await p2.route(/cors\.tools|allorigins/, r => r.fulfill({ status: 200, contentType: 'text/html', body: fixture }));
  await p2.route(/^https:\/\/[a-z-]+\.test\//, r => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await p2.route('https://cdn.jsdelivr.net/**', r => r.abort());
  await p2.goto(pathToFileURL(path.join(root, 'index.html')).href);
  await p2.fill('#websiteUrl', 'https://a-url.test/');
  await p2.click('#auditUrlBtn');
  await p2.waitForFunction(() => document.getElementById('co2Tag').textContent === 'CO₂ unavailable', null, { timeout: 30000 });
  const co2 = await p2.innerText('#co2Body');
  check('CDN failure -> page weight kept, CO2 message explains', /2\.34 MB/.test(co2) && /could not be loaded/.test(co2) && !/ g per visit/.test(co2), co2);
  await p2.close();
}

// pasted HTML
await page.fill('#sourceInput', fixture);
await page.click('#analyzeSourceBtn');
await page.waitForFunction(() => document.getElementById('analyzeSourceBtn').textContent === 'Analyse HTML' && document.getElementById('score').textContent !== '—');
check('pasted HTML shows "Run a URL audit to estimate page weight and CO₂"', (await page.innerText('#co2Body')).includes('Run a URL audit to estimate page weight and CO₂'));
const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('#reportJsonBtn')]);
check('JSON for pasted HTML has no stale live data', JSON.parse(readFileSync(await dl2.path(), 'utf8')).live === null);

await browser.close();
check('no console errors (the aborted CDN request in the failure case is expected and not counted)', errors.length === 0, errors);
process.exit(results.every(Boolean) ? 0 : 1);
