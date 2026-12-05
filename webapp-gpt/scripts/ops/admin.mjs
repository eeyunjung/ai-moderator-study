// 관리 도구
//   node scripts/ops/admin.mjs status     참가자·배정 현황
//   node scripts/ops/admin.mjs open|close 모집 열기/닫기
//   node scripts/ops/admin.mjs wipe --yes 모든 참가자 데이터 삭제 + 배정 순번 초기화 (먼저 어드민에서 CSV·JSON 백업)
import { readFileSync } from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, doc, getDoc, setDoc, getDocs, deleteDoc, collection } from 'firebase/firestore';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const config = JSON.parse(read('firebase-config.json'));
const app = initializeApp(config);
await signInWithEmailAndPassword(getAuth(app), `researcher@${config.projectId}.web.app`, read('ADMIN_LOGIN.txt').match(/password: (\S+)/)[1]);
const db = getFirestore(app);
const cmd = process.argv[2];
const people = await getDocs(collection(db, 'participants'));

if (cmd === 'open' || cmd === 'close') await setDoc(doc(db, 'config', 'public'), { studyOpen: cmd === 'open' }, { merge: true });
if (cmd === 'wipe') {
  if (!process.argv.includes('--yes')) { console.log(`참가자 ${people.size}명의 데이터가 삭제됩니다. 실행하려면 --yes`); process.exit(1); }
  for (const p of people.docs) {
    for (const m of (await getDocs(collection(p.ref, 'messages'))).docs) await deleteDoc(m.ref);
    await deleteDoc(p.ref);
  }
}
const now = await getDocs(collection(db, 'participants'));
const pub = (await getDoc(doc(db, 'config', 'public'))).data();
const tally = {};
for (const d of now.docs) { const p = d.data(); const k = `${p.phase ?? 'legacy'}:${p.status}`; tally[k] = (tally[k] ?? 0) + 1; }
console.log({ studyOpen: pub.studyOpen, phase: pub.phase, assignment: pub.assignment, rounds: pub.rounds, preSec: pub.preSec, postSec: pub.postSec,
  nextSlot: (await getDoc(doc(db, 'config', 'counter'))).data().next, participants: now.size, tally });
process.exit(0);
