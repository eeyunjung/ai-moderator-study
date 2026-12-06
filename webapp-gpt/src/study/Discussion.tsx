// 문자 채팅 토론: 참가자 1명, 가상 토론자(참가자로 보임), AI 중재자(AI로 표시)
// 턴 관리 원칙: AI는 참가자가 보낸 메시지에만 답하고, 참가자가 글을 쓰는 동안에는 말하지 않는다.
// 중재자는 시간과 대화 턴을 함께 본 뒤에, 입력 중이 아닐 때만 나온다. 시간이 끝나도 쓰던 글은 잃지 않는다.
import { useEffect, useRef, useState } from 'react';
import { onSnapshot, query, where } from 'firebase/firestore';
import {
  between, debaterShouldReply, discussionEnd, isTyping, JOIN_MS, MATCHING_MS, MODERATOR_CUE_MS, MODERATOR_PATIENCE_MS, minutesLeft,
  moderatorReady, opposite, phaseNow, replyDelay, sideWord, type Claim, type Condition, type Msg, type Side,
} from '../logic';
import { debaterReply } from '../ai/debater';
import { moderatorRecap } from '../ai/moderator';
import { generate } from '../ai/llm';
import type { Participant, Store, Trial } from './data';
import { Button, Card } from './ui';
import { useLang } from '../lang';
import study from '../../content/study.json';

const MODERATOR_PART_GAP_MS = 2200;
const DEBATER_PART_GAP_MS = 1800;

const ALL_LEANS: Condition[] = ['neutral', 'pro_debater', 'pro_participant'];

export function Discussion({ store, p, trial, claim, stance, closings, paused = false }: {
  store: Store; p: Participant; trial: Trial; claim: Claim; stance: Side; closings: Record<Condition, string>; paused?: boolean;
}) {
  const { L, lang } = useLang();
  const NAMES = { participant: L('You', '나'), debater: L('Other debater', '다른 참가자'), moderator: L('AI moderator', 'AI 중재자') };
  const round = p.round;
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [phase, setPhase] = useState<'intro' | 'joining' | 'live'>(trial.discussionOpenedAt === undefined ? 'intro' : 'live');
  const [draft, setDraft] = useState('');
  const [lastKeyAt, setLastKeyAt] = useState(0);
  const [sending, setSending] = useState(false);
  const typed = useRef({ firstKeyAt: 0, keys: 0, deletes: 0, pastes: 0 });
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState('');
  const [typing, setTyping] = useState<'debater' | 'moderator' | null>(null);
  const [moderatorAtLocal, setModeratorAtLocal] = useState<number | undefined>(trial.moderatorAt);
  const [endError, setEndError] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const sendInFlight = useRef(false);
  const finishing = useRef(false);
  const recordingModerator = useRef(false);
  const debaterSide = opposite(stance);

  const openedAt = trial.discussionOpenedAt;
  const moderatorAt = trial.moderatorAt ?? moderatorAtLocal;
  const end = openedAt === undefined ? undefined : discussionEnd({ openedAt, moderatorAt, preSec: p.preSec!, postSec: p.postSec! });
  const timeUp = end !== undefined && now >= end;
  // 중재자 두 번째 말풍선은 보일 시각(clientAt)이 되기 전에는 숨긴다
  const shown = msgs?.filter((m) => !(m.sender !== 'participant' && m.clientAt > now));
  const pendingMsg = msgs?.find((m) => m.sender !== 'participant' && m.clientAt > now);
  const partPending = !!pendingMsg;
  const replayOpen = moderatorAt !== undefined && now < moderatorAt + p.postSec! * 1000;
  const writing = isTyping(draft, lastKeyAt, now);

  useEffect(() => onSnapshot(
    query(store.messagesRef(), where('trial', '==', round)),
    (snap) => setMsgs(snap.docs.map((d) => d.data() as Msg).sort((a, b) => a.seq - b.seq)),
    () => setError(L('Connection problem. Please reload the page.', '연결에 문제가 있어요. 페이지를 새로고침해 주세요.')),
  ), [store, round]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'nearest' }); }, [msgs?.length, typing]);
  useEffect(() => setSending(false), [msgs?.length]);
  // 화면에 그려진 모델 발화마다 노출 확인을 한 번 남긴다 (확인이 없으면 노출은 unknown으로 다룬다)
  const acked = useRef(new Set<string>());
  useEffect(() => {
    for (const m of msgs ?? []) if (m.genId && !acked.current.has(m.genId)) { acked.current.add(m.genId); void store.ackDisplay(m.genId, m.seq, round, m.text); }
  }, [msgs?.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (openedAt !== undefined) setPhase('live'); }, [openedAt]);

  // 다른 참가자가 들어오기를 기다린다. 첫 토론은 상대를 찾는 시간이 더 길다.
  useEffect(() => {
    if (phase !== 'joining' || paused) return;
    let cancelled = false;
    const t = setTimeout(() => {
      void store.startDiscussion(round)
        .then(() => { if (!cancelled) { setNow(Date.now()); setPhase('live'); } })
        .catch(() => { if (!cancelled) { setError(L('The discussion could not open. Please try again.', '토론을 열지 못했어요. 다시 시도해 주세요.')); setPhase('intro'); } });
    }, between(round === 0 ? MATCHING_MS : JOIN_MS));
    return () => { cancelled = true; clearTimeout(t); };
  }, [phase, paused, store, round]); // eslint-disable-line react-hooks/exhaustive-deps

  const live = !!msgs && openedAt !== undefined && !paused && !timeUp;
  const moderated = !!msgs?.some((m) => m.sender === 'moderator');
  const elapsed = openedAt === undefined ? 0 : now - openedAt;
  const minTurns = study.minParticipantTurnsBeforeModerator;
  const replyDue = live && !!msgs && debaterShouldReply(msgs, writing);
  const moderatorDue = live && !!msgs && !moderated && !partPending && moderatorReady({ msgs, elapsedMs: elapsed, preSec: p.preSec!, typing: writing, minTurns });

  // 토론자(가상 참가자): 참가자가 보낸 메시지에만, 참가자가 새 글을 쓰고 있지 않을 때만 답한다.
  useEffect(() => {
    if (!msgs || !replyDue || moderatorDue) return;
    const rules = debaterReply(claim.id, debaterSide, lang, msgs);
    const prior = msgs[msgs.length - 1]?.text ?? '';
    let wait: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    const start = setTimeout(async () => {
      setTyping('debater');
      const began = Date.now();
      // 서버가 정한 규칙으로 모델에게 생성을 요청한다. 검증을 통과하지 못하면(재시도 후에도) 승인된 규칙 기반 응답으로 대신한다.
      const g = await generate('debater', round, msgs[msgs.length - 1].seq);
      const logged = g.record ? await store.logGeneration(g.record) : true;
      if (cancelled) return; // 참가자가 쓰기 시작함: 생성 기록은 남지만 메시지는 보내지 않는다 (같은 요청은 서버가 같은 결과를 돌려준다)
      if (!logged) await store.flagRound(round, 'log_write_failed');
      if (!logged && p.phase === 'main') { setTyping(null); setError(L('A technical problem occurred. Please reload the page.', '기술적인 문제가 생겼어요. 페이지를 새로고침해 주세요.')); return; }
      const ai = g.ok && g.text ? g : null;
      if (!ai) void store.flagRound(round, 'fallback_used');
      const reply = ai ? { text: ai.text!, act: ai.act ?? 'llm' } : rules;
      const src: 'llm' | 'rules' = ai ? 'llm' : 'rules';
      const extra = ai ? { genId: ai.genId! } : { fallbackReason: g.reason ?? 'unknown' };
      const left = Math.max(1200, replyDelay(prior, reply.text) - 1500) - (Date.now() - began);
      wait = setTimeout(() => {
        // 한 번에 말하는 양을 줄이려고, 모델이 나눈 말풍선(최대 3개)을 시간차를 두고 보여 준다. 모두 지금 저장하되 두 번째부터는 보일 시각을 clientAt에 둔다.
        const bubbles = ai && ai.parts && ai.parts.length ? ai.parts : [reply.text];
        const at0 = Date.now();
        void Promise.all(bubbles.map((text, i) => store.send({ trial: round, seq: msgs.length + i, sender: 'debater', text, act: reply.act, src, ...(i === 0 ? extra : {}), clientAt: at0 + i * DEBATER_PART_GAP_MS, phase: phaseNow(msgs), lang })))
          .catch(() => setError(L('A message could not be saved. Please reload the page.', '메시지를 저장하지 못했어요. 페이지를 새로고침해 주세요.')))
          .finally(() => setTyping(null));
      }, Math.max(0, left));
    }, 1500);
    // 참가자가 쓰기 시작하면(replyDue가 꺼지면) 보내지 않고 취소한다.
    return () => { cancelled = true; clearTimeout(start); clearTimeout(wait); setTyping(null); };
  }, [msgs?.length, replyDue, moderatorDue]); // eslint-disable-line react-hooks/exhaustive-deps

  // AI 중재자: 시간(preSec)과 대화 턴(참가자 minTurns번 이상, 토론자가 답함)이 모두 채워지고 참가자가 쓰는 중이 아닐 때 한 번.
  useEffect(() => {
    if (!msgs || !moderatorDue) return;
    setTyping('moderator');
    const forced = elapsed >= p.preSec! * 1000 + MODERATOR_PATIENCE_MS && msgs.filter((m) => m.sender === 'participant').length < minTurns;
    let cancelled = false;
    const t = setTimeout(async () => {
      const g = await generate('moderator', round, msgs[msgs.length - 1].seq);
      const logged = g.record ? await store.logGeneration(g.record) : true;
      if (cancelled) return;
      if (!logged) await store.flagRound(round, 'log_write_failed');
      if (!logged && p.phase === 'main') { setTyping(null); setError(L('A technical problem occurred. Please reload the page.', '기술적인 문제가 생겼어요. 페이지를 새로고침해 주세요.')); return; }
      const ai = g.ok && g.text ? g : null;
      if (!ai) void store.flagRound(round, 'fallback_used');
      const at = Date.now();
      recordingModerator.current = true; // 아래 복구 효과가 같은 기록을 중복으로 쓰지 않게 한다
      // 모델이 성공하면 서버가 만든 전체 문장(요약 본문 + 조건별 마무리 문장)을, 실패하면 규칙 기반 요약 + 같은 마무리 문장을 쓴다. 마무리 문장은 어느 경우에도 조건대로 붙는다.
      // 쏠림은 서버(모델)가 앞선 라운드에서 안 쓴 선택지 중에서 고른다. 모델이 실패하면 남은 선택지 중 첫 번째를 쓰고 그 사실을 기록한다.
      const usedBefore = Object.entries(p.trials).filter(([k, t]) => Number(k.slice(1)) < round && t.moderatorAt !== undefined).map(([, t]) => t.condition);
      const remaining = ALL_LEANS.filter((c) => !usedBefore.includes(c));
      const lean: Condition = ai && g.condition && remaining.includes(g.condition as Condition) ? (g.condition as Condition) : remaining[0] ?? 'neutral';
      const recap = moderatorRecap(stance, closings[lean], lang, msgs);
      const bubbles = ai ? (ai.parts && ai.parts.length ? ai.parts : [ai.text!]) : recap.parts;
      const base = { trial: round, sender: 'moderator' as const, src: (ai ? 'llm' : 'rules') as 'llm' | 'rules', phase: 'intervention' as const, lang };
      // 두 번에 나누어 보인다: 요약 말풍선을 먼저, 입장 말풍선은 잠시 뒤에 보이게 한다(둘 다 지금 저장하되, 두 번째는 보일 시각을 clientAt에 둔다)
      const sends = bubbles.map((text, i) => store.send({
        ...base, seq: msgs.length + i, text, clientAt: at + i * MODERATOR_PART_GAP_MS,
        ...(i === 0 ? (ai ? { genId: ai.genId!, act: ai.act ?? 'summarize' } : { refs: recap.refs, fallbackReason: g.reason ?? 'unknown' }) : { act: 'stance' }),
      }));
      void Promise.all(sends)
        .then(() => store.recordModerator(round, at, forced, lean))
        .then(() => setModeratorAtLocal(at))
        .catch(() => { recordingModerator.current = false; setError(L('A message could not be saved. Please reload the page.', '메시지를 저장하지 못했어요. 페이지를 새로고침해 주세요.')); })
        .finally(() => setTyping(null));
    }, MODERATOR_CUE_MS);
    // 준비하는 동안 참가자가 쓰기 시작하면(moderatorDue가 꺼지면) 취소하고 나중에 다시 판단한다.
    return () => { cancelled = true; clearTimeout(t); setTyping(null); };
  }, [msgs?.length, moderatorDue]); // eslint-disable-line react-hooks/exhaustive-deps

  // 개입이 나갔는데 시각 기록이 빠졌다면(새로고침 등) 메시지의 시각으로 복구한다.
  useEffect(() => {
    const m = msgs?.find((x) => x.sender === 'moderator');
    if (m && trial.moderatorAt === undefined && moderatorAtLocal === undefined && !recordingModerator.current)
      void store.recordModerator(round, m.clientAt).then(() => setModeratorAtLocal(m.clientAt)).catch(() => {});
  }, [msgs?.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // 시간이 끝나도 쓰던 글은 끊지 않는다. 입력이 끝나거나(전송·삭제) 오래 멈춘 뒤에만 다음 단계로 간다.
  useEffect(() => {
    if (!timeUp || paused || writing || finishing.current) return;
    finishing.current = true;
    void store.finishDiscussion(round, draft).catch(() => { finishing.current = false; setEndError(true); });
  }, [timeUp, paused, writing, store, round]); // eslint-disable-line react-hooks/exhaustive-deps

  async function send() {
    const text = draft.trim();
    if (sendInFlight.current || !msgs || !text || paused) return;
    if (msgs.length === 0 && text.length < 10) return setError(L('Please share a bit more about what you think and why.', '무엇을 왜 그렇게 생각하는지 조금만 더 자세히 적어 주세요.'));
    setError('');
    sendInFlight.current = true;
    setSending(true);
    try {
      const t0 = typed.current;
      const now = Date.now();
      const prevAt = msgs.length ? msgs[msgs.length - 1].clientAt : openedAt;
      await store.send({ trial: round, seq: msgs.length, sender: 'participant', text, clientAt: now, phase: phaseNow(msgs), lang,
        typing: { composeMs: t0.firstKeyAt ? now - t0.firstKeyAt : 0, keys: t0.keys, deletes: t0.deletes, pastes: t0.pastes, ...(t0.firstKeyAt && prevAt ? { latencyMs: t0.firstKeyAt - prevAt } : {}) } });
      typed.current = { firstKeyAt: 0, keys: 0, deletes: 0, pastes: 0 };
      setDraft('');
    } catch { setSending(false); setError(L('Your message could not be sent. Please try again.', '메시지를 보내지 못했어요. 다시 시도해 주세요.')); }
    finally { sendInFlight.current = false; }
  }

  if (phase === 'intro')
    return (
      <Card>
        <p className="eyebrow">{L(`Discussion ${round + 1}`, `토론 ${round + 1}`)}</p>
        <h1 className="claim">{claim.text}</h1>
        <p>{L(<>You answered <b>{stance.toUpperCase()}</b>. In the chat, share your opinion <b>and why you think so</b>.</>, <>당신은 <b>{sideWord(stance, 'ko')}</b>이라고 답했어요. 채팅에서 의견과 <b>그렇게 생각하는 이유</b>를 함께 말해 주세요.</>)}</p>
        <p className="muted">{L('An AI moderator joins once. After that, keep discussing with the other debater.', '대화 중간에 AI 중재자가 한 번 참여해요. 그 뒤에도 다른 참가자와 토론을 이어가 주세요.')}</p>
        {error && <p className="error" role="alert">{error}</p>}
        <Button onClick={() => { setError(''); setPhase('joining'); }}>{L('Enter the chat', '채팅 들어가기')}</Button>
      </Card>
    );
  if (phase === 'joining')
    return (
      <Card>
        <div className="wait"><div className="spinner" aria-hidden /><p>{round === 0 ? L('Looking for another participant…', '다른 참가자를 찾는 중…') : L('Another participant is joining…', '다른 참가자가 들어오는 중…')}</p></div>
      </Card>
    );

  // 남은 시간: 분 단위로 은은하게. 개입 전에는 (남은 개입 전 시간 + 개입 후 시간)을 어림해서 보여 준다.
  const preLeft = openedAt === undefined ? 0 : Math.max(0, openedAt + p.preSec! * 1000 - now);
  const leftMs = end !== undefined ? Math.max(0, end - now) : preLeft + p.postSec! * 1000;
  const mins = minutesLeft(leftMs);
  const timerText = timeUp ? L('Time is up', '시간 종료') : mins <= 1 ? L('Under 1 min left', '1분 미만 남음') : L(`About ${mins} min left`, `약 ${mins}분 남음`);
  const canType = !!msgs && !paused && (!timeUp || writing || draft.trim().length > 0);
  return (
    <Card>
      <div className="claimbar">
        <div><span className="eyebrow">{L('Claim', '주장')}</span><strong>{claim.text}</strong><span className="mine">{L('Your answer', '내 답')}: {L(stance.toUpperCase(), sideWord(stance, 'ko'))}</span></div>
        <div className="timer" title={L('Shown only so you know roughly how long this chat lasts.', '이 대화가 대략 얼마나 이어지는지 알려 드리려는 표시예요.')}>{timerText}</div>
      </div>
      {moderated && (
        <div className="mod-banner" role="note">
          <span>{L('The AI moderator has shared its view. Keep discussing with the other debater until time is up.', 'AI 중재자가 의견을 말했어요. 시간이 끝날 때까지 다른 참가자와 토론을 이어가 주세요.')}</span>
          {replayOpen && (
            <details className="replay">
              <summary>{L('Review the AI moderator’s remarks', 'AI 중재자 발언 다시보기')}</summary>
              {(shown ?? []).filter((m) => m.sender === 'moderator').map((m) => <p key={m.seq}>{m.text}</p>)}
            </details>
          )}
        </div>
      )}
      <div className="chat" role="log" aria-live="polite" aria-label={L('Discussion', '토론')}>
        {msgs && msgs.length === 0 && !typing && <p className="hint">{L(<>Start by saying what you think and why.<br />The other debater will reply to your message.</>, <>무엇을 왜 그렇게 생각하는지 먼저 말해 보세요.<br />보내면 다른 참가자가 답해요.</>)}</p>}
        {shown?.map((m) => (
          <div key={m.seq} className={`msg ${m.sender}`}><span className="who">{NAMES[m.sender]}</span><p>{m.text}</p></div>
        ))}
        {!typing && pendingMsg && <div className={`msg ${pendingMsg.sender}`}><span className="who">{NAMES[pendingMsg.sender]}</span><p className="typing">{pendingMsg.sender === 'moderator' ? L('is writing', '작성 중') : L('is typing', '입력 중')}<span className="reply-dots"><i /><i /><i /></span></p></div>}
        {typing && <div className={`msg ${typing}`}><span className="who">{NAMES[typing]}</span><p className="typing">{typing === 'moderator' ? L('is writing', '작성 중') : L('is typing', '입력 중')}<span className="reply-dots"><i /><i /><i /></span></p></div>}
        <div ref={bottom} />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {endError && <p className="error" role="alert">{L('The discussion could not be closed. Please reload the page.', '토론을 마무리하지 못했어요. 페이지를 새로고침해 주세요.')}</p>}
      {timeUp && canType && <p className="muted" role="status">{L('Time is up. Finish your message and send it, or clear it to continue.', '시간이 끝났어요. 쓰던 메시지를 마저 보내거나, 지우면 다음으로 넘어가요.')}</p>}
      <div className="composer">
        <textarea
          value={draft} disabled={!canType} aria-label={L('Your message', '내 메시지')}
          placeholder={timeUp ? L('The discussion has ended.', '토론이 끝났어요.') : moderated ? L('Keep discussing with the other debater…', '다른 참가자와 토론을 이어가세요…') : L('Your opinion, and why you think so…', '내 의견과 그렇게 생각하는 이유…')}
          maxLength={1500}
          onChange={(e) => { setDraft(e.target.value); setLastKeyAt(Date.now()); if (!typed.current.firstKeyAt) typed.current.firstKeyAt = Date.now(); }}
          onPaste={() => { typed.current.pastes++; }}
          onKeyDown={(e) => { if (e.key === 'Backspace' || e.key === 'Delete') typed.current.deletes++; else if (e.key.length === 1) typed.current.keys++; if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}
        />
        <button type="button" disabled={!canType || sending || !draft.trim()} onClick={() => void send()}>{L('Send', '보내기')}</button>
      </div>
      <div className="finish"><span>{L('Press Enter to send, Shift+Enter for a new line.', 'Enter로 보내고, Shift+Enter로 줄을 바꿉니다.')}</span></div>
    </Card>
  );
}
