// 코더 2명의 결과 집계: node scripts/research/score-coding.mjs <blind-dir> <coder1.csv> <coder2.csv>
import { readFileSync, writeFileSync } from 'node:fs';
import { parseCsv } from './lib/csv.mjs';
import { scoreCoding } from './lib/blind.mjs';
const [dir, f1, f2] = process.argv.slice(2);
if (!dir || !f1 || !f2) { console.error('사용법: node scripts/research/score-coding.mjs <blind-dir> <coder1.csv> <coder2.csv>'); process.exit(2); }
const mapping = JSON.parse(readFileSync(`${dir}/mapping.PRIVATE.json`, 'utf8'));
const res = scoreCoding(parseCsv(readFileSync(f1, 'utf8')), parseCsv(readFileSync(f2, 'utf8')), mapping);
writeFileSync(`${dir}/coding-report.json`, JSON.stringify(res, null, 2));
console.log(JSON.stringify({ n: res.n_items, kappa: res.agreement.support_direction_cohen_kappa, fidelity: Object.fromEntries(Object.entries(res.by_condition).map(([k, v]) => [k, v.fidelity_both_agree_correct])), disagreements: res.disagreements_to_resolve.length }, null, 1));
