// Pairs a batch CSV of original pages with a batch CSV of their hosted repaired copies and prints the change
// in the rule score and each Lighthouse score. The same pairing logic is used by the "Compare two batch CSVs"
// panel in index.html.
//
//   node benchmark/compare.mjs results/batch-original.csv results/batch-repaired.csv [--out results/comparison.csv]
//
// Pairing: the repaired copy is hosted as benchmark/repaired/<name>.html, where <name> is the original address
// without scheme, "www." and ".html", every other symbol turned into "-" (https://www.iitb.ac.in/ -> iitb-ac-in).
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function slugForUrl(u) {
  let x; try { x = new URL(u); } catch { return String(u || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); }
  const p = x.pathname.replace(/\/+$/, '').replace(/\.html?$/i, '');
  return (x.hostname.replace(/^www\./, '') + p).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
export function repairedSlug(u) { try { return decodeURIComponent(new URL(u).pathname.split('/').pop()).replace(/\.html?$/i, '').toLowerCase(); } catch { return ''; } }
export function parseCsv(text) {
  const rows = []; let row = [], f = '', q = false; text = String(text).replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); f = ''; rows.push(row); row = []; }
    else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  const clean = rows.filter(r => r.length > 1 || r[0] !== ''); if (!clean.length) return [];
  const [head, ...body] = clean; return body.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}
export const METRICS = [['rule_score', 'Rule score'], ['lighthouse_performance', 'Performance'], ['lighthouse_accessibility', 'Accessibility'], ['lighthouse_best_practices', 'Best practices'], ['lighthouse_seo', 'SEO']];
const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
export function compare(orig, rep) {
  const repBy = new Map(rep.map(r => [repairedSlug(r.url), r])); const used = new Set(), pairs = []; let withoutCopy = 0;
  for (const o of orig) {
    const slug = slugForUrl(o.url), r = repBy.get(slug);
    if (!r) { withoutCopy++; continue; } used.add(slug);
    const row = { name: slug, original_url: o.url, repaired_url: r.url, original_status: o.status, repaired_status: r.status };
    for (const [k] of METRICS) { const a = num(o[k]), b = num(r[k]); row[k + '_before'] = a; row[k + '_after'] = b; row[k + '_change'] = a != null && b != null ? Math.round((b - a) * 10) / 10 : null; }
    pairs.push(row);
  }
  return { pairs, originalsWithoutCopy: withoutCopy, repairedWithoutOriginal: rep.filter(r => !used.has(repairedSlug(r.url))).map(r => r.url) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2), outIdx = args.indexOf('--out');
  const out = outIdx >= 0 ? args.splice(outIdx, 2)[1] : null;
  if (args.length !== 2) { console.error('Usage: node benchmark/compare.mjs <original.csv> <repaired.csv> [--out comparison.csv]'); process.exit(2); }
  const c = compare(parseCsv(readFileSync(args[0], 'utf8')), parseCsv(readFileSync(args[1], 'utf8')));
  const f = (a, b, ch) => `${a ?? '—'} → ${b ?? '—'} (${ch == null ? '—' : (ch > 0 ? '+' : '') + ch})`;
  console.log(`${c.pairs.length} page(s) paired; ${c.originalsWithoutCopy} original(s) without a repaired copy; ${c.repairedWithoutOriginal.length} repaired row(s) without an original.\n`);
  for (const p of c.pairs) {
    console.log(p.name);
    for (const [k, label] of METRICS) console.log('   ' + label.padEnd(15) + f(p[k + '_before'], p[k + '_after'], p[k + '_change']));
  }
  for (const u of c.repairedWithoutOriginal) console.log('Unmatched repaired row (check the file name): ' + u);
  if (out && c.pairs.length) {
    const cols = Object.keys(c.pairs[0]), q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    writeFileSync(out, [cols, ...c.pairs.map(p => cols.map(k => p[k]))].map(a => a.map(q).join(',')).join('\r\n') + '\r\n'); console.log('\nWritten to ' + out);
  }
}
