// 연구용 내보내기 (연구자 로그인 필요): node scripts/research/export-research.mjs [--report] [--out exports] [--phase pilot|main]
// 환경변수: EXPORT_SALT(가명화 소금, 권장), LOG_SIGNING_KEY(서명 검증용, 선택)
// restricted/ 는 대화 원문과 요청 원문이 들어 있으므로 제한된 연구 저장소에만 보관한다. analysis/ 는 가명화본이다.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, getDocs, collection } from 'firebase/firestore';
import { buildExport } from './lib/research-export.mjs';
import { toCsv } from './lib/csv.mjs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const opt = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
const config = JSON.parse(read('firebase-config.json'));
const app = initializeApp(config);
await signInWithEmailAndPassword(getAuth(app), `researcher@${config.projectId}.web.app`, read('ADMIN_LOGIN.txt').match(/password: (\S+)/)[1]);
const db = getFirestore(app);
const phase = opt('--phase', null);
const participants = [];
for (const d of (await getDocs(collection(db, 'participants'))).docs) {
  const data = d.data();
  if (!data.phase || (phase && data.phase !== phase)) continue; // 이전 버전 기록(phase 없음)은 제외하고 JSON 백업에 둔다
  const sub = async (n) => (await getDocs(collection(d.ref, n))).docs.map((x) => x.data());
  participants.push({ id: d.id, data, messages: await sub('messages'), llmLog: await sub('llmLog'), displayLog: await sub('displayLog') });
}
const out = buildExport({ participants, salt: process.env.EXPORT_SALT ?? '', signingKey: process.env.LOG_SIGNING_KEY });
const dir = `${opt('--out', decodeURIComponent(new URL('../../../데이터/1_전체_DB_스냅샷', import.meta.url).pathname))}/${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}`;
mkdirSync(`${dir}/restricted`, { recursive: true }); mkdirSync(`${dir}/analysis`, { recursive: true });
const jsonl = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
for (const [k, rows] of Object.entries(out.restricted)) writeFileSync(`${dir}/restricted/${k}.jsonl`, jsonl(rows));
for (const [k, rows] of Object.entries(out.analysis)) {
  writeFileSync(`${dir}/analysis/${k}.jsonl`, jsonl(rows));
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  writeFileSync(`${dir}/analysis/${k}.csv`, toCsv(rows.map((r) => Object.fromEntries(cols.map((c) => [c, typeof r[c] === 'object' && r[c] !== null ? JSON.stringify(r[c]) : r[c]]))), cols));
}
writeFileSync(`${dir}/completeness-report.json`, JSON.stringify(out.report, null, 2));
if (!process.env.EXPORT_SALT) console.warn('경고: EXPORT_SALT가 없어 가명 ID가 소금 없이 만들어졌습니다. 공개용으로 쓰기 전에 소금을 지정하세요.');
console.log(JSON.stringify({ dir, counts: out.report.counts, ok: out.report.ok, integrity: out.report.integrity_summary, unsigned_requests: out.report.unsigned_requests }, null, 1));
process.exit(process.argv.includes('--report') && !out.report.ok ? 1 : 0);
