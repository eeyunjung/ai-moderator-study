// 배포된 보안 규칙 점검: node scripts/ops/check-security.mjs
// 모집이 열려 있어야 하며, 점검용 참가자 1명(phase는 현재 설정)이 생긴다. 어드민에서 지우거나 pilot 데이터로 두면 된다.
import { readFileSync } from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously } from 'firebase/auth';
import { getFirestore, doc, getDoc, setDoc, updateDoc, getDocs, collection, serverTimestamp, terminate } from 'firebase/firestore';

const config = JSON.parse(readFileSync(new URL('../../firebase-config.json', import.meta.url)));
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
const base = { status: 'demographics', code: 'CHECK', phase: cfg.phase, round: 0, trials: {}, createdAt: serverTimestamp(), ...(cfg.phase === 'main' ? { releaseId: cfg.approvedReleaseId ?? 'none' } : {}) };

await expect(false, '동의 전 주장 읽기', () => getDoc(doc(db, 'claims', 'F03')));
if (!cfg.studyOpen) await expect(false, '모집 닫힘 상태에서 참가', () => setDoc(me, base));
else {
  await expect(false, '조건을 미리 정해 참가', () => setDoc(me, { ...base, conditionOrder: ['neutral', 'neutral', 'neutral'] }));
  await expect(false, '다른 데이터 구분으로 참가', () => setDoc(me, { ...base, phase: cfg.phase === 'main' ? 'pilot' : 'main' }));
  if (cfg.phase === 'main') await expect(false, '승인되지 않은 릴리스로 본 실험 참가', () => setDoc(me, { ...base, releaseId: 'not-the-approved-release' }));
  await expect(true, '참가', () => setDoc(me, base));
  await expect(true, '동의 후 주장 읽기', () => getDoc(doc(db, 'claims', 'F03')));
  await expect(false, '디브리핑 전 정답 읽기', () => getDoc(doc(db, 'answerKey', 'F03')));
  await expect(false, '배정 전 중재자 문장 읽기', () => getDoc(doc(db, 'moderator', 'neutral')));
  await expect(false, '조건 순서를 직접 정하기', () => updateDoc(me, { conditionOrder: ['neutral', 'neutral', 'neutral'], claimIds: ['F03', 'T01', 'F05'] }));
  await expect(false, '데이터 구분 바꾸기', () => updateDoc(me, { phase: cfg.phase === 'main' ? 'pilot' : 'main' }));
  const gid = 'checkgen0001';
  await expect(true, '생성 기록(llmLog) 추가', () => setDoc(doc(me, 'llmLog', gid), { gen_id: gid, status: 'ok' }));
  await expect(false, '생성 기록 수정 (추가만 가능)', () => setDoc(doc(me, 'llmLog', gid), { gen_id: gid, status: 'edited' }));
  await expect(false, 'id가 다른 생성 기록', () => setDoc(doc(me, 'llmLog', 'otherid'), { gen_id: gid }));
  await expect(true, '노출 확인(displayLog) 추가', () => setDoc(doc(me, 'displayLog', gid), { gen_id: gid }));
  await expect(false, '노출 확인 수정', () => setDoc(doc(me, 'displayLog', gid), { gen_id: gid, x: 1 }));
  await expect(true, '자기 생성 기록 읽기', () => getDoc(doc(me, 'llmLog', gid)));
  await expect(false, '릴리스 id 바꾸기', () => updateDoc(me, { releaseId: 'tampered' }));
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
