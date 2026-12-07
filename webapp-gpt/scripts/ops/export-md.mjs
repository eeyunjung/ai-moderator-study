// 이름으로 참가자 한 명의 원자료(대화·응답)를 md로 저장.  node scripts/ops/export-md.mjs 이름 출력경로
import { readFileSync, writeFileSync } from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, getDocs, collection } from 'firebase/firestore';
const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const cfg = JSON.parse(read('firebase-config.json'));
const app = initializeApp(cfg);
await signInWithEmailAndPassword(getAuth(app), `researcher@${cfg.projectId}.web.app`, read('ADMIN_LOGIN.txt').match(/password: (\S+)/)[1]);
const db = getFirestore(app);
const [name, out] = process.argv.slice(2);
const d = (await getDocs(collection(db, 'participants'))).docs.find((x) => x.data().demographics?.name === name);
if (!d) { console.log('없음'); process.exit(1); }
const p = d.data();
const msgs = (await getDocs(collection(db, 'participants', d.id, 'messages'))).docs.map((m) => m.data()).sort((a, b) => a.trial - b.trial || a.seq - b.seq);
const t = (x) => x?.toDate?.().toLocaleString('ko-KR') ?? '';
const who = { participant: '참가자', debater: 'AI 참가자', moderator: 'AI 중재자' };
let md = `# ${name} 대화 원자료\n\n- 코드 ${p.code} · phase ${p.phase} · status ${p.status} · 가입 ${t(p.createdAt)}\n- conditionOrder: ${JSON.stringify(p.conditionOrder)}\n\n## 인구통계\n\`\`\`json\n${JSON.stringify(p.demographics, null, 1)}\n\`\`\`\n`;
for (const [k, tr] of Object.entries(p.trials ?? {}).sort()) {
  md += `\n## ${Number(k.slice(1)) + 1}라운드 — 주장 ${tr.claimId} · 중재자 조건 ${tr.condition}\n- 처음 답: ${JSON.stringify(tr.initial)}\n- 토론 후 답: ${JSON.stringify(tr.final)}\n- 설문: ${JSON.stringify(tr.survey)}\n\n`;
  for (const m of msgs.filter((m) => `t${m.trial}` === k)) md += `**[${who[m.sender] ?? m.sender}${m.phase ? ' · ' + m.phase : ''}]** ${m.text}\n\n`;
}
if (p.comment) md += `\n## 자유 응답\n${p.comment}\n`;
writeFileSync(out, md);
console.log(msgs.length, '개 메시지 →', out);
process.exit(0);
