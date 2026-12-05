// 같은 합성 대화를 세 조건에 반복 적용하는 평가 (docs/3_평가와_논문방어.md)
//   node scripts/research/eval-repeat.mjs --dry-run [--reps 3] [--limit 20]        요청 수만 계산 (비용 없음)
//   node scripts/research/eval-repeat.mjs --mock [--reps 2] [--limit 30]           가짜 모델로 파이프라인 점검 (비용 없음)
//   OPENAI_API_KEY=... node scripts/research/eval-repeat.mjs --live --yes --reps 3 --limit 20 --max-calls 200   실제 호출 (유료!)
import { spawnSync } from 'node:child_process';
const a = process.argv.slice(2);
const opt = (k, d) => (a.includes(k) ? a[a.indexOf(k) + 1] : d);
const live = a.includes('--live');
const env = { ...process.env, EVAL_RUN: '1', EVAL_MODE: live ? 'live' : 'mock', EVAL_REPS: opt('--reps', '1'), EVAL_LIMIT: opt('--limit', '0'), EVAL_MAX_CALLS: opt('--max-calls', '0'), EVAL_CONFIRM: a.includes('--yes') ? 'yes' : '', ...(a.includes('--dry-run') ? { EVAL_DRY: '1' } : {}) };
if (live && !a.includes('--dry-run') && !(a.includes('--yes') && process.env.OPENAI_API_KEY)) { console.error('live 모드는 유료 호출입니다. OPENAI_API_KEY 환경변수와 --yes, 그리고 --max-calls 상한이 필요합니다.'); process.exit(2); }
if (live && !a.includes('--dry-run') && !opt('--max-calls', '')) { console.error('--max-calls 상한을 반드시 지정하세요 (비용 상한).'); process.exit(2); }
const r = spawnSync('npx', ['vitest', 'run', 'tests/eval-runner.test.ts'], { env, stdio: 'inherit' });
process.exit(r.status ?? 1);
