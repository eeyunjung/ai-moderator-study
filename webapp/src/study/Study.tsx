import { useEffect, useMemo, useState } from 'react';
import { onSnapshot } from 'firebase/firestore';
import { stanceOf } from './stance';
import { createStore, surveyPerRound, type Participant, type PublicConfig } from './data';
import { Discussion } from './Discussion';
import * as S from './screens';
import { Button, Card } from './ui';
import type { Claim } from '../logic';

export default function Study() {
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

  let body;
  if (error) body = <Card><h1>Something went wrong</h1><p>Please check your connection and reload the page.</p></Card>;
  else if (!config || p === undefined) body = <Card><p>Loading…</p></Card>;
  else if (p === null) body = <S.Consent store={store} config={config} />;
  else if (p.status === 'instructions') body = <S.Instructions store={store} p={p} config={config} />;
  else if (p.status === 'rounds') body = !trial
    ? <S.InitialAnswer key={p.round} store={store} p={p} />
    : trial.step === 'survey'
      ? <S.SurveyFlow key={`s${p.round}`} scope="round" onSubmit={(a) => store.submitSurvey(p, a)} />
      : <Round key={p.round} store={store} p={p} paused={leaving} />;
  else if (p.status === 'survey') body = <S.SurveyFlow scope="all" onSubmit={(a) => store.submitSurvey(p, a)} />;
  else if (p.status === 'comment') body = <S.Comment store={store} />;
  else if (p.status === 'debrief') body = <S.Debrief store={store} p={p} config={config} />;
  else body = <S.Done store={store} p={p} />;

  const canLeave = p && !['debrief', 'done', 'withdrawn'].includes(p.status);
  const total = p?.status === 'rounds' && p.rounds ? `Discussion ${p.round + 1} of ${p.rounds}` : '';

  return (
    <>
      <header>
        <span>Discussion Study</span>
        <span>{total}</span>
        {canLeave ? <button type="button" className="link" onClick={() => setLeaving(true)}>Leave study</button> : <span />}
      </header>
      <main>
        {leaving && (
          <Card>
            <h2>Leave the study?</h2>
            <p>You cannot come back to this point. You will see important information and can choose whether to delete your data.</p>
            <div className="row">
              <Button onClick={() => store.update({ status: 'debrief', exitedEarly: true })}>Yes, leave</Button>
              <button type="button" className="secondary" onClick={() => setLeaving(false)}>Keep going</button>
            </div>
          </Card>
        )}
        <div hidden={leaving}>{body}</div>
      </main>
    </>
  );
}

function Round({ store, p, paused }: { store: ReturnType<typeof createStore>; p: Participant; paused: boolean }) {
  const trial = p.trials[`t${p.round}`];
  const [data, setData] = useState<{ claim: Claim; closing: string } | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    Promise.all([store.claim(trial.claimId), store.closing(trial.condition)])
      .then(([claim, closing]) => setData({ claim, closing }))
      .catch(() => setError(true));
  }, [store, trial.claimId, trial.condition]);

  if (error) return <Card><p className="error">Could not load the discussion. Please reload the page.</p></Card>;
  if (!data) return <Card><p>Loading…</p></Card>;
  return <Discussion store={store} p={p} trial={trial} claim={data.claim} stance={stanceOf(trial)} closing={data.closing} paused={paused} />;
}
