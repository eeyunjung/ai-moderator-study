// 가장 최근 참가자의 처음 답(참/거짓)과 확신도를 보여 준다.  node scripts/ops/latest.mjs [명수]
import { readFileSync } from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, getDocs, collection } from 'firebase/firestore';
const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const cfg = JSON.parse(read('firebase-config.json'));
const app = initializeApp(cfg);
await signInWithEmailAndPassword(getAuth(app), `researcher@${cfg.projectId}.web.app`, read('ADMIN_LOGIN.txt').match(/password: (\S+)/)[1]);
const rows = (await getDocs(collection(getFirestore(app), 'participants'))).docs.map((d) => ({ id: d.id.slice(0, 6), ...d.data() }));
const ts = (p) => p.createdAt?.toMillis?.() ?? 0;
rows.sort((a, b) => ts(b) - ts(a));
for (const p of rows.slice(0, Number(process.argv[2] ?? 3))) {
  console.log(`\n[${p.phase}/${p.status}] ${p.id} 가입 ${new Date(ts(p)).toLocaleString('ko-KR')}`);
  for (const [k, t] of Object.entries(p.trials ?? {})) console.log(`  ${k} ${t.claimId} 조건=${t.condition} step=${t.step} → 처음 답: ${t.initial ? `${t.initial.answer === 'true' ? '참' : '거짓'} ${t.initial.confidence}%` : '(아직)'}`);
}
process.exit(0);
