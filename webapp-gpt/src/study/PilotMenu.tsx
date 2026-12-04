// [파일럿 전용] 다른 단계로 바로 이동하는 메뉴. 데이터 구분이 pilot일 때만 보인다.
// 본 실험 전에 이 파일, Study.tsx의 PilotMenu 줄, data.ts의 pilotJump를 지운다. (데이터 구분을 main으로 바꾸면 화면에서는 자동으로 사라진다.)
import { useState } from 'react';
import { useLang } from '../lang';
import type { Participant, PilotTarget, Store } from './data';

export function PilotMenu({ store, p }: { store: Store; p: Participant | null }) {
  const { L } = useLang();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const rounds = p?.rounds ?? 3;
  const steps: [string, string][] = [
    ['new', L('private answer (before)', '처음 판단')], ['discuss', L('chat', '토론')], ['final', L('private answer (after)', '토론 후 판단')],
    ['public', L('public answer', '공개 답변')], ['reveal', L('public reveal', '공개 확인')], ['survey', L('questions', '설문')],
  ];
  const options: [PilotTarget, string][] = [
    ['demographics', L('Demographics', '인구통계')], ['instructions', L('Instructions', '안내')],
    ...Array.from({ length: rounds }, (_, r) => steps.map(([s, label]) => [`r${r}-${s}` as PilotTarget, `${L('Round', '라운드')} ${r + 1} · ${label}`] as [PilotTarget, string])).flat(),
    ['comment', L('Free comment', '자유 응답')], ['debrief', L('Debriefing', '설명(디브리핑)')],
  ];
  return (
    <div style={{ position: 'fixed', left: 12, bottom: 12, zIndex: 50, background: '#fff8e1', border: '1px dashed #d4a017', borderRadius: 12, padding: '8px 10px', fontSize: 13, boxShadow: '0 2px 8px rgba(0,0,0,.12)' }}>
      <b>PILOT</b>{' '}
      <select disabled={!p || busy} value="" aria-label={L('Jump to', '이동')} style={{ fontSize: 13, padding: 4 }}
        onChange={async (e) => {
          if (!e.target.value) return;
          setBusy(true); setError('');
          try { await store.pilotJump(e.target.value as PilotTarget); } catch (err) { console.error(err); setError(L('Could not jump', '이동 실패')); } finally { setBusy(false); }
        }}>
        <option value="">{p ? L('Jump to…', '이동…') : L('Join first', '먼저 참가')}</option>
        {options.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
      </select>
      {error && <span style={{ color: '#b00020' }}> {error}</span>}
    </div>
  );
}
