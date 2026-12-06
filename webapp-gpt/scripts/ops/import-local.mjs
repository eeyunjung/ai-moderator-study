// 로컬(오프라인 규칙 기반 버전)에서 진행한 참가자 1명의 기록을 GPT 어드민에 붙인다.
//   node scripts/ops/import-local.mjs <내려받은-json-경로> --yes
// 원본 파일 형식: { id, data: <participants 문서>, messages: [<messages 문서>...] }  (오프라인 DB에서 읽어 저장한 것)
// 붙인 기록에는 source='local_offline'이 붙고, 어드민 표와 내보내기 파일(data_source)에 표시된다. 이 문서는 새 id(local-코드)로 만들어지며 기존 데이터는 건드리지 않는다.
import { readFileSync } from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, doc, setDoc, getDoc, Timestamp } from 'firebase/firestore';
const [file] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!file || !process.argv.includes('--yes')) { console.log('사용법: node scripts/ops/import-local.mjs <json> --yes'); process.exit(1); }
const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const src = JSON.parse(readFileSync(file, 'utf8'));
const cfg = JSON.parse(read('firebase-config.json'));
const app = initializeApp(cfg);
await signInWithEmailAndPassword(getAuth(app), `researcher@${cfg.projectId}.web.app`, read('ADMIN_LOGIN.txt').match(/password: (\S+)/)[1]);
const db = getFirestore(app);
// 직렬화된 타임스탬프를 되살린다
const revive = (v) => Array.isArray(v) ? v.map(revive)
  : v && typeof v === 'object' ? (v.type === 'firestore/timestamp/1.0' ? new Timestamp(v.seconds, v.nanoseconds) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, revive(x)])))
  : v;
const id = `local-${src.data.code}`;
if ((await getDoc(doc(db, 'participants', id))).exists()) { console.log(id, '이미 있음: 중복으로 붙이지 않았습니다.'); process.exit(0); }
const { slot, ...rest } = src.data;
const record = revive({
  ...rest, localSlot: slot,
  source: 'local_offline',
  sourceNote: '로컬에서 진행한 참가자입니다 (오프라인 규칙 기반 버전: AI 토론자·중재자는 GPT가 아니라 규칙 엔진). GPT 버전 데이터와 AI 조건이 다르므로 분석할 때 data_source 열로 구분하세요.',
  importedAt: Date.now(), importedFrom: 'ai-moderator-study-ed7da2',
});
await setDoc(doc(db, 'participants', id), record);
for (const m of src.messages) { const { id: mid, ...body } = m; await setDoc(doc(db, 'participants', id, 'messages', mid), revive(body)); }
console.log('붙였습니다:', id, `${src.messages.length}개 메시지`, '이름:', rest.demographics?.name);
process.exit(0);
