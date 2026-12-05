// 본 실험 준비 점검 화면: 릴리스 동결, 연구자 확인 항목, 모델 상태(생성 기록 기반), 본 실험 허용.
import { useEffect, useState } from 'react';
import { collectionGroup, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import { Button, Card } from '../study/ui';
import release from '../release.json';
import type { PublicConfig } from '../study/data';
import { CONFIRMATIONS, emptyHealth, evaluateReadiness, healthOf, type Confirmation, type Health } from './readiness';
import type { Firestore } from 'firebase/firestore';

export function Readiness({ db, config, onChange }: { db: Firestore; config: PublicConfig; onChange: (patch: Partial<PublicConfig>) => void }) {
  const [conf, setConf] = useState<Partial<Record<Confirmation, { at: number }>>>({});
  const [health, setHealth] = useState<Health>(emptyHealth);
  const [msg, setMsg] = useState('');
  const load = async () => {
    const [c, logs, shown, msgs] = await Promise.all([
      getDoc(doc(db, 'config', 'readiness')), getDocs(collectionGroup(db, 'llmLog')), getDocs(collectionGroup(db, 'displayLog')), getDocs(collectionGroup(db, 'messages')),
    ]);
    setConf((c.data()?.confirmations ?? {}) as typeof conf);
    // 파일럿 기록만으로 모델 상태를 본다(본 실험 시작 전 점검). 본 실험 중에는 아래 표가 곧 모니터링이다.
    setHealth(healthOf(logs.docs.map((d) => d.data()), shown.docs.map((d) => d.data()), msgs.docs.map((d) => d.data() as { genId?: string; src?: string })));
  };
  useEffect(() => { load().catch(() => setMsg('점검 자료를 읽지 못했습니다.')); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const result = evaluateReadiness({
    confirmations: conf, releaseId: release.release_id, approvedReleaseId: config.approvedReleaseId,
    consent: config, settings: config, health,
  });
  const toggle = async (k: Confirmation) => {
    const next = { ...conf }; if (next[k]) delete next[k]; else next[k] = { at: Date.now() };
    await setDoc(doc(db, 'config', 'readiness'), { confirmations: next }, { merge: false });
    setConf(next);
  };
  const freeze = async () => {
    if (!confirm(`현재 빌드(릴리스 ${release.release_id})를 본 실험용으로 동결·승인합니다. 이후 코드·프롬프트·근거집·설정이 바뀐 빌드는 본 실험 참가자를 받을 수 없습니다.`)) return;
    await setDoc(doc(db, 'config', 'public'), { approvedReleaseId: release.release_id, readinessOk: false }, { merge: true });
    onChange({ approvedReleaseId: release.release_id, readinessOk: false }); setMsg('릴리스를 동결했습니다. 아래 점검을 모두 통과하면 본 실험을 허용할 수 있습니다.');
  };
  const allow = async () => {
    if (!result.ok) return;
    await setDoc(doc(db, 'config', 'public'), { readinessOk: true }, { merge: true });
    onChange({ readinessOk: true }); setMsg('본 실험을 허용했습니다. 이제 데이터 구분을 main으로 저장할 수 있습니다.');
  };
  const revoke = async () => { await setDoc(doc(db, 'config', 'public'), { readinessOk: false }, { merge: true }); onChange({ readinessOk: false }); setMsg('본 실험 허용을 취소했습니다.'); };

  return (
    <Card wide>
      <details>
      <summary style={{ cursor: 'pointer' }}><h2 style={{ display: 'inline' }}>본 실험 준비 점검 (readiness)</h2> <small className="muted">· 눌러서 펼치기 · 본 실험 허용: {config.readinessOk ? '켜짐' : '꺼짐'}</small></summary>
      <p>현재 릴리스: <b>{release.release_id}</b> · 모델(요청): <b>{release.requested_model_id}</b> ({release.snapshot_or_alias}) · 승인된 릴리스: <b>{config.approvedReleaseId ?? '없음'}</b> · 본 실험 허용: <b>{config.readinessOk ? '예' : '아니오'}</b></p>
      <p className="muted">본 실험(main)은 모든 항목이 통과되고 릴리스가 동결·승인된 빌드에서만 새 참가자를 받습니다 (보안 규칙과 서버가 함께 강제). 파일럿은 제한이 없습니다.</p>
      <table>
        <thead><tr><th>항목</th><th>상태</th><th>근거</th></tr></thead>
        <tbody>
          {result.checks.map((c) => (
            <tr key={c.id}>
              <td>{c.kind === 'researcher'
                ? <label className="agree"><input type="checkbox" checked={c.pass} onChange={() => void toggle(c.id as Confirmation)} /><span>{c.label}<br /><small className="muted">{CONFIRMATIONS.find((x) => x.key === c.id)?.hint}</small></span></label>
                : c.label}</td>
              <td>{c.pass ? '✅' : '⛔'}</td><td>{c.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">모델 상태(생성 기록 {health.generations}건): 실패 {health.failed} · 규칙 대체 표시 {health.fallbackShown} · 서명 없음 {health.unsigned} · 관측 fingerprint {health.fingerprints.length}종 · fingerprint 미반환 {health.fingerprintMissing}회. 이 서버는 fingerprint가 없으면 모델 업데이트를 감지하지 못합니다.</p>
      <div className="row">
        <Button secondary onClick={() => void freeze()}>이 빌드를 본 실험용으로 동결·승인</Button>
        <Button disabled={!result.ok || config.readinessOk === true} onClick={() => void allow()}>본 실험 허용</Button>
        {config.readinessOk && <Button secondary onClick={() => void revoke()}>허용 취소</Button>}
        <Button secondary onClick={() => void load()}>다시 점검</Button>
      </div>
      {msg && <p>{msg}</p>}
      </details>
    </Card>
  );
}
