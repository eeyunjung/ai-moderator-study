// DB의 참가자 데이터를 전부(철회·보류·이전 버전 포함) 데이터 폴더에 내려받는다.  node scripts/ops/dump-all.mjs
//  → 데이터/1_전체_DB_스냅샷/<시각>/ : all.json(참가자+대화+로그+설정), 참가자별 md
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, getDocs, getDoc, collection, doc } from 'firebase/firestore';
const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const cfg = JSON.parse(read('firebase-config.json'));
const app = initializeApp(cfg);
await signInWithEmailAndPassword(getAuth(app), `researcher@${cfg.projectId}.web.app`, read('ADMIN_LOGIN.txt').match(/password: (\S+)/)[1]);
const db = getFirestore(app);
const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
const root = decodeURIComponent(new URL(`../../../데이터/1_전체_DB_스냅샷/${stamp}/`, import.meta.url).pathname);
mkdirSync(`${root}참가자별_대화`, { recursive: true });
const config = (await getDoc(doc(db, 'config', 'public'))).data();
const people = [];
for (const d of (await getDocs(collection(db, 'participants'))).docs) {
  const sub = async (n) => (await getDocs(collection(d.ref, n))).docs.map((x) => ({ _id: x.id, ...x.data() }));
  people.push({ id: d.id, data: d.data(), messages: (await sub('messages')).sort((a, b) => a.trial - b.trial || a.seq - b.seq), llmLog: await sub('llmLog'), displayLog: await sub('displayLog') });
}
writeFileSync(`${root}all.json`, JSON.stringify({ exportedAt: new Date().toISOString(), config, participants: people }, null, 1));
const t = (x) => x?.toDate?.().toLocaleString('ko-KR') ?? '';
const who = { participant: '참가자', debater: 'AI 참가자', moderator: 'AI 중재자' };
const idx = [];
for (const { id, data: p, messages } of people) {
  const name = p.demographics?.name || '이름없음';
  let md = `# ${name} (${p.code ?? id.slice(0, 6)})\n\n- phase ${p.phase ?? '(없음, 이전 버전)'} · status ${p.status}${p.held ? ' · 보류' : ''}${p.exitedEarly ? ' · 중도 나감' : ''} · 가입 ${t(p.createdAt)}\n- conditionOrder: ${JSON.stringify(p.conditionOrder)}\n\n## 인구통계\n\`\`\`json\n${JSON.stringify(p.demographics, null, 1)}\n\`\`\`\n`;
  for (const [k, tr] of Object.entries(p.trials ?? {}).sort()) {
    md += `\n## ${Number(k.slice(1)) + 1}라운드 — 주장 ${tr.claimId} · 중재자 조건 ${tr.condition}\n- 처음 답: ${JSON.stringify(tr.initial)}\n- 토론 후 답: ${JSON.stringify(tr.final)}\n- 설문: ${JSON.stringify(tr.survey)}\n\n`;
    for (const m of messages.filter((m) => `t${m.trial}` === k)) md += `**[${who[m.sender] ?? m.sender}${m.phase ? ' · ' + m.phase : ''}]** ${m.text}\n\n`;
  }
  if (p.review) md += `\n## 사후 설문\n${Object.entries(p.review).sort().map(([k, v]) => `- **${k}**: ${v}`).join('\n')}\n`;
  if (p.comment) md += `\n## 자유 응답\n${p.comment}\n`;
  const file = `${(p.createdAt?.toDate?.().toISOString().slice(0, 16).replace(/[:T]/g, '') ?? '0000')}_${name}_${p.code ?? id.slice(0, 6)}.md`;
  writeFileSync(`${root}참가자별_대화/${file}`, md);
  idx.push(`${file}\t메시지 ${messages.length}\t${p.phase ?? '이전버전'}\t${p.status}${p.held ? '\t보류' : ''}`);
}
writeFileSync(`${root}목록.tsv`, idx.sort().join('\n') + '\n');
console.log(`참가자 ${people.length}명 → ${root}`);
process.exit(0);
