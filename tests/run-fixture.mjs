// Regression runner for the flawed-sample fixture.
//
//   node tests/run-fixture.mjs                  -> run and compare with tests/baseline.json
//   node tests/run-fixture.mjs --write-baseline -> record the current behaviour as the baseline
//
// Loads index.html in headless Chromium, feeds the fixture through the same
// functions the UI uses (analyzeCurrent -> applyFixes with the default
// selections), and prints the before/after scores. Every check stored in the
// baseline must produce the same pass/severity/detail before and after fixes;
// new checks are reported separately and are allowed to change the score.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

// Playwright is resolved with require() so a global install (NODE_PATH) also works.
const { chromium } = createRequire(import.meta.url)('playwright');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixture = readFileSync(path.join(root, 'tests/fixtures/flawed-sample.html'), 'utf8');
const baselineFile = path.join(root, 'tests/baseline.json');
const writeBaseline = process.argv.includes('--write-baseline');

const browser = await chromium.launch();
const page = await browser.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push(String(e)));
await page.goto(pathToFileURL(path.join(root, 'index.html')).href);

const embedded = await page.evaluate(() => document.getElementById('demoSample')?.textContent.trim() ?? null);
if (embedded !== null && embedded !== fixture.trim()) errors.push('The embedded demo sample in index.html differs from tests/fixtures/flawed-sample.html');

const result = await page.evaluate(async (html) => {
  await analyzeCurrent(html);
  await applyFixes();
  const pick = r => ({
    score: r.score,
    counts: r.counts,
    checks: r.checks.map(c => ({ key: c.key, pass: c.pass, status: c.status, severity: c.severity, detail: c.detail })),
  });
  return {
    before: pick(currentReport),
    after: pick(afterReport),
    ui: {
      beforeScore: document.getElementById('beforeScore').textContent,
      afterScore: document.getElementById('afterScore').textContent,
      resolved: document.getElementById('resolvedCount').textContent,
      remaining: document.getElementById('remainingCount').textContent,
    },
  };
}, fixture);
await browser.close();

console.log(`Before score ${result.ui.beforeScore} -> after score ${result.ui.afterScore}`);
console.log(`Issues resolved ${result.ui.resolved}, remaining ${result.ui.remaining}`);
console.log(`Checks evaluated: ${result.before.checks.length}`);
for (const c of result.before.checks) {
  const a = result.after.checks.find(x => x.key === c.key);
  console.log(`  ${c.pass ? 'PASS  ' : 'REVIEW'} -> ${a?.pass ? 'PASS  ' : 'REVIEW'}  [${c.severity}] ${c.key}`);
}

let failed = false;
if (errors.length) { failed = true; console.log('\nConsole errors:\n  ' + errors.join('\n  ')); }
else console.log('\nNo console errors.');

if (writeBaseline) {
  writeFileSync(baselineFile, JSON.stringify(result, null, 2) + '\n');
  console.log('Baseline written to tests/baseline.json');
} else if (existsSync(baselineFile)) {
  const base = JSON.parse(readFileSync(baselineFile, 'utf8'));
  const diffs = [];
  for (const stage of ['before', 'after']) {
    for (const b of base[stage].checks) {
      const n = result[stage].checks.find(x => x.key === b.key);
      if (!n) { diffs.push(`${stage}: check "${b.key}" is missing`); continue; }
      for (const f of ['pass', 'severity', 'detail'])
        if (n[f] !== b[f]) diffs.push(`${stage}: ${b.key}.${f} changed\n      was: ${b[f]}\n      now: ${n[f]}`);
    }
  }
  const known = new Set(base.before.checks.map(c => c.key));
  const added = result.before.checks.filter(c => !known.has(c.key));
  console.log(`\nBaseline: ${base.ui.beforeScore} -> ${base.ui.afterScore}, now ${result.ui.beforeScore} -> ${result.ui.afterScore}`);
  if (added.length) {
    console.log('New checks (not in baseline):');
    for (const c of added) {
      const a = result.after.checks.find(x => x.key === c.key);
      console.log(`  ${c.pass ? 'PASS  ' : 'REVIEW'} -> ${a?.pass ? 'PASS  ' : 'REVIEW'}  [${c.severity}] ${c.key}: ${c.detail}`);
    }
  }
  if (diffs.length) { failed = true; console.log('\nREGRESSION in baseline checks:\n  ' + diffs.join('\n  ')); }
  else console.log(`All ${base.before.checks.length} baseline checks behave exactly as before (before and after fixes).`);
}
process.exit(failed ? 1 : 0);
