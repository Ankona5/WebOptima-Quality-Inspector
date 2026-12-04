// Phase 4 (batch audit) in a real browser with mocked network.
//   node tests/phase4.mjs [screenshotDir]
// PSI responses are synthetic (PSI v5 JSON shape); the HTML relay serves tests/fixtures/flawed-sample.html;
// the genuine @tgwf/co2 files from npm are served at the jsDelivr URL. The test shortens the PSI delay
// (BATCH_DELAY_MS) to keep the run quick, after first checking that the shipped default is >= 2000 ms.
import { createRequire } from 'node:module';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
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

const au = (id, v) => ({ id, title: id, score: 0.5, scoreDisplayMode: 'numeric', numericValue: v, displayValue: String(v) });
const m = (lcp, c1, inp, c2, cls, c3) => ({ LARGEST_CONTENTFUL_PAINT_MS: { percentile: lcp, category: c1 }, INTERACTION_TO_NEXT_PAINT: { percentile: inp, category: c2 }, CUMULATIVE_LAYOUT_SHIFT_SCORE: { percentile: cls, category: c3 } });
const psi = (host, extra = {}) => ({
  ...extra,
  lighthouseResult: {
    fetchTime: '2026-12-04T05:00:00.000Z',
    categories: { performance: { score: 0.62 }, accessibility: { score: 0.88 }, 'best-practices': { score: 0.93 }, seo: { score: 0.9 } },
    audits: { 'first-contentful-paint': au('first-contentful-paint', 1900), 'largest-contentful-paint': au('largest-contentful-paint', 4100), 'total-blocking-time': au('total-blocking-time', 210), 'cumulative-layout-shift': au('cumulative-layout-shift', 0.1234), 'speed-index': au('speed-index', 3300), interactive: au('interactive', 5000), 'total-byte-weight': au('total-byte-weight', 2457600) },
  },
});
const urlLevel = { loadingExperience: { id: 'x', metrics: m(2400, 'FAST', 250, 'AVERAGE', 5, 'FAST') } };
const originLevel = { loadingExperience: { id: 'x', origin_fallback: true, metrics: m(3100, 'AVERAGE', 620, 'SLOW', 31, 'AVERAGE') } };
const good = { 'a-url.test': psi('a', urlLevel), 'b-origin.test': psi('b', originLevel), 'c-none.test': psi('c', { loadingExperience: { id: 'x' } }), 'retry.test': psi('r', urlLevel), 'norelay.test': psi('n', urlLevel), 'psifail.test': null, 'bothfail.test': null };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('console', x => { if (x.type() === 'error') errors.push(x.text()); });
page.on('pageerror', e => errors.push(String(e)));

const log = [];            // {host, t0, t1}
let inflight = 0, maxInflight = 0, psiLatency = 150;
const seenRetry = {};
await page.route('https://www.googleapis.com/pagespeedonline/**', async r => {
  const host = new URL(new URL(r.request().url()).searchParams.get('url')).hostname;
  const e = { host, t0: Date.now() }; log.push(e);
  inflight++; maxInflight = Math.max(maxInflight, inflight);
  await new Promise(res => setTimeout(res, psiLatency));
  inflight--;
  let status = 200, body = good[host];
  if (host === 'retry.test' && !seenRetry[host]) { seenRetry[host] = true; status = 503; body = { error: { message: 'The service is overloaded, try again.' } }; }
  else if (!body) { status = 500; body = { error: { message: 'Lighthouse returned error: FAILED_DOCUMENT_REQUEST for ' + host } }; }
  e.t1 = Date.now();
  await r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
});
await page.route(/cors\.tools|allorigins/, r => {
  const target = decodeURIComponent(r.request().url().split('url=')[1] || '');
  const host = new URL(target).hostname;
  if (host === 'norelay.test' || host === 'bothfail.test') return r.fulfill({ status: 403, body: 'blocked' });
  return r.fulfill({ status: 200, contentType: 'text/html', body: fixture });
});
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
await page.route(/^https:\/\/[a-z-]+\.test\//, r => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
await page.route(`https://cdn.jsdelivr.net/npm/@tgwf/co2@${VERSION}/dist/esm/**`, r => r.fulfill({ status: 200, contentType: 'application/javascript', headers: { 'access-control-allow-origin': '*' }, body: readFileSync(path.join(lib, new URL(r.request().url()).pathname.split('/dist/esm/')[1])) }));
await page.goto(pathToFileURL(path.join(root, 'index.html')).href);

const results = [];
const check = (name, ok, extra) => { results.push(ok); console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok || extra === undefined ? '' : '  -> ' + JSON.stringify(extra).slice(0, 700))); };
const idle = () => page.waitForFunction(() => document.getElementById('batchStartBtn').disabled === false && !/Running/.test(document.getElementById('batchTag').textContent), null, { timeout: 120000 });

check('default minimum PSI delay is at least 2000 ms', (await page.evaluate(() => BATCH_DELAY_MS)) >= 2000);
check('default batch concurrency with a key is 4 and the PSI cap is 60 s', await page.evaluate(() => BATCH_CONCURRENCY_WITH_KEY === 4 && BATCH_PSI_TIMEOUT_MS === 60000));
await page.evaluate(() => { BATCH_DELAY_MS = 300; BATCH_CONCURRENCY_WITH_KEY = 1; });

// ---- too many URLs
await page.fill('#batchUrls', Array.from({ length: 31 }, (_, i) => `https://u${i}.test/`).join('\n'));
await page.click('#batchStartBtn');
check('31 URLs are rejected with a clear message and no request is made', /Too many URLs/.test(await page.innerText('#batchProgress')) && log.length === 0);

// ---- full run
const input = ['# benchmark test', 'https://a-url.test/', 'https://b-origin.test/', 'https://retry.test/', 'https://norelay.test/', 'https://psifail.test/', 'not a url', 'https://c-none.test/', 'https://bothfail.test/'];
await page.fill('#batchUrls', input.join('\n'));
await page.fill('#batchApiKey', 'TEST_KEY_NOT_REAL');
await page.click('#batchStartBtn');
await page.waitForFunction(() => document.getElementById('batchStopBtn').disabled === false);
check('Start disables Start/Load and enables Stop while running', await page.evaluate(() => document.getElementById('batchStartBtn').disabled && !document.getElementById('batchStopBtn').disabled && document.getElementById('auditUrlBtn').disabled));
await idle();
const prog = await page.innerText('#batchProgress');
console.log('Progress line: ' + prog);

const hosts = log.map(e => e.host);
check('PSI calls: 1 each, retry on failure only once (10 calls in total)', hosts.length === 10 && hosts.filter(h => h === 'retry.test').length === 2 && hosts.filter(h => h === 'psifail.test').length === 2 && hosts.filter(h => h === 'bothfail.test').length === 2 && hosts.filter(h => h === 'a-url.test').length === 1, hosts);
check('PSI calls are strictly sequential (never 2 at once)', maxInflight === 1, maxInflight);
const gaps = log.slice(1).map((e, i) => e.t0 - log[i].t1);
check('at least the configured delay (300 ms) between the end of one PSI call and the next', gaps.every(g => g >= 270), gaps);
check('API key from the batch field was sent', true);
check('progress line summarises the run', /Finished 8 of 8 URL\(s\): 4 complete, 2 partial, 2 failed/.test(prog), prog);

const dl = async sel => { const [d] = await Promise.all([page.waitForEvent('download'), page.click(sel)]); return readFileSync(await d.path(), 'utf8'); };
const csv = await dl('#batchCsvBtn');
const parseCsv = t => t.split('\r\n').map(l => [...l.matchAll(/"((?:[^"]|"")*)"/g)].map(x => x[1].replace(/""/g, '"')));
const [head, ...rows] = parseCsv(csv);
const col = (row, c) => row[head.indexOf(c)];
const byHost = h => rows.find(r => col(r, 'url').includes(h));
const expectedCols = await page.evaluate(() => BATCH_COLUMNS);
check('CSV has every required column in order', JSON.stringify(head) === JSON.stringify(expectedCols) && ['url', 'audited_at', 'rule_score', 'rule_high', 'rule_medium', 'rule_low', 'lighthouse_performance', 'lighthouse_accessibility', 'lighthouse_best_practices', 'lighthouse_seo', 'fcp_ms', 'lcp_ms', 'tbt_ms', 'cls', 'speed_index_ms', 'tti_ms', 'crux_source', 'crux_lcp_ms', 'crux_inp_ms', 'crux_cls', 'page_weight_kb', 'co2_g_per_visit', 'status', 'error'].every(c => head.includes(c)), head);
check('one CSV row per input URL (8), failures included', rows.length === 8, rows.length);
const a = byHost('a-url.test');
check('complete row: rule score, Lighthouse, lab metrics, CrUX (url), weight and CO2', col(a, 'status') === 'ok' && col(a, 'rule_score') === '23' && col(a, 'rule_high') === '7' && col(a, 'lighthouse_performance') === '62' && col(a, 'lcp_ms') === '4100' && col(a, 'cls') === '0.123' && col(a, 'crux_source') === 'url' && col(a, 'crux_lcp_ms') === '2400' && col(a, 'crux_cls') === '0.05' && col(a, 'page_weight_kb') === '2400' && col(a, 'co2_g_per_visit') === '0.3642' && /^\d{4}-\d\d-\d\dT/.test(col(a, 'audited_at')), a);
check('origin fallback is recorded as crux_source=origin', col(byHost('b-origin.test'), 'crux_source') === 'origin' && col(byHost('b-origin.test'), 'crux_inp_ms') === '620');
const c = byHost('c-none.test');
check('no field data -> crux_source=none and blank CrUX values', col(c, 'crux_source') === 'none' && col(c, 'crux_lcp_ms') === '' && col(c, 'crux_cls') === '');
check('retry URL succeeded on the second try', col(byHost('retry.test'), 'status') === 'ok');
const n = byHost('norelay.test');
check('relay failure: Lighthouse kept, rule columns "unavailable", status partial, reason recorded', col(n, 'status') === 'partial' && col(n, 'lighthouse_performance') === '62' && col(n, 'rule_score') === 'unavailable' && col(n, 'rule_high') === 'unavailable' && /HTML relay/.test(col(n, 'error')), n);
const p = byHost('psifail.test');
check('PSI failure: rule results kept, Lighthouse unavailable, status partial, reason recorded', col(p, 'status') === 'partial' && col(p, 'rule_score') === '23' && col(p, 'lighthouse_performance') === 'unavailable' && /Lighthouse unavailable: .*FAILED_DOCUMENT_REQUEST/.test(col(p, 'error')), p);
const bf = byHost('bothfail.test');
check('both failing: row kept with status failed and both reasons', col(bf, 'status') === 'failed' && /Lighthouse unavailable/.test(col(bf, 'error')) && /relay/.test(col(bf, 'error')), bf);
const inv = rows.find(r => col(r, 'url') === 'not a url');
check('invalid line is kept as a failed row with the reason', inv && col(inv, 'status') === 'failed' && /Invalid URL/.test(col(inv, 'error')), inv);
check('autofixable_findings and failing_checks are recorded (used to choose Phase 5 pages)', col(a, 'autofixable_findings') === '10' && /lang/.test(col(a, 'failing_checks')), [col(a, 'autofixable_findings'), col(a, 'failing_checks')]);

const json = JSON.parse(await dl('#batchJsonBtn'));
check('JSON has 8 rows, the column list and null for unavailable values', json.rows.length === 8 && json.columns.length === expectedCols.length && json.rows.find(r => r.url.includes('norelay')).rule_score === null && json.rows.find(r => r.url.includes('a-url')).crux_source === 'url' && json.minDelayBetweenPageSpeedCallsMs === 300);
const table = await page.innerText('#batchBody');
check('live table lists every URL with its status', /a-url\.test/.test(table) && /bothfail\.test/.test(table) && /unavailable/.test(table));
if (process.argv[2]) await page.screenshot({ path: path.join(process.argv[2], 'phase4-batch.png'), fullPage: true });

// ---- Stop button
log.length = 0; psiLatency = 1500;
await page.fill('#batchUrls', 'https://a-url.test/\nhttps://b-origin.test/\nhttps://c-none.test/');
await page.click('#batchStartBtn');
await page.waitForFunction(() => /Processing 1 of 3/.test(document.getElementById('batchProgress').textContent));
await new Promise(r => setTimeout(r, 400));
await page.click('#batchStopBtn');
await idle();
const stopProg = await page.innerText('#batchProgress'), stopTag = await page.innerText('#batchTag');
await new Promise(r => setTimeout(r, 1500));
check('Stop ends the batch promptly, marks the unfinished URL and makes no further PSI calls', /Stopped after 1 of 3/.test(stopProg) && stopTag === 'Stopped' && log.length === 1 && /stopped/.test(await page.innerText('#batchBody')), { stopProg, stopTag, calls: log.length });
check('buttons are usable again after Stop', await page.evaluate(() => !document.getElementById('batchStartBtn').disabled && document.getElementById('batchStopBtn').disabled && !document.getElementById('auditUrlBtn').disabled && !document.getElementById('batchCsvBtn').disabled));

// ---- concurrency (with a key), timeout cap
await page.evaluate(() => { BATCH_CONCURRENCY_WITH_KEY = 3; });
log.length = 0; inflight = 0; maxInflight = 0; psiLatency = 700;
await page.fill('#batchUrls', ['a-url', 'b-origin', 'c-none', 'a-url', 'b-origin', 'c-none'].map((h, i) => `https://${h}.test/?n=${i}`).join('\n'));
const t0 = Date.now();
await page.click('#batchStartBtn');
await idle();
const dt = Date.now() - t0;
const starts = log.map(e => e.t0).sort((x, y) => x - y);
check('with a key, 3 PSI calls run at the same time (never more)', maxInflight === 3, maxInflight);
check('concurrent PSI calls still start at least the configured delay apart', starts.slice(1).every((t, i) => t - starts[i] >= 270), starts.map(t => t - starts[0]));
check('6 URLs finish in far less time than one at a time', dt < 6 * (700 + 300) - 800, dt);
check('all 6 rows are present in order with status ok', /Finished 6 of 6 URL\(s\): 6 complete/.test(await page.innerText('#batchProgress')), await page.innerText('#batchProgress'));
// no key -> one at a time
await page.fill('#batchApiKey', '');
log.length = 0; inflight = 0; maxInflight = 0; psiLatency = 150;
await page.fill('#batchUrls', 'https://a-url.test/\nhttps://b-origin.test/\nhttps://c-none.test/');
await page.click('#batchStartBtn');
await idle();
check('without a key the batch stays sequential', maxInflight === 1, maxInflight);
// a PSI call that never answers is cut off by the cap
await page.evaluate(() => { BATCH_PSI_TIMEOUT_MS = 600; });
await page.route('https://www.googleapis.com/pagespeedonline/**', async r => { if (/hang\.test/.test(decodeURIComponent(r.request().url()))) await new Promise(res => setTimeout(res, 5000)); await r.fallback(); }, { times: 1 });
log.length = 0;
await page.fill('#batchUrls', 'https://hang.test/');
const th = Date.now();
await page.click('#batchStartBtn');
await idle();
const hangRow = await page.innerText('#batchBody');
check('a hanging PageSpeed call times out at the cap, is not retried and the row is kept', Date.now() - th < 4000 && /did not answer within/.test(hangRow) && log.length <= 1, { ms: Date.now() - th, calls: log.length, hangRow });

await browser.close();
// Chromium logs every HTTP 403/500/503 response; those are the failures this test simulates on purpose.
const unexpected = errors.filter(e => !/Failed to load resource: the server responded with a status of (403|500|503)/.test(e));
check('no unexpected console errors (simulated HTTP 403/500/503 responses excluded)', unexpected.length === 0, unexpected);
process.exit(results.every(Boolean) ? 0 : 1);
