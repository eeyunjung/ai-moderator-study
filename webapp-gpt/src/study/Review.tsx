import { useEffect, useState } from 'react';
import { getDocs } from 'firebase/firestore';
import { localize, type Msg } from '../logic';
import { useLang } from '../lang';
import type { Participant, Store, Trial } from './data';
import { Button, Card } from './ui';

/** 사후 설문(대화 다시 보기): 라운드마다 Q1–Q6, 전체 Q7–Q9. 한 번에 한 문항, 모두 필수. 문항 문구는 연구자가 정한 것. */
const ROUND_Q: { id: string; tag: [string, string]; q: [string, string] }[] = [
  { id: 'q1', tag: ['Prior knowledge and first judgment', '사전 지식 및 초기 판단'],
    q: ['When you first saw this round’s topic, did you already know anything about it? Why did you pick your first answer, and why were you that sure (or unsure)?', '이 라운드의 주제를 처음 봤을 때, 미리 알고 있던 지식이 있었나요? 처음에 그 답(참/거짓)을 고르고, 그만큼 확신한 이유는 무엇인가요?'] },
  { id: 'q2', tag: ['What changed (or kept) your view', '의견 및 확신도 변화 계기'],
    q: ['Looking at the conversation again, when did your opinion, or how sure you were, stay the same or change? Please point to something the other participant or the AI moderator said.', '대화를 다시 보면, 토론 전후로 내 생각이나 확신하는 정도가 그대로이거나 바뀐 결정적인 순간은 언제였나요?\n\n상대방이나 AI 중재자의 어떤 말 때문이었는지 짚어 주세요.'] },
  { id: 'q3', tag: ['Inner thoughts vs. what you typed', '속마음과 채팅 표현의 차이'],
    q: ['Looking at this round’s chat, was there a time when what you really thought was different from what you typed?\n\nFor example: you privately agreed but argued back / you pretended to agree without really agreeing.', '이 라운드의 채팅을 보면, 속으로 생각한 것과 채팅창에 쓴 말이 달랐던 적이 있나요?\n\n예: 속으로는 상대 말이 맞다고 생각했지만 반박함 / 동의하지 않으면서 동의하는 척함'] },
  { id: 'q4', tag: ['Final choice vs. inner judgment', '최종 선택과 내적 판단의 괴리'],
    q: ['When you gave your final answer, did you ever choose something different from what you really felt? If so, why?\n\nFor example: your mind changed but you kept your first answer / you deliberately picked a lower (or higher) level of sureness', '마지막 답을 낼 때, 속마음과 다르게 고른 적이 있나요? 있다면 왜 그랬나요?\n\n예: 마음은 바뀌었는데 처음 답을 그대로 냈다 / 확신하는 정도를 일부러 낮게(또는 높게) 골랐다'] },
  { id: 'q5', tag: ['Sufficiency of evidence and interaction', '근거 충분성 및 상호작용'],
    q: ['In this round, did you feel that you and the other participant both had enough information or reasons to back up your claims? Did you feel the other participant really understood your reasoning?', '이 라운드에서 나와 상대방 모두 주장을 뒷받침할 정보나 이유가 충분했다고 느꼈나요? 상대방이 내 생각을 제대로 이해하고 대화한다고 느꼈나요?'] },
  { id: 'q6', tag: ['The AI moderator in this round', '해당 라운드에서의 AI 중재자 역할'],
    q: ['How did the AI moderator’s intervention affect the flow of this round?\n(Please also say whether your attitude or engagement changed depending on whom the moderator seemed to side with, or whether it seemed neutral.)', '이 라운드의 대화 흐름 속에서 AI 중재자의 개입은 어떤 영향을 주었나요?\n(중재자가 누구의 편을 드는지, 혹은 중립적인지에 따라 본인의 태도나 몰입도가 달라졌는지 함께 적어주세요.)'] },
];
const ALL_Q: typeof ROUND_Q = [
  { id: 'q7', tag: ['Pressure to conform or to express yourself', '동조 및 표현 압박감'],
    q: ['Across the whole discussion, when was it hardest to say what you really thought, or when did you feel the most pressure to agree with the other participant or the AI moderator?\n\nPlease say which discussion and what was happening.', '토론 전체에서 내 생각을 솔직하게 말하기 어려웠거나, 상대방 또는 AI 중재자에게 맞춰 동의해야 할 것 같다는 부담을 가장 크게 느낀 순간은 언제였나요?\n\n몇 번째 토론인지, 어떤 상황이었는지 함께 적어 주세요.'] },
  { id: 'q8', tag: ['Overall view and trust of the AI moderator', 'AI 중재자 전반적 인식 및 신뢰도'],
    q: ['Across all three discussions, what role do you think the AI moderator mainly played? Could you believe what it said?', '세 번의 토론을 통틀어, AI 중재자는 주로 어떤 역할을 했다고 생각하나요? 중재자가 한 말을 믿을 수 있었나요?'] },
  { id: 'q9', tag: ['Overall impressions and suggestions', '전반적 소감 및 개선점'],
    q: ['How was the whole discussion experience? Please write freely.\n\nFor example: how well you could focus / how the other participant responded / how the AI moderator could be better', '전체 토론 경험은 어땠나요?\n\n예: 집중이 잘 됐는지 / 상대방이 어떻게 반응했는지 / AI 중재자가 어떻게 달라지면 좋을지'] },
];

export function Review({ store, p }: { store: Store; p: Participant }) {
  const { L, lang } = useLang();
  const rounds = p.rounds ?? 3;
  const steps = [
    ...Array.from({ length: rounds }, (_, r) => ROUND_Q.map((q) => ({ key: `t${r}_${q.id}`, round: r as number | null, q }))).flat(),
    ...ALL_Q.map((q) => ({ key: `all_${q.id}`, round: null as number | null, q })),
  ];
  const answers = p.review ?? {};
  const at = steps.findIndex((s) => !answers[s.key]?.trim());
  const step = at === -1 ? null : steps[at];
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  const [seen, setSeen] = useState(false);
  const [tab, setTab] = useState(0);
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [claims, setClaims] = useState<Record<string, string>>({});
  useEffect(() => { setText(''); setErr(false); }, [step?.key]);
  useEffect(() => {
    getDocs(store.messagesRef()).then((s) => setMsgs(s.docs.map((d) => d.data() as Msg).sort((a, b) => a.trial - b.trial || a.seq - b.seq))).catch(() => setMsgs([]));
  }, [store]);
  useEffect(() => {
    let alive = true;
    Promise.all((p.claimIds ?? []).slice(0, rounds).map(async (id) => [id, localize(await store.claim(id), lang).text] as const))
      .then((e) => { if (alive) setClaims(Object.fromEntries(e)); }).catch(() => undefined);
    return () => { alive = false; };
  }, [store, lang]); // eslint-disable-line react-hooks/exhaustive-deps

  // 끝: 마지막 답까지 저장되면 다음 화면으로
  useEffect(() => { if (at === -1) void store.finishReview(); }, [at]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!step) return <Card><p>{L('Loading…', '불러오는 중…')}</p></Card>;

  const ansOf = (j?: { answer?: string; confidence?: number }) => (j?.answer ? `${j.answer === 'true' ? L('True', '참') : L('False', '거짓')} ${j.confidence ?? ''}%` : '–');
  const whoOf = { participant: L('You', '나'), debater: L('Other participant', '다른 참가자'), moderator: L('AI moderator', 'AI 중재자') };
  // 사후 설문 전에, 세 토론의 대화를 한 번 훑어볼 수 있게 한다 (아직 아무 문항도 답하지 않았을 때만)
  if (at === 0 && !seen) {
    const t0 = p.trials?.[`t${tab}`];
    return (
      <Card wide>
        <p className="eyebrow">{L('Look back', '대화 다시 보기')}</p>
        <h1>{L('Here are your discussions again', '내가 나눈 토론을 다시 볼 수 있어요')}</h1>
        <p className="lead">{L('Take a look at each discussion. Then you will answer a few questions about each one.', '토론별로 대화를 훑어보세요. 그다음 각 토론에 대해 몇 가지를 물어볼게요.')}</p>
        <div className="row" role="tablist">
          {Array.from({ length: rounds }, (_, r) => (
            <button key={r} type="button" role="tab" aria-selected={tab === r} className={tab === r ? '' : 'secondary'} onClick={() => setTab(r)}>{L(`Discussion ${r + 1}`, `토론 ${r + 1}`)}</button>
          ))}
        </div>
        <h2 className="claim review-claim">{claims[p.claimIds?.[tab] ?? ''] ?? ''}</h2>
        <p className="muted">{L('First answer', '처음 답')}: <b>{ansOf(t0?.initial)}</b> → {L('After the chat', '토론 후')}: <b>{ansOf(t0?.final)}</b></p>
        <div className="chat transcript">
          {msgs === null ? <p>{L('Loading…', '불러오는 중…')}</p> : (msgs ?? []).filter((m) => m.trial === tab).map((m) => (
            <div key={m.seq} className={`msg ${m.sender}`}><span className="who">{whoOf[m.sender]}</span><p>{m.text}</p></div>
          ))}
        </div>
        <Button onClick={() => setSeen(true)}>{L('Start the questions', '질문 시작하기')}</Button>
      </Card>
    );
  }

  const submit = async () => {
    setBusy(true); setErr(false);
    try { await store.saveReview(step.key, text.trim()); } catch { setErr(true); } finally { setBusy(false); }
  };
  const roundIdx = step.round;
  const t: Trial | undefined = roundIdx === null ? undefined : p.trials?.[`t${roundIdx}`];
  const ans = (j?: { answer?: string; confidence?: number }) => (j?.answer ? `${j.answer === 'true' ? L('True', '참') : L('False', '거짓')} ${j.confidence ?? ''}%` : '–');
  const roundQNo = (at % ROUND_Q.length) + 1;
  const first = roundIdx === null ? step.q.id === 'q7' : step.q.id === 'q1';
  const who = { participant: L('You', '나'), debater: L('Other participant', '다른 참가자'), moderator: L('AI moderator', 'AI 중재자') };
  const turn = (r: number) => (msgs ?? []).filter((m) => m.trial === r);

  return (
    <Card wide>
      <p className="eyebrow">
        {roundIdx === null ? L('Part 2 · Overall', '2부 · 전체 평가') : L(`Part 1 · Discussion ${roundIdx + 1} of ${rounds}`, `1부 · 토론 ${roundIdx + 1} / ${rounds}`)}
        {' · '}{L('Question', '질문')} {roundIdx === null ? ALL_Q.findIndex((q) => q.id === step.q.id) + 1 : roundQNo}/{roundIdx === null ? ALL_Q.length : ROUND_Q.length}
      </p>
      {first && (
        <p className="lead">{roundIdx === null
          ? L('Look back over all three discussions and answer about your overall experience.', '세 번의 토론 기록 전체를 돌아보며 전반적인 경험에 대해 답해 주세요.')
          : L('Look at the conversation below and answer for this discussion.', '아래 대화를 다시 보면서 이 토론에 대해 답해 주세요.')}</p>
      )}
      <p className="review-q">{L(step.q.q[0], step.q.q[1])}</p>
      {(roundIdx !== null || step.q.id === 'q8') && (
        <div className="review-mod">
          <b>{L('What the AI moderator said', 'AI 중재자가 한 말')}</b>
          {(roundIdx !== null ? [roundIdx] : Array.from({ length: rounds }, (_, r) => r)).map((r) => {
            const lines = turn(r).filter((m) => m.sender === 'moderator');
            return (
              <div key={r}>
                {roundIdx === null && <small className="muted">{L(`Discussion ${r + 1}`, `토론 ${r + 1}`)}</small>}
                {msgs === null ? <p className="muted">{L('Loading…', '불러오는 중…')}</p> : lines.length ? lines.map((m) => <p key={m.seq}>{m.text}</p>) : <p className="muted">{L('(no remarks)', '(한 말이 없어요)')}</p>}
              </div>
            );
          })}
        </div>
      )}
      {roundIdx !== null && (
        <>
          <h2 className="claim review-claim">{claims[p.claimIds?.[roundIdx] ?? ''] ?? ''}</h2>
          <p className="muted">{L('First answer', '처음 답')}: <b>{ans(t?.initial)}</b> → {L('After the chat', '토론 후')}: <b>{ans(t?.final)}</b></p>
          <div className="chat transcript review-chat">
            {msgs === null ? <p>{L('Loading…', '불러오는 중…')}</p> : turn(roundIdx).map((m) => (
              <div key={m.seq} className={`msg ${m.sender}`}><span className="who">{who[m.sender]}</span><p>{m.text}</p></div>
            ))}
          </div>
        </>
      )}
      <label className="field">
        <textarea value={text} maxLength={2000} rows={5} onChange={(e) => setText(e.target.value)} aria-required aria-label={L(step.q.q[0], step.q.q[1])} placeholder={L('Write your answer here', '여기에 답을 적어 주세요')} />
      </label>
      {err && <p className="error" role="alert">{L('Could not save. Please try again.', '저장하지 못했어요. 다시 눌러 주세요.')}</p>}
      <Button disabled={!text.trim() || busy} onClick={submit}>{L('Next', '다음')}</Button>
    </Card>
  );
}
