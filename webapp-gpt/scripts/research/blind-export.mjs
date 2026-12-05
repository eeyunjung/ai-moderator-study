// 블라인드 평가 자료: node scripts/research/blind-export.mjs <eval/results/RUN> [--ratio 1] [--seed 1] [--role moderator]
// 만들어지는 파일: items.csv(코더에게 전달), coder_template.csv(코더별로 복사), mapping.PRIVATE.json(코더에게 주지 않음)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { toCsv } from './lib/csv.mjs';
import { CODER_COLS, makeBlind } from './lib/blind.mjs';
const [dir] = process.argv.slice(2);
const opt = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
if (!dir) { console.error('사용법: node scripts/research/blind-export.mjs eval/results/<run>'); process.exit(2); }
const rows = readFileSync(`${dir}/raw.jsonl`, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const fixtures = JSON.parse(readFileSync(new URL('../../eval/fixtures.json', import.meta.url), 'utf8')).cases;
const { items, mapping } = makeBlind(rows, fixtures, { ratio: Number(opt('--ratio', 1)), seed: Number(opt('--seed', 1)), role: opt('--role', 'moderator') });
const out = `${dir}/blind`; mkdirSync(out, { recursive: true });
writeFileSync(`${out}/items.csv`, toCsv(items, ['eval_id', 'role', 'claim_id', 'language', 'context', 'response']));
writeFileSync(`${out}/coder_template.csv`, toCsv(items.map((i) => ({ eval_id: i.eval_id })), CODER_COLS));
writeFileSync(`${out}/mapping.PRIVATE.json`, JSON.stringify({ ...mapping, mock: rows.some((r) => r.mock) }, null, 1));
console.log(`${items.length}개 항목 → ${out}/ (mapping.PRIVATE.json은 코더에게 주지 마세요)${rows.some((r) => r.mock) ? '\n경고: 가짜(mock) 모델 결과입니다. 사람 평가 연습용으로만 쓰세요.' : ''}`);
