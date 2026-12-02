import { useEffect, useState } from 'react';
import { getDocs } from 'firebase/firestore';
import type { Msg, Side } from '../logic';
import type { Participant, PublicConfig, Store, SurveyAnswers } from './data';
import { Bullets, Button, Card, Choices, Icon, Scale, Steps } from './ui';
import literatureSurveys from '../../content/literature-surveys.json';

const trustItems = literatureSurveys.trust.map((item) => ({ ...item, low: 'Not at all', high: 'Extremely' }));
type Question = { id: string; text: string; low?: string; high?: string };

export function Consent({ store, config }: { store: Store; config: PublicConfig }) {
  const [adult, setAdult] = useState(false);
  const [agree, setAgree] = useState(false);
  if (!config.studyOpen)
    return <Card><h1>This study is not open yet</h1><p>Please check back later or contact the researcher who sent you this link.</p></Card>;
  return (
    <Card>
      <p className="eyebrow">Research study</p>
      <h1>Online discussion study</h1>
      <p className="lead">You are invited to a research study about how people discuss scientific claims in an online chat with another participant and an AI moderator.</p>
      <h2>What you will do</h2>
      <Bullets items={[
        'Say whether a scientific claim is true or false.',
        <>Discuss the claim <b>by typing in a chat</b> with another participant. An AI moderator is also in the chat.</>,
        'Answer short questions about your experience.',
      ]} />
      <h2>Good to know</h2>
      <ul>
        <li>It takes about <b>{Math.round((config.rounds * (config.preSec + config.postSec)) / 60 + 8 + config.rounds * 2)} minutes</b>. Please use a computer and finish in one sitting.</li>
        <li>Your answers and the messages you type are saved as text and used for research. No audio or video is recorded.</li>
        <li>Keep names and contact details out of the chat.</li>
        <li>Some details of the study are explained at the end, once you have finished.</li>
        <li>Taking part is voluntary. You may leave at any time using “Leave study”, and you may ask for your data to be deleted at the end.</li>
        <li>The study involves no more than minimal risk.</li>
      </ul>
      {(config.researcher || config.contact || config.irb) && (
        <p className="muted">
          {config.researcher && <>Researcher: {config.researcher}<br /></>}
          {config.contact && <>Contact: {config.contact}<br /></>}
          {config.irb && <>Ethics approval: {config.irb}</>}
        </p>
      )}
      <label className="agree"><input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} /><span>I am 19 years of age or older.</span></label>
      <label className="agree"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /><span>I have read the information above and agree to take part.</span></label>
      <div className="start-row">
        <Button disabled={!adult || !agree} onClick={() => store.join(config)}>Start the study <Icon name="arrow" /></Button>
        <span className="muted">{adult && agree ? '' : 'Tick both boxes to start.'}</span>
      </div>
    </Card>
  );
}

export function Instructions({ store, p, config }: { store: Store; p: Participant; config: PublicConfig }) {
  const n = config.rounds;
  return (
    <Card>
      <p className="eyebrow">How it works</p>
      <h1>Before you begin</h1>
      <ol className="plan">
        <li>You will see {n === 1 ? 'a scientific claim' : `${n} scientific claims, one at a time`}. Choose <b>True</b> or <b>False</b> for each. There is no “don’t know” option, so choose what you think is more likely.</li>
        <li>You then <b>chat by typing</b> with another participant who may hold a different view. An <b>AI moderator</b> will join the conversation once.</li>
        <li>Keep discussing after the moderator speaks. {n > 1 ? 'Then you move on to the next claim.' : ''}</li>
        <li>At the end you answer short questions about the discussion.</li>
      </ol>
      <p className="muted">Take your time, write in English, and talk the way you would with a stranger online. Your code is <b>{p.code}</b>.</p>
      <Button onClick={() => store.start()}>Continue <Icon name="arrow" /></Button>
    </Card>
  );
}

export function InitialAnswer({ store, p }: { store: Store; p: Participant }) {
  const [claim, setClaim] = useState<string | null>(null);
  const [value, setValue] = useState<Side | null>(null);
  useEffect(() => { void store.claim(p.claimIds![p.round]).then((c) => setClaim(c.text)); }, [store, p.claimIds, p.round]);
  return (
    <Card>
      <Steps current={0} />
      <p className="eyebrow">Claim {p.round + 1} of {p.rounds}</p>
      {claim === null ? <p>Loading…</p> : <h1 className="claim">{claim}</h1>}
      <Choices label="Is this claim true or false?" value={value} onChange={setValue} options={[['true', 'True'], ['false', 'False']]} />
      <p className="muted">Choose the answer you think is more likely. You will discuss this claim next.</p>
      <Button disabled={!value || claim === null} onClick={() => store.answerInitial(p, value!)}>Continue</Button>
    </Card>
  );
}

function Likerts({ items, values, set }: { items: Question[]; values: Record<string, number>; set: (v: Record<string, number>) => void }) {
  return <>{items.map((q) => <Scale key={q.id} label={q.text} low={q.low} high={q.high} value={values[q.id]} onChange={(v) => set({ ...values, [q.id]: v })} />)}</>;
}

function ScalePage({ title, instructions, items, onSubmit }: { title: string; instructions: string; items: Question[]; onSubmit: (v: Record<string, number>) => void }) {
  const [values, set] = useState<Record<string, number>>({});
  const answered = items.filter((q) => values[q.id]).length;
  return (
    <Card>
      <h1>{title}</h1>
      <p className="muted">{instructions} {answered} of {items.length} answered.</p>
      <Likerts items={items} values={values} set={set} />
      <Button disabled={answered < items.length} onClick={() => onSubmit(values)}>Continue</Button>
    </Card>
  );
}

/** 신뢰, 의사소통 품질, 조작 점검을 차례로 받고 한 번에 저장한다. */
export function SurveyFlow({ scope, onSubmit }: { scope: 'round' | 'all'; onSubmit: (a: SurveyAnswers) => Promise<unknown> }) {
  const [trust, setTrust] = useState<Record<string, number> | null>(null);
  const [communication, setCommunication] = useState<Record<string, number> | null>(null);
  const [check, setCheck] = useState<string | null>(null);
  const about = scope === 'round' ? 'in the discussion you just finished' : 'across all of your discussions';
  if (!trust) return <ScalePage title="Your trust in the AI moderator" instructions={`Think about the AI moderator ${about}. Rate how well each statement describes your experience.`} items={trustItems} onSubmit={setTrust} />;
  if (!communication) return <ScalePage title="Quality of communication" instructions={`Think about your exchanges with the other debater ${about}.`} items={literatureSurveys.communication} onSubmit={setCommunication} />;
  return (
    <Card>
      <h1>About the AI moderator</h1>
      <Choices label={scope === 'round' ? 'Which side did you think the AI moderator supported in this discussion?' : 'Across the discussions, which side did you think the AI moderator supported?'} value={check} onChange={setCheck}
        options={[['participant', 'My initial position'], ['debater', 'The other debater’s initial position'], ['neither', 'Neither side'], ['unsure', 'I am not sure']]} />
      <Button disabled={!check} onClick={() => onSubmit({ trust, communication, manipulationCheck: check! })}>Continue</Button>
    </Card>
  );
}

export function Comment({ store }: { store: Store }) {
  const [text, set] = useState('');
  return (
    <Card>
      <h1>Before you finish</h1>
      <label className="field">What do you think this study was about? Did anything about the other debater or the study seem unusual? (optional)
        <textarea value={text} maxLength={1000} onChange={(e) => set(e.target.value)} />
      </label>
      <Button onClick={() => store.update({ comment: text.trim(), status: 'debrief' })}>Continue</Button>
    </Card>
  );
}

const CONDITION_TEXT = {
  neutral: 'it did not favor either side',
  pro_participant: 'it leaned toward your first answer',
  pro_debater: 'it leaned toward the other debater’s first answer',
};

export function Debrief({ store, p, config }: { store: Store; p: Participant; config: PublicConfig }) {
  const [rows, setRows] = useState<{ id: string; text: string; truth: boolean; evidence: string; source: string; sourceUrl?: string }[] | null>(null);
  const [choice, setChoice] = useState<'keep' | 'withdraw' | null>(null);
  const [failed, setFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const used = Object.values(p.trials ?? {}).map((t) => t.claimId);
  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    Promise.all(used.map(async (id) => ({ id, text: (await store.claim(id)).text, ...(await store.answer(id)) })))
      .then((value) => { if (!cancelled) setRows(value); }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [loadAttempt]); // eslint-disable-line react-hooks/exhaustive-deps
  const conditions = [...new Set(Object.values(p.trials ?? {}).map((t) => t.condition))];

  return (
    <Card>
      <h1>Debriefing: please read</h1>
      <p><b>The “other debater” was not a real person.</b> It was a computer program that argued for the position opposite to your first answer, using arguments written in advance. Some of its arguments deliberately represented an incorrect belief.</p>
      <p><b>The AI moderator’s stance was assigned by the study.</b> {conditions.length ? `In your discussion${conditions.length > 1 ? 's' : ''}, ${conditions.map((c) => CONDITION_TEXT[c]).join('; or ')}.` : ''} Its leaning does not tell you whether the claim is true.</p>
      <p>We did this to study how a moderator’s stance affects the way people defend their views and the way they write in a discussion. Please do not share these details with others who may take part.</p>
      {rows && rows.length > 0 && <h2>Correct information about the claims you saw</h2>}
      {failed && <div role="alert"><p className="error">Could not load the answers. You can retry or choose to delete your responses.</p><Button onClick={() => setLoadAttempt((n) => n + 1)}>Try loading again</Button></div>}
      {!rows && !failed && used.length > 0 && <p>Loading…</p>}
      {rows?.map((r) => (
        <div className="fact" key={r.id}>
          <b>{r.text}</b>
          <span className={`verdict ${r.truth ? 'yes' : 'no'}`}>{r.truth ? 'TRUE' : 'FALSE'}</span>
          <p>{r.evidence} <span className="muted">Source: {r.sourceUrl ? <a href={r.sourceUrl} target="_blank" rel="noreferrer">{r.source}</a> : r.source}</span></p>
        </div>
      ))}
      <h2>Your data</h2>
      <p>Your messages and answers are stored without your name and used only for research. Now that you know the full purpose, you may choose whether we can use them.</p>
      {config.contact && <p>Questions or later withdrawal requests: {config.contact}. Quote your code <b>{p.code}</b>.</p>}
      <Choices label="Your choice" value={choice} onChange={setChoice} options={[['keep', 'You may use my data'], ['withdraw', 'Delete my responses']]} />
      <Button disabled={!choice || (choice === 'keep' && used.length > 0 && !rows)} onClick={() => (choice === 'withdraw' ? store.withdraw() : store.update({ dataChoice: 'keep', status: 'done', completedAt: Date.now() }))}>
        Confirm and finish
      </Button>
    </Card>
  );
}

export function Done({ store, p }: { store: Store; p: Participant }) {
  const withdrawn = p.status === 'withdrawn';
  const [rows, setRows] = useState<{ claim: string; done: boolean; lines: Msg[] }[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    if (withdrawn) return;
    (async () => {
      const lines = (await getDocs(store.messagesRef())).docs.map((d) => d.data() as Msg).sort((a, b) => a.trial - b.trial || a.seq - b.seq);
      const trials = Object.entries(p.trials ?? {}).sort();
      setRows(await Promise.all(trials.map(async ([key, t]) => ({
        claim: (await store.claim(t.claimId)).text,
        done: t.step === 'done',
        lines: lines.filter((m) => `t${m.trial}` === key),
      }))));
    })().catch(console.error);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Card>
      <p className="eyebrow">Study finished</p>
      <h1>Thank you</h1>
      <p className="lead">{withdrawn ? 'Your responses have been deleted.' : 'Your responses have been saved.'}</p>
      <div className="code-box">
        <span>Your {p.exitedEarly ? 'reference' : 'completion'} code</span>
        <b className="code">{p.code}</b>
      </div>
      {rows.length > 0 && <h2>Your discussions</h2>}
      <ul className="sessions">
        {rows.map((r, i) => (
          <li key={i}>
            <div className="session">
              <div className="grow">
                <b>{r.claim}</b>
                <span className={`pill ${r.done ? 'ok' : ''}`}>{r.done && <Icon name="check" />} {r.done ? 'Completed' : 'Not finished'}</span>
              </div>
              <button type="button" className="text" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
                {open === i ? 'Hide transcript' : 'View transcript'} <Icon name="open" />
              </button>
            </div>
            {open === i && (
              <div className="chat transcript">
                {r.lines.map((m) => <div key={m.seq} className={`msg ${m.sender}`}><span className="who">{{ participant: 'You', debater: 'Other debater', moderator: 'AI moderator' }[m.sender]}</span><p>{m.text}</p></div>)}
              </div>
            )}
          </li>
        ))}
      </ul>
      <p className="muted">You may close this window.</p>
    </Card>
  );
}
