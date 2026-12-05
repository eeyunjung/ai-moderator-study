// 관리자 계정으로 콘텐츠와 배정 목록을 Firestore에 올린다.
//   node scripts/ops/seed.mjs                콘텐츠 갱신 (설정과 배정 목록은 없을 때만 생성)
//   node scripts/ops/seed.mjs --reset-slots  배정 목록을 새로 만든다 (파일럿 → 본 실험 전환용)
//   node scripts/ops/seed.mjs --account-only 관리자 계정과 규칙 파일만 준비
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { randomBytes, createHash } from 'node:crypto';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, doc, getDoc, writeBatch, setDoc } from 'firebase/firestore';
import { buildSlots } from './blocks.mjs';

const path = (p) => new URL(`../../${p}`, import.meta.url);
const read = (p) => readFileSync(path(p), 'utf8');
const config = JSON.parse(read('firebase-config.json'));
const reviewed = JSON.parse(read('content/reviewed-claims.json'));
const study = JSON.parse(read('content/study.json'));
const ko = JSON.parse(read('content/ko.json'));
const email = `researcher@${config.projectId}.web.app`;
const app = initializeApp(config);
const auth = getAuth(app);

// 1) 관리자 계정
let password;
if (existsSync(path('ADMIN_LOGIN.txt'))) {
  password = read('ADMIN_LOGIN.txt').match(/password: (\S+)/)[1];
  await signInWithEmailAndPassword(auth, email, password);
} else {
  password = randomBytes(12).toString('base64url');
  await createUserWithEmailAndPassword(auth, email, password);
  writeFileSync(path('ADMIN_LOGIN.txt'), `url: https://${config.projectId}.web.app/admin\npassword: ${password}\n`, { mode: 0o600 });
}
writeFileSync(path('firestore.rules'), read('firestore.rules.template').replace('__ADMIN_UID__', auth.currentUser.uid));
if (process.argv.includes('--account-only')) { console.log('admin account ready, rules generated'); process.exit(0); }

// 2) 콘텐츠
const db = getFirestore(app);
const claims = JSON.parse(read('content/claims.json'));
const version = createHash('sha256').update(read('content/claims.json') + read('content/moderator.json')
  + read('content/reviewed-claims.json') + read('content/study.json') + read('content/ko.json') + read('content/measures.json') + read('content/dialogue.json') + read('src/logic.ts')).digest('hex').slice(0, 8);

let batch = writeBatch(db);
for (const c of claims) {
  const side = ([opening, f1, f2, f3, summary]) => ({ opening, followUps: [f1, f2, f3], summary });
  const k = ko.claims[c.id];
  const kside = (arr) => side(arr);
  batch.set(doc(db, 'claims', c.id), { id: c.id, text: c.text, sides: { true: side(c.true), false: side(c.false) },
    ...(k ? { ko: { text: k.text, sides: { true: kside(k.true), false: kside(k.false) } } } : {}) });
  const check = reviewed[c.id];
  batch.set(doc(db, 'answerKey', c.id), { truth: c.truth, evidence: check?.evidence ?? c.evidence,
    source: check?.source ?? c.source, ...(check ? { sourceUrl: check.sourceUrl } : {}), textKo: c.textKo ?? '',
    ...(k ? { evidenceKo: k.evidence } : {}) });
}
for (const [k, closing] of Object.entries(JSON.parse(read('content/moderator.json')))) batch.set(doc(db, 'moderator', k), { closing, closingKo: ko.moderator[k] });
await batch.commit();

const pub = await getDoc(doc(db, 'config', 'public'));
const d = study.defaults;
await setDoc(doc(db, 'config', 'public'), {
  ...(pub.data()?.protocolVersion === study.version ? {} : {
    studyOpen: false, researcher: pub.data()?.researcher ?? '', contact: pub.data()?.contact ?? '', irb: pub.data()?.irb ?? '', retention: pub.data()?.retention ?? '', compensation: pub.data()?.compensation ?? '',
    assignment: d.assignment, rounds: d.rounds, preSec: d.preSec, postSec: d.postSec, phase: d.phase,
  }),
  protocolVersion: study.version,
  claimIds: study.claimPool,
  contentVersion: version,
}, { merge: true });

// 3) 배정 목록 (참가자 간 조건, 참가자 내 순서, 주장 세 개)
const counter = await getDoc(doc(db, 'config', 'counter'));
const hasNewSlots = counter.exists() && counter.data().protocolVersion === study.version;
if (!hasNewSlots || process.argv.includes('--reset-slots')) {
  const list = buildSlots(600, study.claimPool);
  // 기존 참가자와 겹치지 않도록 새 목록은 이어지는 번호에서 시작한다.
  const start = counter.exists() ? counter.data().next + 1000 : 0;
  for (let i = 0; i < list.length; i += 400) {
    batch = writeBatch(db);
    list.slice(i, i + 400).forEach((slot, j) => batch.set(doc(db, 'slots', String(start + i + j)), slot));
    await batch.commit();
  }
  await setDoc(doc(db, 'config', 'counter'), { next: start, protocolVersion: study.version });
  console.log(`배정 목록 생성: ${list.length}개, 시작 번호 ${start}`);
}
console.log(`업로드 완료: 주장 ${claims.length}개, contentVersion ${version}`);
process.exit(0);
