// Ranks the pages of a batch CSV by how many of their rule findings the tool can fix automatically, so that
// 5-6 of them can be repaired and re-measured in Phase 5.
//
//   node benchmark/choose-sites.mjs results/batch-original.csv [count=6]
//
// Ranking: most auto-fixable findings first (autofixable_findings), then the lowest rule score, then the lowest
// Lighthouse Performance. Pages whose rule checks were unavailable (HTML relay blocked) are skipped because the
// tool cannot repair a page it could not read; they are listed at the end so nothing silently disappears.
import { readFileSync } from 'node:fs';
import { parseCsv, slugForUrl } from './compare.mjs';
const [file, countArg] = process.argv.slice(2);
if (!file) { console.error('Usage: node benchmark/choose-sites.mjs <batch-original.csv> [count]'); process.exit(2); }
const count = Number(countArg) || 6;
const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const rows = parseCsv(readFileSync(file, 'utf8'));
const usable = rows.filter(r => num(r.autofixable_findings) != null);
const skipped = rows.filter(r => num(r.autofixable_findings) == null);
usable.sort((a, b) => num(b.autofixable_findings) - num(a.autofixable_findings) || num(a.rule_score) - num(b.rule_score) || (num(a.lighthouse_performance) ?? 101) - (num(b.lighthouse_performance) ?? 101));
console.log(`Top ${Math.min(count, usable.length)} of ${usable.length} pages with readable source:\n`);
usable.slice(0, count).forEach((r, i) => {
  console.log(`${i + 1}. ${r.url}`);
  console.log(`   name: ${slugForUrl(r.url)}   auto-fixable findings: ${r.autofixable_findings}   rule score: ${r.rule_score}   Lighthouse performance: ${r.lighthouse_performance || 'n/a'}`);
  console.log(`   failing checks: ${r.failing_checks}`);
});
if (skipped.length) { console.log(`\nSkipped (rule checks unavailable):`); skipped.forEach(r => console.log(`   ${r.url}  ${r.error || r.status}`)); }
