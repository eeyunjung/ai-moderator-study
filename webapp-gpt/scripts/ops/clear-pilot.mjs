// 파일럿(phase=pilot) 참가자 기록을 전부 백업한 뒤 DB에서 지운다. main 기록은 건드리지 않는다.
//   node scripts/ops/clear-pilot.mjs --yes
// 백업: 데이터/2_자동백업_이전/pilot-full-backup-<시각>.json (참가자 문서 + messages + llmLog + displayLog). 지운 뒤에는 이 파일로만 복구할 수 있다.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, getDocs, collection, deleteDoc } from 'firebase/firestore';
if (!process.argv.includes('--yes')) { console.log('실행하려면 --yes'); process.exit(1); }
const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const cfg = JSON.parse(read('firebase-config.json'));
const app = initializeApp(cfg);
await signInWithEmailAndPassword(getAuth(app), `researcher@${cfg.projectId}.web.app`, read('ADMIN_LOGIN.txt').match(/password: (\S+)/)[1]);
const db = getFirestore(app);
const SUBS = ['messages', 'llmLog', 'displayLog'];
const pilots = (await getDocs(collection(db, 'participants'))).docs.filter((d) => d.data().phase === 'pilot');
const dump = [];
for (const p of pilots) {
  const subs = {};
  for (const s of SUBS) subs[s] = (await getDocs(collection(p.ref, s))).docs.map((d) => ({ id: d.id, ...d.data() }));
  dump.push({ id: p.id, ...p.data(), _sub: subs });
}
mkdirSync(new URL('../../../데이터/2_자동백업_이전/', import.meta.url), { recursive: true });
const file = new URL(`../../../데이터/2_자동백업_이전/pilot-full-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`, import.meta.url);
writeFileSync(file, JSON.stringify(dump, null, 1));
const check = JSON.parse(readFileSync(file, 'utf8'));
if (check.length !== pilots.length) { console.log('백업 검증 실패: 삭제하지 않습니다.'); process.exit(1); }
console.log(`백업 완료: 파일럿 ${pilots.length}명 → ${file.pathname}`);
for (const p of pilots) {
  for (const s of SUBS) for (const d of (await getDocs(collection(p.ref, s))).docs) await deleteDoc(d.ref);
  await deleteDoc(p.ref);
}
console.log(`삭제 완료: 파일럿 ${pilots.length}명`);
process.exit(0);
