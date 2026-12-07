// 이름으로 참가자를 보류 데이터로 옮김(또는 --undo).  node scripts/ops/hold.mjs 이름1 이름2 [--undo]
import { readFileSync } from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, getDocs, collection, updateDoc, doc } from 'firebase/firestore';
const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const cfg = JSON.parse(read('firebase-config.json'));
const app = initializeApp(cfg);
await signInWithEmailAndPassword(getAuth(app), `researcher@${cfg.projectId}.web.app`, read('ADMIN_LOGIN.txt').match(/password: (\S+)/)[1]);
const db = getFirestore(app);
const undo = process.argv.includes('--undo');
const names = process.argv.slice(2).filter((a) => !a.startsWith('--'));
for (const d of (await getDocs(collection(db, 'participants'))).docs) {
  const n = d.data().demographics?.name;
  if (n && names.includes(n)) { await updateDoc(doc(db, 'participants', d.id), { held: !undo }); console.log(`${undo ? '해제' : '보류'}: ${n} ${d.id.slice(0, 6)}`); }
}
process.exit(0);
