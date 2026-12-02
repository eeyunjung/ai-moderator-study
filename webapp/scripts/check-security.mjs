// 배포된 보안 규칙 점검: node scripts/check-security.mjs
// 모집이 열려 있어야 하며, 점검용 참가자 1명(phase는 현재 설정)이 생긴다. 어드민에서 지우거나 pilot 데이터로 두면 된다.
import { readFileSync } from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously } from 'firebase/auth';
import { getFirestore, doc, getDoc, setDoc, updateDoc, getDocs, collection, serverTimestamp, terminate } from 'firebase/firestore';

const config = JSON.parse(readFileSync(new URL('../firebase-config.json', import.meta.url)));
const app = initializeApp(config);
const db = getFirestore(app);
const { user } = await signInAnonymously(getAuth(app));
const me = doc(db, 'participants', user.uid);
let failed = 0;
async function expect(allowed, name, fn) {
  let ok = true;
  try { await fn(); } catch (e) { if (e.code !== 'permission-denied') throw e; ok = false; }
  if (ok !== allowed) failed++;
  console.log(`${ok === allowed ? 'PASS' : 'FAIL'}  ${name} → ${ok ? '허용' : '거절'}`);
}
const cfg = (await getDoc(doc(db, 'config', 'public'))).data();
const base = { status: 'instructions', code: 'CHECK', phase: cfg.phase, round: 0, trials: {}, createdAt: serverTimestamp() };

await expect(false, '동의 전 주장 읽기', () => getDoc(doc(db, 'claims', 'F03')));
if (!cfg.studyOpen) await expect(false, '모집 닫힘 상태에서 참가', () => setDoc(me, base));
else {
  await expect(false, '조건을 미리 정해 참가', () => setDoc(me, { ...base, conditionOrder: ['neutral', 'neutral', 'neutral'] }));
  await expect(false, '다른 데이터 구분으로 참가', () => setDoc(me, { ...base, phase: cfg.phase === 'main' ? 'pilot' : 'main' }));
  await expect(true, '참가', () => setDoc(me, base));
  await expect(true, '동의 후 주장 읽기', () => getDoc(doc(db, 'claims', 'F03')));
  await expect(false, '디브리핑 전 정답 읽기', () => getDoc(doc(db, 'answerKey', 'F03')));
  await expect(false, '배정 전 중재자 문장 읽기', () => getDoc(doc(db, 'moderator', 'neutral')));
  await expect(false, '조건 순서를 직접 정하기', () => updateDoc(me, { conditionOrder: ['neutral', 'neutral', 'neutral'], claimIds: ['F03', 'T01', 'F05'] }));
  await expect(false, '데이터 구분 바꾸기', () => updateDoc(me, { phase: cfg.phase === 'main' ? 'pilot' : 'main' }));
  await expect(true, '디브리핑 이동', () => updateDoc(me, { status: 'debrief' }));
  await expect(true, '디브리핑 후 정답 읽기', () => getDoc(doc(db, 'answerKey', 'F03')));
  await expect(false, '정답을 본 뒤 응답 단계로 복귀', () => updateDoc(me, { status: 'rounds' }));
}
await expect(false, '주장 전체 목록', () => getDocs(collection(db, 'claims')));
await expect(false, '다른 참가자 목록', () => getDocs(collection(db, 'participants')));
await expect(false, '다른 참가자 문서', () => getDoc(doc(db, 'participants', 'someone-else')));
await expect(false, '배정 슬롯 훔쳐보기', () => getDoc(doc(db, 'slots', '0')));
await expect(false, '설정 변경', () => setDoc(doc(db, 'config', 'public'), { studyOpen: true, assignment: 'neutral' }, { merge: true }));
await expect(false, '콘텐츠 수정', () => setDoc(doc(db, 'claims', 'F03'), { text: 'x' }));
await expect(false, '배정 순번 조작', () => setDoc(doc(db, 'config', 'counter'), { next: 0 }));

await terminate(db);
console.log(failed ? `실패 ${failed}건` : '모두 통과');
process.exit(failed ? 1 : 0);
