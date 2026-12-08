import { useEffect, useMemo, useState } from 'react';
import { getDocFromServer, onSnapshot } from 'firebase/firestore';
import { createStore, saved, type Participant, type PublicConfig } from './data';
import { Discussion } from './Discussion';
import { PilotMenu } from './PilotMenu';
import { Review } from './Review';
import { clock } from './clock';
import * as S from './screens';
import { Button, Card } from './ui';
import { LangToggle, useLang } from '../lang';
import { CONDITIONS, localize, stanceOf, type Claim, type Condition } from '../logic';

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
      // ?new=1 로 열면 이 기기의 이전 참가와 분리해 새 참가자로 시작한다 (같은 사람이 여러 번 참여하는 경우).
      const fresh = new URLSearchParams(location.search).has('new');
      await store.signIn(fresh);
      if (fresh) history.replaceState(null, '', location.pathname);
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

  // 실시간 연결이 느리거나 막혀도(저장은 됐는데 화면이 안 넘어가는 경우), 저장이 확정되면 서버에서 직접 다시 읽어 화면을 맞춘다.
  useEffect(() => {
    const refresh = () => { void getDocFromServer(store.me()).then((s) => { if (s.exists()) setP(s.data() as Participant); }).catch(() => undefined); };
    saved.addEventListener('saved', refresh);
    return () => saved.removeEventListener('saved', refresh);
  }, [store]);

  const trial = p?.trials?.[`t${p.round}`];
  const screen = p ? `${p.status}-${p.round}-${trial?.step ?? 'new'}` : 'consent';
  useEffect(() => { window.scrollTo(0, 0); setLeaving(false); }, [screen]);
  // 화면이 바뀔 때 이전 화면에 머문 시간을 기록한다. 로딩 중 화면은 건너뛴다.
  useEffect(() => {
    if (p === undefined || !config) return;
    const prev = clock.enter(screen);
    if (prev && p) void store.logScreen(prev);
  }, [screen, p === undefined || !config]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const flush = () => { const s = clock.snapshot(); if (s && p) void store.logScreen(s); };
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [p, store]);

  let body;
  if (error) body = <Card><h1>{L('Something went wrong', '문제가 생겼어요')}</h1><p>{L('Please check your connection and reload the page.', '연결을 확인하고 페이지를 새로고침해 주세요.')}</p></Card>;
  else if (!config || p === undefined) body = <Card><p>{L('Loading…', '불러오는 중…')}</p></Card>;
  else if (p === null) body = <S.Consent store={store} config={config} />;
  else if (p.status === 'demographics') body = <S.DemographicsForm store={store} />;
  else if (p.status === 'instructions') body = <S.Instructions store={store} p={p} config={config} />;
  else if (p.status === 'rounds') body = !trial
    ? <S.InitialAnswer key={p.round} store={store} p={p} />
    : trial.step === 'final'
      ? <S.FinalJudgment key={`f${p.round}`} store={store} p={p} />
      : trial.step === 'survey' || trial.step === 'public' || trial.step === 'reveal' // public·reveal은 이전 버전 기록(공개 답변 단계)이 남은 경우
        ? <S.SurveyFlow key={`s${p.round}`} store={store} round={p.round} onSubmit={(a) => store.submitSurvey(p, a)} />
        : <Round key={p.round} store={store} p={p} paused={leaving} />;
  else if (p.status === 'review') body = <Review store={store} p={p} />;
  else if (p.status === 'comment') body = <S.Comment store={store} />;
  else if (p.status === 'debrief') body = <S.Debrief store={store} p={p} config={config} />;
  else body = <S.Done store={store} p={p} />;

  const canLeave = p && !['debrief', 'done', 'withdrawn'].includes(p.status);
  const total = p?.status === 'rounds' && p.rounds ? L(`Discussion ${p.round + 1} of ${p.rounds}`, `토론 ${p.round + 1} / ${p.rounds}`) : '';

  return (
    <>
      <div className="topbar">
        <LangToggle />
      </div>
      <header>
        <span>{L('Discussion Study', '토론 연구')}</span>
        <span>{total}</span>
        {canLeave ? <button type="button" className="link" onClick={() => setLeaving(true)}>{L('Leave study', '연구 나가기')}</button> : <span />}
      </header>
      {config?.phase === 'pilot' && p !== undefined && <PilotMenu store={store} p={p} />}
      <main>
        {leaving && (
          <Card>
            <h2>{L('Leave the study?', '연구에서 나가시겠어요?')}</h2>
            <p>{L('What you have answered so far is saved. You cannot continue afterwards, and after the study explanation you can choose whether to delete your data.', '지금까지 답한 내용은 저장돼요. 나가면 이어서 할 수 없고, 연구 설명을 본 뒤 내 데이터를 삭제할지 선택할 수 있어요.')}</p>
            <div className="row">
              <Button onClick={() => store.update({ status: 'debrief', exitedEarly: true, exitedAt: Date.now(), exitStage: p ? { status: p.status, round: p.round, step: p.trials?.[`t${p.round}`]?.step ?? null } : null })}>{L('Yes, leave', '네, 나갑니다')}</Button>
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
  const [data, setData] = useState<{ claim: Claim; closings: Record<Condition, string> } | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    // 중재자 쏠림은 대화 맥락으로 정해지므로, 모델 실패 시 쓸 대체 문장은 세 가지 모두 미리 받아 둔다
    Promise.all([store.claim(trial.claimId), ...CONDITIONS.map((c) => store.closing(c))])
      .then(([claim, ...cl]) => setData({ claim: claim as Claim, closings: Object.fromEntries(CONDITIONS.map((c, i) => [c, lang === 'ko' && cl[i].closingKo ? cl[i].closingKo : cl[i].closing])) as Record<Condition, string> }))
      .catch(() => setError(true));
  }, [store, trial.claimId, lang]);

  if (error) return <Card><p className="error">{L('Could not load the discussion. Please reload the page.', '토론을 불러오지 못했어요. 페이지를 새로고침해 주세요.')}</p></Card>;
  if (!data) return <Card><p>{L('Loading…', '불러오는 중…')}</p></Card>;
  return <Discussion store={store} p={p} trial={trial} claim={localize(data.claim, lang)} stance={stanceOf(trial)} closings={data.closings} paused={paused} />;
}
