// Checks the five Phase 1 rules against tests/fixtures/phase1-checks.html,
// plus the "manual check" (undetermined) state and the two new auto-fixes.
//   node tests/phase1-checks.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'tests/fixtures/phase1-checks.html'), 'utf8');

const browser = await chromium.launch();
const page = await browser.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push(String(e)));
await page.goto(pathToFileURL(path.join(root, 'index.html')).href);

const out = await page.evaluate(async (html) => {
  const get = (r, k) => r.checks.find(c => c.key === k);
  const r = await analyzePage(html);
  const fixed = applyTransforms(html, { deferScripts: true, lazyImages: true }, { deferIdx: new Set([0]) });
  const r2 = await analyzePage(fixed);
  const gradient = await analyzePage('<!DOCTYPE html><html lang="en"><body><div style="background:linear-gradient(#000,#333)"><p style="color:#fff">On a gradient</p></div></body></html>');
  const pick = c => ({ status: c.status, detail: c.detail });
  return {
    before: Object.fromEntries(['contrast', 'tapTargets', 'imageDimensions', 'renderBlocking', 'lazyImages'].map(k => [k, pick(get(r, k))])),
    afterRenderBlocking: pick(get(r2, 'renderBlocking')),
    afterLazy: pick(get(r2, 'lazyImages')),
    deferCount: (fixed.match(/blocking-(one|two)\.js" defer/g) || []).length,
    gradient: pick(get(gradient, 'contrast')),
    gradientHasContrastIssue: gradient.issues.some(i => i.key === 'contrast'),
    leftoverFrames: document.querySelectorAll('iframe').length,
  };
}, html);
await browser.close();

const expect = [
  ['contrast fails with the pale grey line only', out.before.contrast.status === 'fail' && /^1 of /.test(out.before.contrast.detail) && /2\.85:1/.test(out.before.contrast.detail)],
  ['tap targets: only the 14 px icon link fails (inline link excepted)', out.before.tapTargets.status === 'fail' && /^1 of /.test(out.before.tapTargets.detail) && /Tiny icon link/.test(out.before.tapTargets.detail)],
  ['image dimensions: only the image with no size or aspect-ratio fails', out.before.imageDimensions.status === 'fail' && /^1 of 4/.test(out.before.imageDimensions.detail)],
  ['render-blocking: 2 blocking scripts (defer and module ignored)', out.before.renderBlocking.status === 'fail' && /^2 external/.test(out.before.renderBlocking.detail)],
  ['lazy images: image 3 flagged, image 4 already lazy', out.before.lazyImages.status === 'fail' && /^1 image/.test(out.before.lazyImages.detail)],
  ['defer fix applies only to the selected script', out.deferCount === 1 && out.afterRenderBlocking.status === 'fail' && /^1 external/.test(out.afterRenderBlocking.detail)],
  ['lazy fix clears the lazy-loading check', out.afterLazy.status === 'pass'],
  ['gradient background gives "manual check", not a failure', out.gradient.status === 'review'],
  ['a manual-check result does not lower the score', out.gradientHasContrastIssue === false],
  ['sandbox iframes are removed afterwards', out.leftoverFrames === 0],
  ['no console errors', errors.length === 0],
];
let bad = 0;
for (const [name, ok] of expect) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) bad++; }
if (bad) console.log(JSON.stringify(out, null, 2), errors);
process.exit(bad ? 1 : 0);
