import { useEffect, useMemo, useState } from 'react';
import { onSnapshot } from 'firebase/firestore';
import { stanceOf } from './stance';
import { createStore, type Participant, type PublicConfig } from './data';
import { Discussion } from './Discussion';
import * as S from './screens';
import { Button, Card } from './ui';
import { LangToggle, useLang } from '../lang';
import { localize, type Claim } from '../logic';

export default function Study() {
  const { L } = useLang();
  const store = useMemo(() => createStore(), []);
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [p, setP] = useState<Participant | null | undefined>(undefined);
  const [error, setError] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    let stop = () => {};
    let cancelled = false;
    (async () => {
      await store.signIn();
      const cfg = await store.publicConfig();
      if (cancelled) return;
      setConfig(cfg);
      // 서버가 저장을 확인한 상태만 화면에 반영한다. 그래야 다음 화면의 읽기 권한이 보장된다.
      stop = onSnapshot(store.me(), { includeMetadataChanges: true }, (s) => {
        if (!s.metadata.hasPendingWrites) setP((s.data() as Participant) ?? null);
      }, () => setError(true));
    })().catch((e) => { console.error(e); setError(true); });
    return () => { cancelled = true; stop(); };
  }, [store]);

  const trial = p?.trials?.[`t${p.round}`];
  const screen = p ? `${p.status}-${p.round}-${trial?.step ?? 'new'}` : 'consent';
  useEffect(() => { window.scrollTo(0, 0); setLeaving(false); }, [screen]);

  // 파일럿 중에는 새 익명 계정으로 처음부터 다시 할 수 있다. 이전 기록은 데이터에 그대로 남는다.
  const pilot = config?.phase === 'pilot';
  async function restart() { await store.signOut(); location.reload(); }

  let body;
  if (error) body = <Card><h1>{L('Something went wrong', '문제가 생겼습니다')}</h1><p>{L('Please check your connection and reload the page.', '연결을 확인하고 페이지를 새로고침해 주세요.')}</p></Card>;
  else if (!config || p === undefined) body = <Card><p>{L('Loading…', '불러오는 중…')}</p></Card>;
  else if (p === null) body = <S.Consent store={store} config={config} />;
  else if (p.status === 'demographics') body = <S.DemographicsForm store={store} />;
  else if (p.status === 'instructions') body = <S.Instructions store={store} p={p} config={config} />;
  else if (p.status === 'rounds') body = !trial
    ? <S.InitialAnswer key={p.round} store={store} p={p} />
    : trial.step === 'final'
      ? <S.FinalJudgment key={`f${p.round}`} store={store} p={p} />
      : trial.step === 'public'
        ? <S.PublicAnswer key={`p${p.round}`} store={store} p={p} />
        : trial.step === 'reveal'
          ? <S.PublicReveal key={`r${p.round}`} store={store} p={p} />
          : trial.step === 'survey'
            ? <S.SurveyFlow key={`s${p.round}`} onSubmit={(a) => store.submitSurvey(p, a)} />
            : <Round key={p.round} store={store} p={p} paused={leaving} />;
  else if (p.status === 'comment') body = <S.Comment store={store} />;
  else if (p.status === 'debrief') body = <S.Debrief store={store} p={p} config={config} />;
  else body = <S.Done store={store} p={p} pilot={pilot} onRestart={() => void restart()} />;

  const skipOptions: [string, string][] = !p ? [] : [
    ['demographics', L('Skip demographics', '사전 질문(인구통계) 건너뛰기')],
    ['claim1', L('Go to claim 1', '질문 1로 이동')], ['claim2', L('Go to claim 2', '질문 2로 이동')], ['claim3', L('Go to claim 3', '질문 3으로 이동')],
    ['survey', L('Skip this post-discussion survey', '이번 사후 질문 건너뛰기')],
    ['end', L('Skip to the last questions', '마지막 질문으로 건너뛰기')],
  ];
  const canSkip = pilot && !!p && !['debrief', 'done', 'withdrawn'].includes(p.status);
  const canLeave = p && !['debrief', 'done', 'withdrawn'].includes(p.status);
  const total = p?.status === 'rounds' && p.rounds ? L(`Discussion ${p.round + 1} of ${p.rounds}`, `토론 ${p.round + 1} / ${p.rounds}`) : '';

  return (
    <>
      <div className="topbar">
        <span className="pilot-note">{pilot ? L('Pilot mode · data is labeled “pilot”', '파일럿 모드 · 데이터에 “pilot”로 표시됩니다') : ''}</span>
        {canSkip && (
          <select className="pilot-skip" value="" aria-label={L('Pilot skip', '파일럿 건너뛰기')} onChange={(e) => { if (e.target.value) void store.pilotSkip(p!, e.target.value); }}>
            <option value="">{L('⏭ Pilot: skip…', '⏭ 파일럿: 건너뛰기…')}</option>
            {skipOptions.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        )}
        {pilot && p && <button type="button" className="link" onClick={() => void restart()}>{L('Start over as a new participant', '새 참가자로 처음부터 다시')}</button>}
        <LangToggle />
      </div>
      <header>
        <span>{L('Discussion Study', '토론 연구')}</span>
        <span>{total}</span>
        {canLeave ? <button type="button" className="link" onClick={() => setLeaving(true)}>{L('Leave study', '연구 나가기')}</button> : <span />}
      </header>
      <main>
        {leaving && (
          <Card>
            <h2>{L('Leave the study?', '연구에서 나가시겠습니까?')}</h2>
            <p>{L('You cannot come back to this point. You will see important information and can choose whether to delete your data.', '이 지점으로 돌아올 수 없습니다. 중요한 안내를 확인하고 데이터를 삭제할지 선택할 수 있습니다.')}</p>
            <div className="row">
              <Button onClick={() => store.update({ status: 'debrief', exitedEarly: true })}>{L('Yes, leave', '네, 나갑니다')}</Button>
              <button type="button" className="secondary" onClick={() => setLeaving(false)}>{L('Keep going', '계속하기')}</button>
            </div>
          </Card>
        )}
        <div hidden={leaving}>{body}</div>
      </main>
    </>
  );
}

function Round({ store, p, paused }: { store: ReturnType<typeof createStore>; p: Participant; paused: boolean }) {
  const { L, lang } = useLang();
  const trial = p.trials[`t${p.round}`];
  const [data, setData] = useState<{ claim: Claim; closing: { closing: string; closingKo?: string } } | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    Promise.all([store.claim(trial.claimId), store.closing(trial.condition)])
      .then(([claim, closing]) => setData({ claim, closing }))
      .catch(() => setError(true));
  }, [store, trial.claimId, trial.condition]);

  if (error) return <Card><p className="error">{L('Could not load the discussion. Please reload the page.', '토론을 불러오지 못했습니다. 페이지를 새로고침해 주세요.')}</p></Card>;
  if (!data) return <Card><p>{L('Loading…', '불러오는 중…')}</p></Card>;
  const closing = lang === 'ko' && data.closing.closingKo ? data.closing.closingKo : data.closing.closing;
  return <Discussion store={store} p={p} trial={trial} claim={localize(data.claim, lang)} stance={stanceOf(trial)} closing={closing} paused={paused} />;
}
