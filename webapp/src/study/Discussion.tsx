// 문자 채팅 토론: 참가자 1명, 가상 토론자(참가자로 보임), AI 중재자(AI로 표시)
import { useEffect, useRef, useState } from 'react';
import { onSnapshot, query, where } from 'firebase/firestore';
import {
  between, discussionEnd, followUp, followUpIndex, idleOpenMs, JOIN_MS, MATCHING_MS, MODERATOR_CUE_MS, moderatorDue, moderatorMessage,
  nextBot, opening, opposite, phaseNow, replyDelay, type Claim, type Msg, type Side,
} from '../logic';
import type { Participant, Store, Trial } from './data';
import { Button, Card, Steps } from './ui';

const NAMES = { participant: 'You', debater: 'Other debater', moderator: 'AI moderator' };

export function Discussion({ store, p, trial, claim, stance, closing, paused = false }: {
  store: Store; p: Participant; trial: Trial; claim: Claim; stance: Side; closing: string; paused?: boolean;
}) {
  const round = p.round;
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [phase, setPhase] = useState<'intro' | 'joining' | 'live'>(trial.discussionOpenedAt === undefined ? 'intro' : 'live');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState('');
  const [typing, setTyping] = useState<'debater' | 'moderator' | null>(null);
  const [moderatorAtLocal, setModeratorAtLocal] = useState<number | undefined>(trial.moderatorAt);
  const [endError, setEndError] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const sendInFlight = useRef(false);
  const debaterSide = opposite(stance);

  const openedAt = trial.discussionOpenedAt;
  const clock = openedAt === undefined ? undefined
    : { openedAt, moderatorAt: trial.moderatorAt ?? moderatorAtLocal, preSec: p.preSec!, postSec: p.postSec! };
  const end = clock && discussionEnd(clock);
  const timeUp = end !== undefined && now >= end;
  const due = clock !== undefined && now >= moderatorDue(clock);
  const idle = clock !== undefined && now >= clock.openedAt + idleOpenMs(p.preSec!);

  useEffect(() => onSnapshot(
    query(store.messagesRef(), where('trial', '==', round)),
    (snap) => setMsgs(snap.docs.map((d) => d.data() as Msg).sort((a, b) => a.seq - b.seq)),
    () => setError('Connection problem. Please reload the page.'),
  ), [store, round]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'nearest' }); }, [msgs?.length, typing]);
  useEffect(() => setSending(false), [msgs?.length]);
  useEffect(() => { if (openedAt !== undefined) setPhase('live'); }, [openedAt]);

  // 다른 참가자가 들어오기를 기다린다. 첫 토론은 상대를 찾는 시간이 더 길다.
  useEffect(() => {
    if (phase !== 'joining' || paused) return;
    let cancelled = false;
    const t = setTimeout(() => {
      void store.startDiscussion(round)
        .then(() => { if (!cancelled) { setNow(Date.now()); setPhase('live'); } })
        .catch(() => { if (!cancelled) { setError('The discussion could not open. Please try again.'); setPhase('intro'); } });
    }, between(round === 0 ? MATCHING_MS : JOIN_MS));
    return () => { cancelled = true; clearTimeout(t); };
  }, [phase, paused, store, round]);

  const live = !!msgs && !!clock && !paused && !timeUp;
  const moderated = !!msgs?.some((m) => m.sender === 'moderator');
  const hasDebater = !!msgs?.some((m) => m.sender === 'debater');
  const reply = live && !!msgs ? nextBot(msgs) : null;
  const opensByIdle = live && msgs!.length === 0 && idle;
  const moderatorTurn = live && !moderated && due && hasDebater;
  const opensForModerator = live && !moderated && due && !hasDebater && msgs!.length === 0;

  // 토론자(가상 참가자)의 발화. 어떤 조건에서도 같은 전략을 쓴다.
  useEffect(() => {
    if (!msgs || moderatorTurn || (!reply && !opensByIdle && !opensForModerator)) return;
    const script = claim.sides[debaterSide];
    const text = !hasDebater ? opening(script, debaterSide) : followUp(script, followUpIndex(msgs));
    const prior = msgs[msgs.length - 1]?.text ?? '';
    let wait: ReturnType<typeof setTimeout> | undefined;
    const start = setTimeout(() => {
      setTyping('debater');
      wait = setTimeout(() => {
        void store.send({ trial: round, seq: msgs.length, sender: 'debater', text, clientAt: Date.now(), phase: phaseNow(msgs) })
          .catch(() => setError('A message could not be saved. Please reload the page.'))
          .finally(() => setTyping(null));
      }, Math.max(1200, replyDelay(prior, text) - 1500));
    }, 1500);
    return () => { clearTimeout(start); clearTimeout(wait); setTyping(null); };
  }, [msgs?.length, reply, opensByIdle, opensForModerator, moderatorTurn, paused, timeUp]); // eslint-disable-line react-hooks/exhaustive-deps

  // AI 중재자 개입: 예정 시각에 한 번. 지지 방향 문장 외에는 모든 조건에서 같다.
  useEffect(() => {
    if (!msgs || !moderatorTurn) return;
    setTyping('moderator');
    const t = setTimeout(() => {
      const at = Date.now();
      void store.send({ trial: round, seq: msgs.length, sender: 'moderator', text: moderatorMessage(claim, stance, closing), clientAt: at, phase: 'intervention' })
        .then(() => store.recordModerator(round, at))
        .then(() => setModeratorAtLocal(at))
        .catch(() => setError('A message could not be saved. Please reload the page.'))
        .finally(() => setTyping(null));
    }, MODERATOR_CUE_MS);
    return () => { clearTimeout(t); setTyping(null); };
  }, [msgs?.length, moderatorTurn]); // eslint-disable-line react-hooks/exhaustive-deps

  // 개입이 나갔는데 시각 기록이 빠졌다면(새로고침 등) 메시지의 시각으로 복구한다.
  useEffect(() => {
    const m = msgs?.find((x) => x.sender === 'moderator');
    if (m && trial.moderatorAt === undefined && moderatorAtLocal === undefined)
      void store.recordModerator(round, m.clientAt).then(() => setModeratorAtLocal(m.clientAt)).catch(() => {});
  }, [msgs?.length]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!timeUp || paused) return;
    void store.finishDiscussion(round).catch(() => setEndError(true));
  }, [timeUp, paused, store, round]);

  async function send() {
    const text = draft.trim();
    if (sendInFlight.current || !msgs || !text || timeUp || paused) return;
    if (msgs.length === 0 && text.length < 10) return setError('Please share a bit more about what you think and why.');
    setError('');
    setDraft('');
    sendInFlight.current = true;
    setSending(true);
    try { await store.send({ trial: round, seq: msgs.length, sender: 'participant', text, clientAt: Date.now(), phase: phaseNow(msgs) }); }
    catch { setDraft(text); setSending(false); setError('Your message could not be sent. Please try again.'); }
    finally { sendInFlight.current = false; }
  }

  if (phase === 'intro')
    return (
      <Card>
        <Steps current={1} />
        <p className="eyebrow">Discussion {round + 1}</p>
        <h1 className="claim">{claim.text}</h1>
        <p>You answered <b>{stance.toUpperCase()}</b>. Now discuss this claim with another participant. An AI moderator is also in the chat. Type your messages as you would in any online chat.</p>
        {error && <p className="error" role="alert">{error}</p>}
        <Button onClick={() => { setError(''); setPhase('joining'); }}>Enter the chat</Button>
      </Card>
    );
  if (phase === 'joining')
    return (
      <Card>
        <Steps current={1} />
        <div className="wait"><div className="spinner" aria-hidden /><p>{round === 0 ? 'Looking for another participant…' : 'Another participant is joining…'}</p></div>
      </Card>
    );

  const left = end === undefined ? undefined : Math.max(0, Math.ceil((end - now) / 1000));
  const canType = live;
  return (
    <Card tone="shared">
      <div className="claimbar">
        <div><span className="eyebrow">Claim</span><strong>{claim.text}</strong><span className="mine">Your answer: {stance.toUpperCase()}</span></div>
        <div className="timer">{left === undefined ? '' : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`}</div>
      </div>
      <div className="chat" role="log" aria-live="polite" aria-label="Discussion">
        {msgs && msgs.length === 0 && !typing && <p className="hint">The other debater is in the chat. Start by saying what you think and why.</p>}
        {msgs?.map((m) => (
          <div key={m.seq} className={`msg ${m.sender}`}><span className="who">{NAMES[m.sender]}</span><p>{m.text}</p></div>
        ))}
        {typing && <div className={`msg ${typing}`}><span className="who">{NAMES[typing]}</span><p className="typing">{typing === 'moderator' ? 'is writing' : 'is typing'}<span className="reply-dots"><i /><i /><i /></span></p></div>}
        <div ref={bottom} />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {endError && <p className="error" role="alert">The discussion could not be closed. Please reload the page.</p>}
      <div className="composer">
        <textarea
          value={draft} disabled={!canType} placeholder={timeUp ? 'The discussion has ended.' : 'Type your message…'} aria-label="Your message" maxLength={1500}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}
        />
        <button type="button" disabled={!canType || sending || !draft.trim()} onClick={() => void send()}>Send</button>
      </div>
      <div className="finish"><span>Press Enter to send, Shift+Enter for a new line.</span><span>{timeUp ? 'Saving…' : ''}</span></div>
    </Card>
  );
}
