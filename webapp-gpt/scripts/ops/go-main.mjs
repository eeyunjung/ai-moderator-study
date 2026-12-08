// 본 실험 전환 (연구자가 점검 절차를 면제하기로 결정한 경우). 면제 사실과 미충족 항목을 config에 기록한다.
//   node scripts/ops/go-main.mjs --yes
import { readFileSync, writeFileSync } from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, doc, setDoc, getDocs, collection } from 'firebase/firestore';
if (!process.argv.includes('--yes')) { console.log('실행하려면 --yes'); process.exit(1); }
const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const cfg = JSON.parse(read('firebase-config.json'));
const release = JSON.parse(read('release-manifest.json'));
const app = initializeApp(cfg);
await signInWithEmailAndPassword(getAuth(app), `researcher@${cfg.projectId}.web.app`, read('ADMIN_LOGIN.txt').match(/password: (\S+)/)[1]);
const db = getFirestore(app);
// 1) 기존(파일럿) 데이터 백업
const dump = [];
for (const p of (await getDocs(collection(db, 'participants'))).docs) {
  const msgs = (await getDocs(collection(p.ref, 'messages'))).docs.map((m) => m.data());
  dump.push({ id: p.id, ...p.data(), messages: msgs });
}
const f = new URL(`../../../데이터/2_자동백업_이전/pilot-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`, import.meta.url);
writeFileSync(f, JSON.stringify(dump, null, 1)); console.log('백업', dump.length, '명 →', f.pathname);
// 2) 릴리스 승인 + 본 실험 허용(면제 기록 포함) + phase main
const UNMET = ['protocolValues', 'modelVerified', 'irbApproved', 'pilotApproved', 'evidenceReviewed', 'securityTested', 'providerSettingsChecked', 'blindEvaluationDone', 'consent_fields', 'pilot_acceptance', 'live_pilot_evidence'];
await setDoc(doc(db, 'config', 'public'), {
  approvedReleaseId: release.release_id, readinessOk: true, phase: 'main',
  readinessWaived: { at: Date.now(), by: 'researcher (instructed in session)', note: 'Researcher chose to start the main study without completing the readiness checks. Not verified by the system.', unmet: UNMET, releaseId: release.release_id },
}, { merge: true });
console.log('main 전환 완료. release', release.release_id);
process.exit(0);
