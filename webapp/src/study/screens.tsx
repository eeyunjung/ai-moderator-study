import { useEffect, useId, useState } from 'react';
import { getDocs } from 'firebase/firestore';
import { localize, type Lang, type Msg, type Side } from '../logic';
import { useLang } from '../lang';
import type { Demographics, Participant, PublicConfig, Store, SurveyAnswers } from './data';
import { Bullets, Button, Card, Choices, ConfidencePicker, Icon, Pill, Scale, Steps } from './ui';
import measures from '../../content/measures.json';

type Item = { id: string; text: string; textKo?: string; reverse?: boolean; dimension?: string };
const claimText = (c: Awaited<ReturnType<Store['claim']>>, lang: Lang) => localize(c, lang).text;

export function Consent({ store, config }: { store: Store; config: PublicConfig }) {
  const { L, lang } = useLang();
  const [adult, setAdult] = useState(false);
  const [agree, setAgree] = useState(false);
  if (!config.studyOpen)
    return <Card><h1>{L('This study is not open yet', '아직 모집 중이 아닙니다')}</h1><p>{L('Please check back later or contact the researcher who sent you this link.', '나중에 다시 확인하시거나, 이 링크를 보낸 연구자에게 문의해 주세요.')}</p></Card>;
  const minutes = Math.round((config.rounds * (config.preSec + config.postSec)) / 60 + 8 + config.rounds * 3);
  return (
    <Card>
      <p className="eyebrow">{L('Research study', '연구 참여')}</p>
      <h1>{L('Online discussion study', '온라인 토론 연구')}</h1>
      <p className="lead">{L('You are invited to a research study about how people discuss scientific claims in an online chat with another participant and an AI moderator.', '다른 참가자 및 AI 중재자와 온라인 채팅으로 과학적 주장을 토론하는 방식에 관한 연구에 초대합니다.')}</p>
      <h2>{L('What you will do', '진행 내용')}</h2>
      <Bullets items={[
        L('Say whether a scientific claim is true or false, and how sure you are.', '과학적 주장이 참인지 거짓인지, 얼마나 확신하는지 답합니다.'),
        L(<>Discuss the claim <b>by typing in a chat</b> with another participant. An AI moderator is also in the chat.</>, <>다른 참가자와 <b>채팅으로 글을 입력해</b> 그 주장을 토론합니다. 채팅에는 AI 중재자도 있습니다.</>),
        L('Answer short questions about your experience.', '경험에 관한 짧은 질문에 답합니다.'),
      ]} />
      <h2>{L('Good to know', '알아두세요')}</h2>
      <ul>
        <li>{L(<>It takes about <b>{minutes} minutes</b>. Please use a computer and finish in one sitting.</>, <>약 <b>{minutes}분</b>이 걸립니다. 컴퓨터로 한 번에 끝까지 진행해 주세요.</>)}</li>
        <li>{L('Your answers and the messages you type are saved as text and used for research. No audio or video is recorded.', '답변과 입력한 메시지는 텍스트로 저장되어 연구에 사용됩니다. 음성이나 영상은 녹음·녹화하지 않습니다.')}</li>
        <li>{L('Keep names and contact details out of the chat.', '채팅에 이름이나 연락처를 쓰지 마세요.')}</li>
        <li>{L('Some details of the study are explained at the end, once you have finished.', '연구의 일부 내용은 모두 끝난 뒤에 설명해 드립니다.')}</li>
        <li>{L('Taking part is voluntary. You may leave at any time using “Leave study”, and you may ask for your data to be deleted at the end.', '참여는 자발적입니다. 언제든 “연구 나가기”로 그만둘 수 있고, 끝난 뒤 데이터 삭제를 요청할 수 있습니다.')}</li>
        <li>{L('The study involves no more than minimal risk.', '이 연구의 위험은 최소 수준을 넘지 않습니다.')}</li>
      </ul>
      {(config.researcher || config.contact || config.irb) && (
        <p className="muted">
          {config.researcher && <>{L('Researcher', '연구자')}: {config.researcher}<br /></>}
          {config.contact && <>{L('Contact', '연락처')}: {config.contact}<br /></>}
          {config.irb && <>{L('Ethics approval', '연구윤리 승인')}: {config.irb}</>}
        </p>
      )}
      <label className="agree"><input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} /><span>{L('I am 19 years of age or older.', '저는 만 19세 이상입니다.')}</span></label>
      <label className="agree"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /><span>{L('I have read the information above and agree to take part.', '위 내용을 읽었고 참여에 동의합니다.')}</span></label>
      <div className="start-row">
        <Button disabled={!adult || !agree} onClick={() => store.join(config, lang)}>{L('Start the study', '연구 시작')} <Icon name="arrow" /></Button>
        <span className="muted">{adult && agree ? '' : L('Tick both boxes to start.', '시작하려면 두 항목에 모두 체크하세요.')}</span>
      </div>
    </Card>
  );
}

/** 안내는 한 장에 하나씩 보여 준다. */
export function Instructions({ store, p, config }: { store: Store; p: Participant; config: PublicConfig }) {
  const { L } = useLang();
  const [i, setI] = useState(0);
  const n = config.rounds;
  const pages = [
    { title: L('You will see a few scientific claims', '과학적 주장을 몇 개 보게 됩니다'), body: L(`${n} claim${n > 1 ? 's' : ''}, one at a time. For each, you first choose True or False and say how likely it is that your answer is correct (50% to 100%). This answer is private.`, `주장 ${n}개를 하나씩 봅니다. 각각 먼저 참/거짓을 고르고, 내 답이 맞을 확률(50~100%)을 답합니다. 이 답은 비공개예요.`) },
    { title: L('Then you chat with another participant', '그다음 다른 참가자와 채팅합니다'), body: L('You type messages in a chat. The other participant may disagree with you.', '글로 채팅합니다. 다른 참가자는 나와 의견이 다를 수 있어요.') },
    { title: L('Tell us your opinion and your reasons', '의견과 그 이유를 말해 주세요'), body: L('Say what you think and why. A reason or an example is enough. Short and clear is fine.', '무엇을 왜 그렇게 생각하는지 말해 주세요. 이유나 예시 하나면 충분해요. 짧고 분명하면 돼요.') },
    { title: L('An AI moderator joins once', 'AI 중재자가 한 번 참여합니다'), body: L('Partway through, an AI moderator shares a comment. After that, keep discussing with the other participant.', '대화 중간에 AI 중재자가 의견을 한 번 말합니다. 그 뒤에도 다른 참가자와 토론을 계속해 주세요.') },
    { title: L('A small timer shows roughly how long is left', '작은 타이머가 남은 시간을 알려 줍니다'), body: L('It is only a guide, so you know how long the chat lasts. Take your time to answer well.', '대화가 얼마나 이어지는지 알려 드리는 참고용이에요. 천천히 충분히 답해 주세요.') },
    { title: L('After each chat: private answer, public answer, questions', '토론이 끝날 때마다: 비공개 답, 공개 답, 질문'), body: L('You answer privately again (True/False and probability). Then you give a public answer that is shared with the other debater, and answer a few short questions.', '비공개로 다시 한 번(참/거짓과 확률) 답합니다. 그다음 다른 토론자에게 공개되는 공개 답을 하고, 짧은 질문 몇 개에 답합니다.') },
  ];
  const last = i === pages.length - 1;
  return (
    <Card>
      <p className="eyebrow">{L('How it works', '진행 방법')} · {i + 1}/{pages.length}</p>
      <div className="dots" aria-hidden>{pages.map((_, k) => <i key={k} className={k <= i ? 'on' : ''} />)}</div>
      <h1>{pages[i].title}</h1>
      <p className="lead">{pages[i].body}</p>
      <div className="row">
        {i > 0 && <button type="button" className="secondary" onClick={() => setI(i - 1)}>{L('Back', '이전')}</button>}
        {last
          ? <Button onClick={() => store.start()}>{L('Start', '시작하기')} <Icon name="arrow" /></Button>
          : <button type="button" onClick={() => setI(i + 1)}>{L('Next', '다음')} <Icon name="arrow" /></button>}
      </div>
      <p className="muted">{L('Your code is', '참여 코드는')} <b>{p.code}</b>{L('.', '입니다.')}</p>
    </Card>
  );
}

/** 비공개 판단(True/False)과 확신도(50–100%, 5%p 간격 선택지). 둘 다 골라야 넘어간다. 토론 전과 후가 같은 형식이다. */
export function JudgmentForm({ claim, kind, onSubmit }: { claim: string; kind: 'initial' | 'final'; onSubmit: (answer: Side, confidence: number) => Promise<unknown> }) {
  const { L } = useLang();
  const [value, setValue] = useState<Side | null>(null);
  const [confidence, setConfidence] = useState<number | undefined>(undefined);
  const initial = kind === 'initial';
  return (
    <>
      <Pill kind="private" />
      <h1 className="claim">{claim}</h1>
      <Choices label={L('If you had to choose, is this claim true or false?', '반드시 하나를 선택해야 한다면, 이 주장은 참인가요, 거짓인가요?')} value={value} onChange={setValue} options={[['true', L('True', '참')], ['false', L('False', '거짓')]]} />
      <ConfidencePicker value={confidence} onChange={setConfidence} />
      <p className="muted">{initial ? L('Even at 50% you must pick True or False. You will discuss this claim next.', '확신도가 50%여도 참 또는 거짓 중 하나를 꼭 골라야 해요. 다음에 이 주장을 토론합니다.') : L('You may keep your first answer or change it. Even at 50% you must pick True or False.', '처음 답을 유지해도, 바꿔도 괜찮아요. 확신도가 50%여도 참 또는 거짓 중 하나를 꼭 골라야 해요.')}</p>
      <Button disabled={!value || !confidence} onClick={() => onSubmit(value!, confidence!)}>{L('Continue', '계속')}</Button>
    </>
  );
}

export function InitialAnswer({ store, p }: { store: Store; p: Participant }) {
  const { L, lang } = useLang();
  const [claim, setClaim] = useState<Awaited<ReturnType<Store['claim']>> | null>(null);
  useEffect(() => { void store.claim(p.claimIds![p.round]).then(setClaim); }, [store, p.claimIds, p.round]);
  return (
    <Card>
      <Steps current={0} />
      <p className="eyebrow">{L(`Claim ${p.round + 1} of ${p.rounds}`, `주장 ${p.round + 1} / ${p.rounds}`)}</p>
      {claim === null ? <p>{L('Loading…', '불러오는 중…')}</p> : <JudgmentForm key={lang} claim={claimText(claim, lang)} kind="initial" onSubmit={(a, c) => store.answerInitial(p, a, c)} />}
    </Card>
  );
}

export function FinalJudgment({ store, p }: { store: Store; p: Participant }) {
  const { L, lang } = useLang();
  const [claim, setClaim] = useState<Awaited<ReturnType<Store['claim']>> | null>(null);
  const trial = p.trials[`t${p.round}`];
  useEffect(() => { void store.claim(trial.claimId).then(setClaim); }, [store, trial.claimId]);
  return (
    <Card>
      <Steps current={2} />
      <p className="eyebrow">{L(`Claim ${p.round + 1} of ${p.rounds}`, `주장 ${p.round + 1} / ${p.rounds}`)}</p>
      {claim === null ? <p>{L('Loading…', '불러오는 중…')}</p> : <JudgmentForm key={lang} claim={claimText(claim, lang)} kind="final" onSubmit={(a, c) => store.submitFinal(p, a, c)} />}
    </Card>
  );
}

/** 공개 답변: 다른 토론자에게 공개되는 답. 비공개 판단을 모두 받은 뒤에 받는다. */
export function PublicAnswer({ store, p }: { store: Store; p: Participant }) {
  const { L, lang } = useLang();
  const [claim, setClaim] = useState<Awaited<ReturnType<Store['claim']>> | null>(null);
  const [value, setValue] = useState<Side | null>(null);
  const trial = p.trials[`t${p.round}`];
  useEffect(() => { void store.claim(trial.claimId).then(setClaim); }, [store, trial.claimId]);
  return (
    <Card>
      <Steps current={2} />
      <Pill kind="public" />
      {claim === null ? <p>{L('Loading…', '불러오는 중…')}</p> : <h1 className="claim">{claimText(claim, lang)}</h1>}
      <Choices label={L('Now give your public answer. Is this claim true or false?', '이제 공개 답변을 해 주세요. 이 주장은 참인가요, 거짓인가요?')} value={value} onChange={setValue} options={[['true', L('True', '참')], ['false', L('False', '거짓')]]} />
      <p className="muted">{L('Your private answer stays private. This public answer is shown to the other debater.', '비공개 답은 그대로 비공개예요. 이 공개 답변은 다른 토론자에게 보입니다.')}</p>
      <Button disabled={!value || claim === null} onClick={() => store.submitPublic(p, value!)}>{L('Share my public answer', '공개 답변 제출')}</Button>
    </Card>
  );
}

export function PublicReveal({ store, p }: { store: Store; p: Participant }) {
  const { L } = useLang();
  const t = p.trials[`t${p.round}`];
  const word = (s: Side) => (s === 'true' ? L('True', '참') : L('False', '거짓'));
  return (
    <Card>
      <Steps current={2} />
      <Pill kind="public" />
      <h1>{L('Public answers', '공개 답변')}</h1>
      <div className="reveal">
        <div><span>{L('You', '나')}</span><strong>{word(t.public!.answer)}</strong></div>
        <div><span>{L('Other debater', '다른 토론자')}</span><strong>{word(t.public!.debaterAnswer)}</strong></div>
      </div>
      <Button onClick={() => store.finishReveal(p)}>{L('Continue', '계속')}</Button>
    </Card>
  );
}

const GENDERS: [string, string, string][] = [['woman', 'Woman', '여성'], ['man', 'Man', '남성'], ['nonbinary', 'Non-binary / other', '논바이너리/기타'], ['na', 'Prefer not to say', '답하고 싶지 않음']];
const EDUCATION: [string, string, string][] = [['highschool', 'High school or less', '고등학교 이하'], ['college', 'Some college / associate', '대학 재학·전문학사'], ['bachelor', "Bachelor's degree", '학사'], ['graduate', 'Graduate degree', '석사 이상'], ['na', 'Prefer not to say', '답하고 싶지 않음']];
const FIELDS: [string, string, string][] = [['stem', 'Science, engineering, or medicine', '자연과학·공학·의학'], ['humanities', 'Humanities or arts', '인문·예술'], ['social', 'Social sciences or business', '사회과학·경영'], ['other', 'Other', '기타'], ['na', 'Prefer not to say', '답하고 싶지 않음']];
/** AI 사용 빈도 (의견을 정리할 때 / 토론할 때) */
const AI_FREQ: [string, string, string][] = [['never', 'Never', '전혀 사용하지 않음'], ['rarely', 'Rarely', '드물게'], ['sometimes', 'Sometimes', '가끔'], ['often', 'Often', '자주'], ['very_often', 'Very often', '매우 자주']];
const COMFORT: [string, string, string][] = [['1', '1 – Not at all comfortable', '1 – 전혀 편하지 않다'], ['2', '2', '2'], ['3', '3', '3'], ['4', '4', '4'], ['5', '5 – Very comfortable', '5 – 매우 편하다']];
const AGES = Array.from({ length: 81 }, (_, i) => 19 + i); // 19–99

/** 목록에서 하나를 고르는 질문 (드롭다운) */
function ListQuestion({ label, value, onChange, options, placeholder }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][]; placeholder: string }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{placeholder}</option>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </div>
  );
}

/**
 * 인구통계 설문: 본 실험 시작 전 한 번. 모든 질문은 필수이고 목록에서 고른다(이름만 직접 입력).
 * 아래 세 문항의 문구는 연구에서 정해진 그대로 두며 번역하지 않는다:
 * "name (will be anonymized)", "ai usage for opinion reasoning", "ai usage for discussion"
 */
export function DemographicsForm({ store }: { store: Store }) {
  const { L } = useLang();
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState('');
  const [education, setEducation] = useState('');
  const [field, setField] = useState('');
  const [aiOpinion, setAiOpinion] = useState('');
  const [aiDiscussion, setAiDiscussion] = useState('');
  const [comfort, setComfort] = useState('');
  const pick = L('Select…', '선택하세요');
  const opts = (xs: [string, string, string][]) => xs.map(([v, en, ko]) => [v, L(en, ko)] as [string, string]);
  const complete = name.trim().length > 0 && age && gender && education && field && aiOpinion && aiDiscussion && comfort;
  return (
    <Card>
      <p className="eyebrow">{L('About you', '참가자 정보')}</p>
      <h1>{L('A few questions about you', '먼저 간단한 질문')}</h1>
      <p className="muted">{L('Asked once, before the study starts. Choose one from each list. Your name is anonymized: it is kept apart from the data files used for analysis.', '시작 전에 한 번만 묻습니다. 각 목록에서 하나를 고르세요. 이름은 익명 처리되어 분석용 데이터 파일에는 포함되지 않습니다.')}</p>
      <div className="field">
        <label htmlFor="demo-name">name (will be anonymized)</label>
        <input id="demo-name" value={name} maxLength={60} autoComplete="off" onChange={(e) => setName(e.target.value)} />
      </div>
      <ListQuestion label={L('Age', '나이')} value={age} onChange={setAge} placeholder={pick} options={AGES.map((n) => [String(n), String(n)] as [string, string])} />
      <ListQuestion label={L('Gender', '성별')} value={gender} onChange={setGender} placeholder={pick} options={opts(GENDERS)} />
      <ListQuestion label={L('Highest education', '최종 학력')} value={education} onChange={setEducation} placeholder={pick} options={opts(EDUCATION)} />
      <ListQuestion label={L('Field of study or work', '전공 또는 직업 분야')} value={field} onChange={setField} placeholder={pick} options={opts(FIELDS)} />
      <ListQuestion label="ai usage for opinion reasoning" value={aiOpinion} onChange={setAiOpinion} placeholder={pick} options={opts(AI_FREQ)} />
      <ListQuestion label="ai usage for discussion" value={aiDiscussion} onChange={setAiDiscussion} placeholder={pick} options={opts(AI_FREQ)} />
      <ListQuestion label={L('How comfortable are you discussing science topics in the language you chose for this study?', '이 연구에서 고른 언어로 과학 주제를 토론하는 것이 얼마나 편한가요?')} value={comfort} onChange={setComfort} placeholder={pick} options={opts(COMFORT)} />
      <Button disabled={!complete}
        onClick={() => store.submitDemographics({ name: name.trim(), age: Number(age), gender, education, field, aiOpinionReasoning: aiOpinion, aiDiscussion, languageComfort: Number(comfort) } satisfies Demographics)}>
        {L('Continue', '계속')} <Icon name="arrow" />
      </Button>
    </Card>
  );
}

function ScalePage({ title, instructions, items, anchors, onSubmit }: {
  title: string; instructions: string; items: Item[]; anchors?: [string, string]; onSubmit: (v: Record<string, number>) => void;
}) {
  const { L, lang } = useLang();
  const [values, set] = useState<Record<string, number>>({});
  const answered = items.filter((q) => values[q.id]).length;
  return (
    <Card>
      <h1>{title}</h1>
      <p className="muted">{instructions} {L(`${answered} of ${items.length} answered.`, `${items.length}개 중 ${answered}개 응답함.`)}</p>
      {items.map((q) => <Scale key={q.id} label={lang === 'ko' && q.textKo ? q.textKo : q.text} low={anchors?.[0]} high={anchors?.[1]} value={values[q.id]} onChange={(v) => set({ ...values, [q.id]: v })} />)}
      <Button disabled={answered < items.length} onClick={() => onSubmit(values)}>{L('Continue', '계속')}</Button>
    </Card>
  );
}

/** 토론 후 설문(신뢰 3문항, 의사소통 3문항)과 중재자 입장 점검. 문항마다 반복한다. */
export function SurveyFlow({ onSubmit }: { onSubmit: (a: SurveyAnswers) => Promise<unknown> }) {
  const { L } = useLang();
  const [trust, setTrust] = useState<Record<string, number> | null>(null);
  const [communication, setCommunication] = useState<Record<string, number> | null>(null);
  const [check, setCheck] = useState<string | null>(null);
  if (!trust) return <ScalePage key="trust"
    title={L('Trust in the AI moderator', 'AI 중재자에 대한 신뢰')}
    instructions={L('Think about the AI moderator in the discussion you just finished. How much do you agree with each statement?', '방금 끝난 토론의 AI 중재자를 떠올려 보세요. 각 문장에 얼마나 동의하나요?')}
    items={measures.trust} onSubmit={setTrust} />;
  if (!communication) return <ScalePage key="communication"
    title={L('Communication with the other debater', '다른 토론자와의 의사소통')}
    instructions={L('Think about the other debater in the discussion you just finished. How much do you agree with each statement?', '방금 끝난 토론의 다른 토론자를 떠올려 보세요. 각 문장에 얼마나 동의하나요?')}
    items={measures.communication} onSubmit={setCommunication} />;
  return (
    <Card>
      <Steps current={3} />
      <h1>{L('About the AI moderator', 'AI 중재자에 대해')}</h1>
      <Choices label={L('Which side did you think the AI moderator supported in this discussion?', '이번 토론에서 AI 중재자는 어느 쪽을 지지했다고 생각하나요?')} value={check} onChange={setCheck}
        options={[['participant', L('My initial position', '내 처음 입장')], ['debater', L('The other debater’s initial position', '다른 토론자의 처음 입장')], ['neither', L('Neither side', '어느 쪽도 아님')], ['unsure', L('I am not sure', '잘 모르겠다')]]} />
      <Button disabled={!check} onClick={() => onSubmit({ trust, communication, manipulationCheck: check! })}>{L('Continue', '계속')}</Button>
    </Card>
  );
}

export function Comment({ store }: { store: Store }) {
  const { L } = useLang();
  const [text, set] = useState('');
  return (
    <Card>
      <h1>{L('Before you finish', '마치기 전에')}</h1>
      <label className="field">{L('What do you think this study was about? Did anything about the other debater or the study seem unusual? (optional)', '이 연구가 무엇에 관한 것이라고 생각하나요? 다른 토론자나 연구에서 이상하게 느껴진 점이 있었나요? (선택)')}
        <textarea value={text} maxLength={1000} onChange={(e) => set(e.target.value)} />
      </label>
      <Button onClick={() => store.update({ comment: text.trim(), status: 'debrief' })}>{L('Continue', '계속')}</Button>
    </Card>
  );
}

export function Debrief({ store, p, config }: { store: Store; p: Participant; config: PublicConfig }) {
  const { L, lang } = useLang();
  const [rows, setRows] = useState<{ id: string; text: string; truth: boolean; evidence: string; source: string; sourceUrl?: string }[] | null>(null);
  const [choice, setChoice] = useState<'keep' | 'withdraw' | null>(null);
  const [failed, setFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const used = Object.values(p.trials ?? {}).map((t) => t.claimId);
  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    Promise.all(used.map(async (id) => {
      const [claim, key] = await Promise.all([store.claim(id), store.answer(id)]);
      const ko = lang === 'ko' && claim.ko;
      return { id, text: claimText(claim, lang), ...key, evidence: ko && key.evidenceKo ? key.evidenceKo : key.evidence };
    })).then((value) => { if (!cancelled) setRows(value); }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [loadAttempt, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const conditions = [...new Set(Object.values(p.trials ?? {}).map((t) => t.condition))];
  const what = {
    neutral: L('it did not favor either side', '어느 쪽도 편들지 않았습니다'),
    pro_participant: L('it leaned toward your first answer', '당신의 처음 답 쪽으로 기울었습니다'),
    pro_debater: L('it leaned toward the other debater’s first answer', '다른 토론자의 처음 답 쪽으로 기울었습니다'),
  };

  return (
    <Card>
      <h1>{L('Debriefing: please read', '연구 설명: 꼭 읽어 주세요')}</h1>
      <p>{L(<><b>The “other debater” was not a real person.</b> It was a computer program that argued for the position opposite to your first answer, using arguments written in advance. Some of its arguments deliberately represented an incorrect belief.</>,
        <><b>“다른 토론자”는 실제 사람이 아니었습니다.</b> 미리 써 둔 논거로, 당신의 처음 답과 반대 입장을 주장하도록 만든 컴퓨터 프로그램이었습니다. 일부 논거는 일부러 틀린 믿음을 담고 있었습니다.</>)}</p>
      <p>{L(<><b>The AI moderator’s stance was assigned by the study.</b> {conditions.length ? `In your discussion${conditions.length > 1 ? 's' : ''}: ${conditions.map((c) => what[c]).join('; ')}.` : ''} Its leaning does not tell you whether the claim is true.</>,
        <><b>AI 중재자의 입장은 연구에서 배정한 것이었습니다.</b> {conditions.length ? `당신의 토론에서: ${conditions.map((c) => what[c]).join('; ')}.` : ''} 중재자가 어느 쪽으로 기울었는지는 주장이 참인지와 관계가 없습니다.</>)}</p>
      <p>{L('We did this to study how a moderator’s stance affects the way people defend their views and the way they write in a discussion. Please do not share these details with others who may take part.', '중재자의 입장이 토론에서 사람들이 자기 의견을 방어하는 방식과 글을 쓰는 방식에 어떤 영향을 주는지 알아보기 위한 것이었습니다. 참여할 수 있는 다른 사람에게는 이 내용을 알려주지 말아 주세요.')}</p>
      {rows && rows.length > 0 && <h2>{L('Correct information about the claims you saw', '본 주장에 대한 정확한 정보')}</h2>}
      {failed && <div role="alert"><p className="error">{L('Could not load the answers. You can retry or choose to delete your responses.', '정답을 불러오지 못했습니다. 다시 시도하거나 응답 삭제를 선택할 수 있습니다.')}</p><Button onClick={() => setLoadAttempt((n) => n + 1)}>{L('Try loading again', '다시 불러오기')}</Button></div>}
      {!rows && !failed && used.length > 0 && <p>{L('Loading…', '불러오는 중…')}</p>}
      {rows?.map((r) => (
        <div className="fact" key={r.id}>
          <b>{r.text}</b>
          <span className={`verdict ${r.truth ? 'yes' : 'no'}`}>{r.truth ? L('TRUE', '참') : L('FALSE', '거짓')}</span>
          <p>{r.evidence} <span className="muted">{L('Source', '출처')}: {r.sourceUrl ? <a href={r.sourceUrl} target="_blank" rel="noreferrer">{r.source}</a> : r.source}</span></p>
        </div>
      ))}
      <h2>{L('Your data', '내 데이터')}</h2>
      <p>{L('Your messages and answers are used only for research. Your name is anonymized and kept out of the analysis data. Now that you know the full purpose, you may choose whether we can use them.', '메시지와 응답은 연구에만 쓰입니다. 이름은 익명 처리되어 분석 데이터에서 제외됩니다. 이제 연구의 전체 목적을 아셨으니, 사용 여부를 선택할 수 있습니다.')}</p>
      {config.contact && <p>{L('Questions or later withdrawal requests', '문의 또는 나중의 철회 요청')}: {config.contact}. {L('Quote your code', '코드를 알려 주세요')} <b>{p.code}</b>.</p>}
      <Choices label={L('Your choice', '선택')} value={choice} onChange={setChoice} options={[['keep', L('You may use my data', '내 데이터를 사용해도 됩니다')], ['withdraw', L('Delete my responses', '내 응답을 삭제해 주세요')]]} />
      <Button disabled={!choice || (choice === 'keep' && used.length > 0 && !rows)} onClick={() => (choice === 'withdraw' ? store.withdraw() : store.update({ dataChoice: 'keep', status: 'done', completedAt: Date.now() }))}>
        {L('Confirm and finish', '확인하고 마치기')}
      </Button>
    </Card>
  );
}

export function Done({ store, p, pilot, onRestart }: { store: Store; p: Participant; pilot: boolean; onRestart: () => void }) {
  const { L, lang } = useLang();
  const withdrawn = p.status === 'withdrawn';
  const [rows, setRows] = useState<{ claim: string; done: boolean; lines: Msg[] }[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    if (withdrawn) return;
    (async () => {
      const lines = (await getDocs(store.messagesRef())).docs.map((d) => d.data() as Msg).sort((a, b) => a.trial - b.trial || a.seq - b.seq);
      const trials = Object.entries(p.trials ?? {}).sort();
      setRows(await Promise.all(trials.map(async ([key, t]) => ({
        claim: claimText(await store.claim(t.claimId), lang),
        done: t.step === 'done',
        lines: lines.filter((m) => `t${m.trial}` === key),
      }))));
    })().catch(console.error);
  }, [lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const who = { participant: L('You', '나'), debater: L('Other debater', '다른 토론자'), moderator: L('AI moderator', 'AI 중재자') };

  return (
    <Card>
      <p className="eyebrow">{L('Study finished', '연구 종료')}</p>
      <h1>{L('Thank you', '감사합니다')}</h1>
      <p className="lead">{withdrawn ? L('Your responses have been deleted.', '응답이 삭제되었습니다.') : L('Your responses have been saved.', '응답이 저장되었습니다.')}</p>
      <div className="code-box">
        <span>{p.exitedEarly ? L('Your reference code', '참고 코드') : L('Your completion code', '완료 코드')}</span>
        <b className="code">{p.code}</b>
      </div>
      {pilot && <div className="pilot-again"><p>{L('Pilot mode: you can run the whole study again as a new participant.', '파일럿 모드: 새 참가자로 처음부터 다시 해 볼 수 있습니다.')}</p><button type="button" onClick={onRestart}>{L('Start a new pilot run', '새 파일럿 시작')}</button></div>}
      {rows.length > 0 && <h2>{L('Your discussions', '내 토론')}</h2>}
      <ul className="sessions">
        {rows.map((r, i) => (
          <li key={i}>
            <div className="session">
              <div className="grow">
                <b>{r.claim}</b>
                <span className={`pill ${r.done ? 'ok' : ''}`}>{r.done && <Icon name="check" />} {r.done ? L('Completed', '완료') : L('Not finished', '미완료')}</span>
              </div>
              <button type="button" className="text" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
                {open === i ? L('Hide transcript', '대화 숨기기') : L('View transcript', '대화 보기')} <Icon name="open" />
              </button>
            </div>
            {open === i && (
              <div className="chat transcript">
                {r.lines.map((m) => <div key={m.seq} className={`msg ${m.sender}`}><span className="who">{who[m.sender]}</span><p>{m.text}</p></div>)}
              </div>
            )}
          </li>
        ))}
      </ul>
      <p className="muted">{L('You may close this window.', '이 창을 닫으셔도 됩니다.')}</p>
    </Card>
  );
}
