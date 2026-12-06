// 가장 최근 참가자의 대화와 AI 호출 기록 요약.  node scripts/ops/convo.mjs [명수]
import { readFileSync } from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, getDocs, collection } from 'firebase/firestore';
const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const cfg = JSON.parse(read('firebase-config.json'));
const app = initializeApp(cfg);
await signInWithEmailAndPassword(getAuth(app), `researcher@${cfg.projectId}.web.app`, read('ADMIN_LOGIN.txt').match(/password: (\S+)/)[1]);
const db = getFirestore(app);
const ps = (await getDocs(collection(db, 'participants'))).docs.map((d) => ({ ref: d.ref, id: d.id, ...d.data() }));
ps.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
for (const p of ps.slice(0, Number(process.argv[2] ?? 1))) {
  console.log(`\n=== ${p.id.slice(0, 6)} ${p.phase}/${p.status} ===`);
  const msgs = (await getDocs(collection(p.ref, 'messages'))).docs.map((d) => d.data()).sort((a, b) => a.trial - b.trial || a.seq - b.seq);
  for (const m of msgs) console.log(`[R${m.trial + 1}#${m.seq} ${m.sender}${m.src ? '/' + m.src : ''}${m.act ? '/' + m.act : ''}] ${m.text}`);
  const logs = (await getDocs(collection(p.ref, 'llmLog'))).docs.map((d) => d.data());
  console.log(`\n-- llmLog ${logs.length}건`);
  for (const l of logs) console.log(`R${l.round + 1} ${l.role} status=${l.status} act=${l.speech_act} ev=${JSON.stringify(l.evidence_ids_used)} attempts=${l.attempts?.length} err=${l.failure_reason ?? ''} turns=${l.input_turn_ids?.length}`);
}
process.exit(0);
