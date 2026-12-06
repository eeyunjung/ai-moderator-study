// 파일럿 모드로 전환 (연구자가 파일럿을 돌릴 때). 이후 들어오는 참가자는 데이터 구분이 pilot으로 저장된다.
//   node scripts/ops/go-pilot.mjs --yes
// 본 실험으로 되돌리기: node scripts/ops/seed.mjs --reset-slots 후 node scripts/ops/go-main.mjs --yes
import { readFileSync } from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, doc, setDoc } from 'firebase/firestore';
if (!process.argv.includes('--yes')) { console.log('실행하려면 --yes'); process.exit(1); }
const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const cfg = JSON.parse(read('firebase-config.json'));
const app = initializeApp(cfg);
await signInWithEmailAndPassword(getAuth(app), `researcher@${cfg.projectId}.web.app`, read('ADMIN_LOGIN.txt').match(/password: (\S+)/)[1]);
await setDoc(doc(getFirestore(app), 'config', 'public'), { phase: 'pilot', studyOpen: true }, { merge: true });
console.log('pilot 모드로 전환했습니다.');
process.exit(0);
