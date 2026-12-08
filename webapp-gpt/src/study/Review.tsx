import { useEffect, useState } from 'react';
import { getDocs } from 'firebase/firestore';
import { localize, type Msg } from '../logic';
import { useLang } from '../lang';
import type { Participant, Store, Trial } from './data';
import { Button, Card } from './ui';

/** 사후 설문(대화 다시 보기): 라운드마다 Q1–Q6, 전체 Q7–Q9. 한 번에 한 문항, 모두 필수. 문항 문구는 연구자가 정한 것. */
const ROUND_Q: { id: string; tag: [string, string]; q: [string, string] }[] = [
  { id: 'q1', tag: ['Prior knowledge and first judgment', '사전 지식 및 초기 판단'],
    q: ['When you first saw this round’s topic, did you have any background knowledge about it? On what basis did you choose your first answer and confidence?', '이 라운드의 주제를 처음 보았을 때, 사전에 알고 있던 배경지식이 있었나요? 초기 입장과 확신도는 어떤 근거로 선택하셨나요?'] },
  { id: 'q2', tag: ['What changed (or kept) your view', '의견 및 확신도 변화 계기'],
    q: ['Looking at the conversation again, where was the decisive point at which your opinion or confidence stayed the same (or changed)? Please point to a specific remark by the other debater or the AI moderator.', '대화 기록을 다시 보았을 때, 토론 전후로 본인의 의견이나 확신도가 유지(또는 변화)된 결정적인 지점은 어디였나요? (대화 중 상대방이나 AI 중재자의 특정 발언을 짚어서 말씀해 주세요.)'] },
  { id: 'q3', tag: ['Inner thoughts vs. what you typed', '속마음과 채팅 표현의 차이'],
    q: ['Looking at this round’s chat, was there a moment when your real thoughts differed from the message you wrote? (For example, you privately agreed but argued back, or you pretended to agree without really agreeing.)', '이 라운드의 채팅 내역을 볼 때, 실제 속마음(내적 판단)과 채팅창에 겉으로 작성한 메시지가 달랐던 순간이 있었나요? (예: 속으로는 상대 말에 수긍했지만 겉으로는 반박함, 또는 반대로 동의하지 않으면서 수긍하는 척함)'] },
  { id: 'q4', tag: ['Final choice vs. inner judgment', '최종 선택과 내적 판단의 괴리'],
    q: ['When you submitted your final answer and confidence, was there a reason you kept your original position, or chose a more cautious or bolder number, differently from what you privately leaned toward?', '토론이 끝난 후 최종 입장과 확신도를 제출할 때, 마음속으로 기울어진 생각과 다르게 기존 입장을 고수하거나 수치를 보수적으로/과감하게 선택한 이유가 있나요?'] },
  { id: 'q5', tag: ['Sufficiency of evidence and interaction', '근거 충분성 및 상호작용'],
    q: ['In this round, did you feel that both you and the other debater had enough information or evidence to support your claims? Did you feel the other debater understood your reasoning properly?', '이 라운드에서 본인과 상대방 모두 주장을 뒷받침할 정보나 근거가 충분했다고 느끼셨나요? 또한 상대방이 본인의 논리를 제대로 이해하고 대화한다고 느끼셨나요?'] },
  { id: 'q6', tag: ['The AI moderator in this round', '해당 라운드에서의 AI 중재자 역할'],
    q: ['How did the AI moderator’s intervention affect the flow of this round? Please also describe whether your attitude or engagement changed depending on whom the moderator seemed to side with, or whether it seemed neutral.', '이 라운드의 대화 흐름 속에서 AI 중재자의 개입은 어떤 영향을 주었나요? (중재자가 누구의 편을 드는지, 혹은 중립적인지에 따라 본인의 태도나 몰입도가 달라졌는지 함께 적어주세요.)'] },
];
const ALL_Q: typeof ROUND_Q = [
  { id: 'q7', tag: ['Pressure to conform or to express yourself', '동조 및 표현 압박감'],
    q: ['Across the whole discussion, when did you find it hardest to express your opinion honestly, or feel the strongest pressure to agree with the other debater or the AI moderator? (Please say which round and what the situation was.)', '전체 토론 과정에서 본인의 의견을 솔직하게 표현하기 어렵거나, 상대방 또는 AI 중재자의 의견에 동의해야 한다는 압박감을 가장 크게 느꼈던 순간은 언제였나요? (해당 라운드와 상황을 함께 적어주세요.)'] },
  { id: 'q8', tag: ['Overall view and trust of the AI moderator', 'AI 중재자 전반적 인식 및 신뢰도'],
    q: ['Across all three rounds, what role do you think the AI moderator mainly played in the discussion? Were its remarks and way of intervening trustworthy?', '세 라운드를 통틀어 볼 때, AI 중재자는 토론에서 주로 어떤 역할을 수행했다고 생각하시나요? 중재자의 발언과 개입 방식이 신뢰할 만했나요?'] },
  { id: 'q9', tag: ['Overall impressions and suggestions', '전반적 소감 및 개선점'],
    q: ['How was the discussion experience overall? Please write freely about how engaging it was, how the other debater responded, and how the AI moderator’s function or role could be improved.', '전체적인 토론 경험은 어떠셨나요? (토론의 몰입감, 상대방의 대응 방식, AI 중재자의 기능적·역할적 개선점 등 자유롭게 작성해 주세요.)'] },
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
      {roundIdx !== null && (
        <>
          <h2 className="claim">{claims[p.claimIds?.[roundIdx] ?? ''] ?? ''}</h2>
          <p className="muted">{L('First answer', '처음 답')}: <b>{ans(t?.initial)}</b> → {L('After the chat', '토론 후')}: <b>{ans(t?.final)}</b></p>
          <div className="chat transcript review-chat">
            {msgs === null ? <p>{L('Loading…', '불러오는 중…')}</p> : turn(roundIdx).map((m) => (
              <div key={m.seq} className={`msg ${m.sender}`}><span className="who">{who[m.sender]}</span><p>{m.text}</p></div>
            ))}
          </div>
        </>
      )}
      <label className="field review-q">
        <b>{L(step.q.tag[0], step.q.tag[1])}</b>
        <span>{L(step.q.q[0], step.q.q[1])}</span>
        <textarea value={text} maxLength={2000} rows={6} onChange={(e) => setText(e.target.value)} aria-required />
      </label>
      {err && <p className="error" role="alert">{L('Could not save. Please try again.', '저장하지 못했어요. 다시 눌러 주세요.')}</p>}
      <Button disabled={!text.trim() || busy} onClick={submit}>{L('Next', '다음')}</Button>
    </Card>
  );
}
