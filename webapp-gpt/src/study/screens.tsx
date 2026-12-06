import { useEffect, useId, useState } from 'react';
import { getDocs } from 'firebase/firestore';
import { localize, type Lang, type Msg, type Side } from '../logic';
import { useLang } from '../lang';
import type { Demographics, Participant, PublicConfig, Store, SurveyAnswers } from './data';
import { Bullets, Button, Card, Choices, ConfidencePicker, Icon, Scale } from './ui';
import measures from '../../content/measures.json';

type Item = { id: string; text: string; textKo?: string; reverse?: boolean; dimension?: string };
const claimText = (c: Awaited<ReturnType<Store['claim']>>, lang: Lang) => localize(c, lang).text;

export const CONSENT_VERSION = 'irb-consent-v1';

/** 연구 참여 설명문 → 동의서(연령, 참여, 개인정보, 부분 비공개, 인용, 서명) 순서로 받는다. 연구자·연락처·IRB 번호는 어드민 설정을 쓴다. */
export function Consent({ store, config }: { store: Store; config: PublicConfig }) {
  const { L, lang } = useLang();
  const [step, setStep] = useState(0);
  const [c, setC] = useState({ adult: false, read: false, privacy: false, deception: false, quotes: false });
  const [name, setName] = useState('');
  const set = (k: keyof typeof c) => (e: { target: { checked: boolean } }) => setC({ ...c, [k]: e.target.checked });
  if (!config.studyOpen)
    return <Card><h1>{L('This study is not open yet', '아직 모집 중이 아닙니다')}</h1><p>{L('Please check back later or contact the researcher who sent you this link.', '나중에 다시 확인하시거나, 이 링크를 보낸 연구자에게 문의해 주세요.')}</p></Card>;
  const minutes = Math.round((config.rounds * (config.preSec + config.postSec)) / 60 + 8 + config.rounds * 3);
  const ready = c.adult && c.read && c.privacy && c.deception && name.trim().length >= 2;
  const today = new Date().toLocaleDateString(lang === 'ko' ? 'ko-KR' : 'en-GB');

  if (step === 0) return (
    <Card>
      <p className="eyebrow">{L('Research participation information (1 / 2)', '연구 참여 설명문 (1 / 2)')}</p>
      <h1>{L('Online discussion study', '온라인 토론 연구')}</h1>
      <p className="lead">{L('You are invited to a research study about how people discuss scientific claims in an online chat. Please read this page carefully. Taking part is your choice.', '온라인 채팅으로 과학적 주장을 토론하는 방식에 관한 연구에 초대합니다. 아래 내용을 잘 읽어 보세요. 참여 여부는 본인이 결정합니다.')}</p>

      <h2>{L('Who is running this study', '연구 담당')}</h2>
      <p>
        {L('Research team: KAIST Research Methods course, Yoonjung Lee and Anna’s team', '연구팀: KAIST 연구방법론 수업, 이윤정·Anna 팀')}<br />
        {config.researcher && <>{L('Researcher', '연구자')}: {config.researcher}<br /></>}
        {config.contact && <>{L('Contact', '연락처')}: {config.contact}<br /></>}
        {config.irb && <>{L('Ethics review (IRB) approval no.', '연구윤리심의(IRB) 승인번호')}: {config.irb}</>}
      </p>

      <h2>{L('Purpose and procedure', '연구 목적과 진행')}</h2>
      <Bullets items={[
        L('The study looks at how people reason about scientific claims in a text discussion.', '이 연구는 텍스트 토론에서 사람들이 과학적 주장을 어떻게 판단하는지 알아봅니다.'),
        L(`You will judge ${config.rounds} scientific claim${config.rounds > 1 ? 's' : ''} (true or false, and how sure you are), discuss each one by typing in a chat, judge again, and answer short questions.`, `과학적 주장 ${config.rounds}개에 대해 참/거짓과 확신 정도를 답하고, 채팅으로 글을 입력해 토론한 뒤 다시 판단하고 짧은 질문에 답합니다.`),
        L(<>It takes about <b>{minutes} minutes</b>. Please use a computer and finish in one sitting.</>, <>약 <b>{minutes}분</b>이 걸립니다. 컴퓨터로 한 번에 끝까지 진행해 주세요.</>),
        L('The chat includes an AI moderator.', '채팅에는 AI 중재자가 있습니다.'),
      ]} />

      <h2>{L('Some information is explained afterwards', '일부 내용은 끝난 뒤에 설명합니다')}</h2>
      <p>{L('To keep the study valid, some details, such as who or what you are talking to and what the moderator’s role is, cannot be fully explained in advance. Everything is explained when you finish. After that explanation you can choose to have your data deleted.', '연구의 타당성을 위해, 대화 상대가 누구인지, 중재자의 역할이 무엇인지 같은 일부 내용은 미리 모두 알려 드리지 못합니다. 모두 끝난 뒤 전부 설명해 드리며, 그 설명을 들은 뒤 데이터 삭제를 선택할 수 있습니다.')}</p>

      <h2>{L('Risks, benefits and compensation', '위험, 이익, 보상')}</h2>
      <p>{L('The risk is no more than in everyday online conversation (some people find disagreement or time pressure mildly uncomfortable). There is no direct benefit to you.', '위험은 일상의 온라인 대화 수준을 넘지 않습니다(의견이 다르거나 시간이 정해져 있어 조금 불편할 수 있습니다). 참가자에게 직접적인 이익은 없습니다.')} {config.compensation && <>{L('Compensation', '보상')}: {config.compensation}</>}</p>

      <h2>{L('Voluntary participation', '자발적 참여')}</h2>
      <p>{L('Taking part is voluntary. You may refuse, or stop at any time with “Leave study”, with no penalty. After the explanation at the end you can choose whether your data is deleted. Because no participant code is shown, deletion is only possible on that screen.', '참여는 자발적입니다. 거부하거나 “연구 나가기”로 언제든 그만둘 수 있고 불이익은 없습니다. 끝난 뒤 설명 화면에서 데이터를 삭제할지 선택할 수 있습니다. 참가자 코드를 보여 드리지 않으므로, 삭제는 그 화면에서만 가능합니다.')}</p>

      <h2>{L('Personal information we collect', '수집하는 개인정보')}</h2>
      <table className="consent-table">
        <tbody>
          <tr><th>{L('Items', '수집 항목')}</th><td>{L('Name (for the signature and research records; removed from analysis files), age, gender, education, field of study, experience with AI, comfort with the study language; your answers, confidence ratings and the messages you type in the chat; response times and typing behaviour (counts and timing only, not text you deleted); device and browser information (screen size, language, time zone). IP addresses are not collected.', '이름(서명·연구 기록용이며 분석 파일에서는 제외), 나이, 성별, 학력, 전공, AI 사용 경험, 연구 언어 편안함, 응답·확신도, 채팅에 입력한 메시지, 응답에 걸린 시간과 입력 행동(횟수·시간만 기록하고 지운 글의 내용은 저장하지 않음), 기기·브라우저 정보(화면 크기, 언어, 시간대). IP 주소는 수집하지 않습니다.')}</td></tr>
          <tr><th>{L('Purpose', '이용 목적')}</th><td>{L('Research analysis and reporting only.', '연구 분석과 연구 결과 보고에만 사용합니다.')}</td></tr>
          <tr><th>{L('Retention', '보유 기간')}</th><td>{config.retention || L('Until the research ends, then deleted.', '연구가 끝날 때까지 보관한 뒤 파기합니다.')}</td></tr>
          <tr><th>{L('Storage and sharing', '저장과 제공')}</th><td>{L('Your data is stored on Google Firebase servers in Seoul. To write the AI’s replies, the chat messages you type are processed by an AI service provider (OpenAI, USA); only the chat text is sent, not your name. Please do not write your name or contact details in the chat. Your data is not given to anyone else, and results are reported only as statistics or anonymously.', '데이터는 Google Firebase 서울 서버에 저장돼요. AI의 답변을 만들기 위해 채팅에 입력한 글만 AI 서비스 업체(OpenAI, 미국)에서 처리되고, 이름 등 개인 정보는 함께 보내지 않아요. 채팅에 이름이나 연락처는 쓰지 말아 주세요. 그 밖의 다른 곳에는 제공하지 않으며, 결과는 통계나 익명으로만 보고합니다.')}</td></tr>
          <tr><th>{L('Right to refuse', '동의 거부')}</th><td>{L('You may refuse to consent. You then cannot take part, and nothing else happens to you.', '동의를 거부할 수 있으며, 이 경우 참여할 수 없을 뿐 다른 불이익은 없습니다.')}</td></tr>
        </tbody>
      </table>
      <p className="muted">{L('Please do not write names or contact details in the chat. The session is recorded for research purposes.', '채팅에 이름이나 연락처를 쓰지 마세요. 연구 진행 화면은 연구 목적으로 녹화돼요.')}</p>

      <div className="start-row"><Button onClick={() => { setStep(1); window.scrollTo(0, 0); }}>{L('I have read this. Continue', '읽었습니다. 계속')} <Icon name="arrow" /></Button></div>
    </Card>
  );

  return (
    <Card>
      <p className="eyebrow">{L('Consent form (2 / 2)', '동의서 (2 / 2)')}</p>
      <h1>{L('Consent and pledge', '동의서와 서약')}</h1>
      <label className="agree"><input type="checkbox" checked={c.adult} onChange={set('adult')} /><span>{L('(Required) I am 19 years of age or older.', '(필수) 저는 만 19세 이상입니다.')}</span></label>
      <label className="agree"><input type="checkbox" checked={c.read} onChange={set('read')} /><span>{L('(Required) I have read the information on the previous page, had the chance to ask questions, and I agree to take part of my own free will.', '(필수) 이전 페이지의 설명문을 읽었고 질문할 기회가 있었으며, 자발적으로 연구에 참여하는 것에 동의합니다.')}</span></label>
      <label className="agree"><input type="checkbox" checked={c.privacy} onChange={set('privacy')} /><span>{L('(Required) I agree to the collection and use of my personal information as described (items, purpose, retention, storage).', '(필수) 위에 안내된 개인정보(수집 항목, 이용 목적, 보유 기간, 저장)의 수집·이용에 동의합니다.')}</span></label>
      <label className="agree"><input type="checkbox" checked={c.deception} onChange={set('deception')} /><span>{L('(Required) I understand that some details of the study are explained only after I finish, and that I can then choose to delete my data.', '(필수) 연구의 일부 내용이 끝난 뒤에 설명되며, 그때 데이터 삭제를 선택할 수 있다는 점을 이해합니다.')}</span></label>
      <label className="agree"><input type="checkbox" checked={c.quotes} onChange={set('quotes')} /><span>{L('(Optional) Anonymized parts of my chat may be quoted in reports or presentations.', '(선택) 익명 처리된 채팅 내용 일부를 보고서나 발표에서 인용하는 것에 동의합니다.')}</span></label>

      <h2>{L('Pledge and signature', '서약과 서명')}</h2>
      <p>{L('I will answer the questions in this study honestly and alone, without outside help, and I will not share the content of this study with others while it is running.', '저는 이 연구의 질문에 외부의 도움 없이 혼자 성실하게 답하고, 연구가 진행되는 동안 연구 내용을 다른 사람에게 알리지 않겠습니다.')}</p>
      <label className="field">{L('Type your full name as your signature', '서명으로 성명을 입력하세요')}
        <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
      </label>
      <p className="muted">{L('Date', '날짜')}: {today}</p>

      <div className="start-row">
        <button type="button" className="secondary" onClick={() => { setStep(0); window.scrollTo(0, 0); }}>{L('Back', '이전')}</button>
        <Button disabled={!ready} onClick={() => store.join(config, lang, { version: CONSENT_VERSION, ...c, signedName: name.trim() })}>{L('Agree and start', '동의하고 시작')} <Icon name="arrow" /></Button>
        <span className="muted">{ready ? '' : L('Tick the required boxes and sign to start.', '필수 항목에 체크하고 서명하면 시작할 수 있습니다.')}</span>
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
    { title: L('You will see a few scientific claims', '과학적 주장을 몇 개 보게 돼요'), body: L(`${n} claim${n > 1 ? 's' : ''}, one at a time. For each, you first choose True or False and say how likely it is that your answer is correct (0% to 100%)..`, `주장 ${n}개를 하나씩 봐요. 먼저 참/거짓을 고르고, 내 답이 맞을 확률(0~100%)을 답해요.`) },
    { title: L('Then you chat with another participant', '그다음 다른 참가자와 채팅해요'), body: L('You type messages in a chat. The other participant may disagree with you.', '글로 채팅해요. 다른 참가자는 나와 의견이 다를 수 있어요.') },
    { title: L('Tell us your opinion and your reasons', '의견과 그 이유를 말해 주세요'), body: L('Say what you think and why. One reason or one example is enough; you do not need to write a lot.', '무엇을 왜 그렇게 생각하는지 말해 주세요. 이유나 예시 하나면 충분해요. 길게 쓰지 않아도 괜찮아요.') },
    { title: L('An AI moderator reviews your discussion', 'AI 중재자가 토론을 살펴보고 의견을 줘요'), body: L('Partway through, an AI moderator reads the conversation so far, summarizes both sides, and shares its own view on which argument is more convincing. It speaks only once. After that, keep discussing with the other participant.', '대화 중간에 AI 중재자가 지금까지의 대화를 읽고, 양쪽 주장을 요약한 뒤 어느 쪽 주장이 더 설득력 있는지 자기 의견을 한 번 말해요. 그 뒤에도 다른 참가자와 토론을 이어가 주세요.') },
    { title: L('A small timer shows roughly how long is left', '작은 타이머가 남은 시간을 알려 줘요'), body: L('It is only a rough guide to how long the chat lasts. If time runs out while you are typing, you can still send your message.', '대화가 얼마나 이어지는지 알려 주는 대략적인 표시예요. 쓰던 글은 시간이 끝나도 보낼 수 있어요.') },
    { title: L('After each chat, there are two steps', '토론이 끝나면 두 단계예요'), body: L('① Answer the same question again (True/False and how sure you are) → ② A few short questions', '① 같은 질문에 다시 답하기(참/거짓과 확신도) → ② 짧은 질문 몇 개') },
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
    </Card>
  );
}

/** 판단(True/False)과 확신도(50–100%, 5%p 간격 선택지). 둘 다 골라야 넘어간다. 토론 전과 후가 같은 형식이다. */
export function JudgmentForm({ claim, kind, onSubmit }: { claim: string; kind: 'initial' | 'final'; onSubmit: (answer: Side, confidence: number) => Promise<unknown> }) {
  const { L } = useLang();
  const [value, setValue] = useState<Side | null>(null);
  const [confidence, setConfidence] = useState<number | undefined>(undefined);
  const initial = kind === 'initial';
  return (
    <>
      <h1 className="claim">{claim}</h1>
      <Choices label={L('If you had to choose, is this claim true or false?', '반드시 하나를 선택해야 한다면, 이 주장은 참인가요, 거짓인가요?')} value={value} onChange={setValue} options={[['true', L('True', '참')], ['false', L('False', '거짓')]]} />
      <ConfidencePicker value={confidence} onChange={setConfidence} />
      {!initial && <p className="muted">{L('You may keep your first answer or change it.', '처음 답을 유지해도, 바꿔도 괜찮아요.')}</p>}
      <Button disabled={!value || confidence === undefined} onClick={() => onSubmit(value!, confidence!)}>{L('Continue', '계속')}</Button>
    </>
  );
}

export function InitialAnswer({ store, p }: { store: Store; p: Participant }) {
  const { L, lang } = useLang();
  const [claim, setClaim] = useState<Awaited<ReturnType<Store['claim']>> | null>(null);
  useEffect(() => { void store.claim(p.claimIds![p.round]).then(setClaim); }, [store, p.claimIds, p.round]);
  return (
    <Card>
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
      <p className="eyebrow">{L(`Claim ${p.round + 1} of ${p.rounds}`, `주장 ${p.round + 1} / ${p.rounds}`)}</p>
      {claim === null ? <p>{L('Loading…', '불러오는 중…')}</p> : <JudgmentForm key={lang} claim={claimText(claim, lang)} kind="final" onSubmit={(a, c) => store.submitFinal(p, a, c)} />}
    </Card>
  );
}

const GENDERS: [string, string, string][] = [['man', 'Male', '남'], ['woman', 'Female', '여'], ['na', 'Prefer not to say', '답하고 싶지 않음']];
const EDUCATION: [string, string, string][] = [['highschool', 'High school or less', '고등학교 이하'], ['college', 'Some college / associate', '대학 재학·전문학사'], ['bachelor', "Bachelor's degree", '학사'], ['graduate', 'Graduate degree', '석사 이상'], ['na', 'Prefer not to say', '답하고 싶지 않음']];
const FIELDS: [string, string, string][] = [['stem', 'Science, engineering, or medicine', '자연과학·공학·의학'], ['humanities', 'Humanities or arts', '인문·예술'], ['social', 'Social sciences or business', '사회과학·경영'], ['other', 'Other', '기타'], ['na', 'Prefer not to say', '답하고 싶지 않음']];
/** 빈도 척도 (CHI/CSCW 연구에서 흔한 "전혀 ~ 거의 매일" 5단계). AI 챗봇 사용 / 의견이 다른 사람과 이야기하는 빈도에 같이 쓴다. */
const FREQ_LEVELS = ['never', 'rarely', 'sometimes', 'often', 'very_often'] as const;
const DEBATE_FREQ: [string, string, string][] = [['never', 'Never', '전혀 없음'], ['rarely', 'Rarely (a few times a year)', '드물게 (1년에 몇 번)'], ['sometimes', 'Sometimes (a few times a month)', '가끔 (한 달에 몇 번)'], ['often', 'Often (a few times a week)', '자주 (일주일에 몇 번)'], ['very_often', 'Very often (almost every day)', '매우 자주 (거의 매일)']];
/** 의견이 다른 사람과 이야기할 때 AI 챗봇 사용 빈도, 신뢰, 의존 (신뢰·의존은 사용하는 사람에게만 묻는다) */
const LLM_TRUST: [string, string, string][] = [['1', '1 – Not at all', '1 – 전혀 신뢰하지 않음'], ['2', '2 – A little', '2 – 별로 신뢰하지 않음'], ['3', '3 – Somewhat', '3 – 보통'], ['4', '4 – Quite a lot', '4 – 어느 정도 신뢰함'], ['5', '5 – Completely', '5 – 매우 신뢰함']];
const LLM_RELIANCE: [string, string, string][] = [['1', '1 – Not at all', '1 – 전혀 의존하지 않음'], ['2', '2 – A little', '2 – 조금 의존함'], ['3', '3 – Somewhat', '3 – 보통'], ['4', '4 – Quite a lot', '4 – 많이 의존함'], ['5', '5 – Completely', '5 – 거의 전적으로 의존함']];
/** 모국어가 아닐 때만 묻는 읽기·쓰기 능숙도 (5단계, 1=초급 … 5=모국어에 가까움) */
const PROFICIENCY: [string, string, string][] = [['1', '1 – Beginner', '1 – 초급'], ['2', '2 – Basic', '2 – 초중급'], ['3', '3 – Intermediate', '3 – 중급'], ['4', '4 – Advanced', '4 – 상급'], ['5', '5 – Near-native', '5 – 모국어에 가까움']];
const AGES = Array.from({ length: 81 }, (_, i) => 19 + i); // 19–99

/** 목록에서 하나를 고르는 질문 (드롭다운) */
function ListQuestion({ label, hint, value, onChange, options, placeholder }: { label: string; hint?: string; value: string; onChange: (v: string) => void; options: [string, string][]; placeholder: string }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {hint && <p className="muted" style={{ margin: '0 0 6px' }}>{hint}</p>}
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{placeholder}</option>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </div>
  );
}

/** 사용 빈도를 직접 적는 질문: [기간] 에 약 [횟수] 번. "전혀 쓰지 않아요"를 체크하면 0번으로 기록한다. */
type Freq = { never: boolean; per: string; times: string };
const EMPTY_FREQ: Freq = { never: false, per: '', times: '' };
const freqDone = (f: Freq) => f.never || (f.per !== '' && /^\d{1,3}$/.test(f.times));
const freqZero = (f: Freq) => f.never || Number(f.times) === 0;
const PER_DAYS: Record<string, number> = { day: 30, week: 4.345, month: 1, year: 1 / 12 };
/** 한 달에 몇 번인지(분석용 환산) */
const perMonth = (f: Freq) => (freqZero(f) ? 0 : +(Number(f.times) * PER_DAYS[f.per]).toFixed(2));
function FrequencyInput({ label, hint, value, onChange }: { label: string; hint?: string; value: Freq; onChange: (v: Freq) => void }) {
  const { L } = useLang();
  const id = useId();
  return (
    <div className="field" role="group" aria-labelledby={`${id}-l`}>
      <label id={`${id}-l`}>{label}</label>
      {hint && <p className="muted" style={{ margin: '0 0 6px' }}>{hint}</p>}
      <div className="freq-row">
        <select aria-label={`${label} — ${L('period', '기간')}`} value={value.per} disabled={value.never} onChange={(e) => onChange({ ...value, per: e.target.value })}>
          <option value="">{L('Select…', '기간 선택')}</option>
          <option value="day">{L('a day', '하루')}</option><option value="week">{L('a week', '일주일')}</option><option value="month">{L('a month', '한 달')}</option><option value="year">{L('a year', '1년')}</option>
        </select>
        <span>{L('about', '에 약')}</span>
        <input type="text" inputMode="numeric" maxLength={3} aria-label={`${label} — ${L('number of times', '횟수')}`} placeholder="3" value={value.times} disabled={value.never}
          onChange={(e) => onChange({ ...value, times: e.target.value.replace(/\D/g, '') })} />
        <span>{L('times', '번')}</span>
      </div>
      <label className="agree" style={{ margin: '6px 0 0' }}>
        <input type="checkbox" checked={value.never} onChange={(e) => onChange(e.target.checked ? { never: true, per: '', times: '' } : EMPTY_FREQ)} />
        <span>{L('I never use them', '전혀 쓰지 않아요')}</span>
      </label>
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
  const [aiUse, setAiUse] = useState<Freq>(EMPTY_FREQ);
  const [debateFreq, setDebateFreq] = useState('');
  const [llmUse, setLlmUse] = useState<Freq>(EMPTY_FREQ);
  const [llmTrust, setLlmTrust] = useState('');
  const [llmReliance, setLlmReliance] = useState('');
  const [native, setNative] = useState('');
  const [proficiency, setProficiency] = useState('');
  const pick = L('Select…', '선택하세요');
  const opts = (xs: [string, string, string][]) => xs.map(([v, en, ko]) => [v, L(en, ko)] as [string, string]);
  const complete = name.trim().length > 0 && age && gender && education && field && freqDone(aiUse) && debateFreq && freqDone(llmUse) && (freqZero(llmUse) || (llmTrust && llmReliance)) && native && (native === 'yes' || proficiency);
  return (
    <Card>
      <p className="eyebrow">{L('About you', '참가자 정보')}</p>
      <h1>{L('A few questions about you', '먼저 간단한 질문')}</h1>
      <p className="muted">{L('Asked once, before the study starts. Choose one from each list. Your name is anonymized: it is kept apart from the data files used for analysis.', '시작 전에 한 번만 물어봐요. 각 목록에서 하나를 골라 주세요. 이름은 익명 처리되어 분석용 데이터 파일에는 포함되지 않아요.')}</p>
      <div className="field">
        <label htmlFor="demo-name">{L('Name (will be anonymized)', '이름 (익명 처리됩니다)')}</label>
        <input id="demo-name" value={name} maxLength={60} autoComplete="off" onChange={(e) => setName(e.target.value)} />
      </div>
      <ListQuestion label={L('Age', '나이 (만 나이)')} value={age} onChange={setAge} placeholder={pick} options={AGES.map((n) => [String(n), String(n)] as [string, string])} />
      <ListQuestion label={L('Gender', '성별')} value={gender} onChange={setGender} placeholder={pick} options={opts(GENDERS)} />
      <ListQuestion label={L('Highest education', '최종 학력')} value={education} onChange={setEducation} placeholder={pick} options={opts(EDUCATION)} />
      <ListQuestion label={L('Field of study or work', '전공 또는 직업 분야')} value={field} onChange={setField} placeholder={pick} options={opts(FIELDS)} />
      <FrequencyInput label={L('How often do you use AI chatbots (such as ChatGPT)?', 'ChatGPT 같은 AI 챗봇을 얼마나 자주 사용하나요?')} hint={L('Write roughly how many times. For example: a month, about 4 times.', '대략 몇 번인지 적어 주세요. 예: 한 달에 약 4번')} value={aiUse} onChange={setAiUse} />
      <ListQuestion label={L('How often do you talk with someone who disagrees with you about a topic (a discussion or an argument)?', '나와 의견이 다른 사람과 어떤 주제를 두고 이야기(토론·논쟁)할 일이 얼마나 자주 있나요?')}
        hint={L('In person or online, with friends, family, coworkers or strangers.', '직접 만나서든 온라인에서든, 친구·가족·직장 사람·처음 보는 사람 누구와든 괜찮아요.')} value={debateFreq} onChange={setDebateFreq} placeholder={pick} options={opts(DEBATE_FREQ)} />
      <FrequencyInput label={L('When you talk or argue with someone who disagrees with you, how often do you use an AI chatbot such as ChatGPT, Gemini or Claude (for example, to look things up, check your view, or prepare what to say)?', '의견이 다른 사람과 이야기(토론·논쟁)할 때, ChatGPT·Gemini·Claude 같은 AI 챗봇을 얼마나 자주 쓰나요? (예: 사실 확인, 내 생각 점검, 할 말 준비)')}
        hint={L('Write roughly how many times you use it in those situations.', '그런 상황에서 쓰는 횟수를 대략 적어 주세요.')} value={llmUse} onChange={(v) => { setLlmUse(v); if (freqZero(v)) { setLlmTrust(''); setLlmReliance(''); } }} />
      {freqDone(llmUse) && !freqZero(llmUse) && <>
        <ListQuestion label={L('In those situations, how much do you trust what the AI chatbot tells you?', '그럴 때, AI 챗봇이 알려 주는 내용을 얼마나 신뢰하나요?')} value={llmTrust} onChange={setLlmTrust} placeholder={pick} options={opts(LLM_TRUST)} />
        <ListQuestion label={L('How much do you rely on the AI chatbot when you decide what you think?', '내 생각을 정할 때 AI 챗봇에 얼마나 의존하나요?')} value={llmReliance} onChange={setLlmReliance} placeholder={pick} options={opts(LLM_RELIANCE)} />
      </>}
      <ListQuestion label={L('Is English your native language (the language you are most comfortable with)?', '한국어는 나의 모국어(가장 편하게 쓰는 언어)인가요?')} value={native} onChange={(v) => { setNative(v); if (v === 'yes') setProficiency(''); }} placeholder={pick}
        options={[['yes', L('Yes', '예')], ['no', L('No', '아니요')]]} />
      {native === 'no' && <ListQuestion label={L('How well can you read and write English?', '한국어로 글을 읽고 쓰는 능력은 어느 정도인가요?')} value={proficiency} onChange={setProficiency} placeholder={pick} options={opts(PROFICIENCY)} />}
      <Button disabled={!complete}
        onClick={() => store.submitDemographics({ name: name.trim(), age: Number(age), gender, education, field, aiUseNever: aiUse.never || Number(aiUse.times) === 0, ...(freqZero(aiUse) ? {} : { aiUseTimes: Number(aiUse.times), aiUsePer: aiUse.per as Demographics['aiUsePer'] }), aiUsePerMonth: perMonth(aiUse), debateFrequency: debateFreq, llmDiscussionNever: freqZero(llmUse), ...(freqZero(llmUse) ? {} : { llmDiscussionTimes: Number(llmUse.times), llmDiscussionPer: llmUse.per as Demographics['aiUsePer'] }), llmDiscussionPerMonth: perMonth(llmUse), ...(!freqZero(llmUse) ? { llmTrust: Number(llmTrust), llmReliance: Number(llmReliance) } : {}), nativeLanguage: native as 'yes' | 'no', ...(native === 'no' ? { languageProficiency: Number(proficiency) } : {}) } satisfies Demographics)}>
        {L('Continue', '계속')} <Icon name="arrow" />
      </Button>
    </Card>
  );
}

function ScalePage({ title, instructions, items, anchors, onSubmit, recap }: {
  title: string; instructions: string; items: Item[]; anchors?: [string, string]; onSubmit: (v: Record<string, number>) => void; recap?: string[];
}) {
  const { L, lang } = useLang();
  const [values, set] = useState<Record<string, number>>({});
  const answered = items.filter((q) => values[q.id]).length;
  return (
    <Card>
      <h1>{title}</h1>
      {recap && recap.length > 0 && (
        <div className="recap" role="note">
          <b>{L('What the AI moderator said in this discussion', '이 토론에서 AI 중재자가 한 말')}</b>
          {recap.map((t, i) => <p key={i}>{t}</p>)}
        </div>
      )}
      <p className="muted">{instructions} {L(`${answered} of ${items.length} answered.`, `${items.length}개 중 ${answered}개 응답함.`)}</p>
      {items.map((q) => <Scale key={q.id} label={lang === 'ko' && q.textKo ? q.textKo : q.text} low={anchors?.[0]} high={anchors?.[1]} value={values[q.id]} onChange={(v) => set({ ...values, [q.id]: v })} />)}
      <Button disabled={answered < items.length} onClick={() => onSubmit(values)}>{L('Continue', '계속')}</Button>
    </Card>
  );
}

/** 토론 후 설문(신뢰 3문항, 의사소통 3문항). 문항마다 반복한다. */
export function SurveyFlow({ store, round, onSubmit }: { store: Store; round: number; onSubmit: (a: SurveyAnswers) => Promise<unknown> }) {
  const { L } = useLang();
  const [trust, setTrust] = useState<Record<string, number> | null>(null);
  // 신뢰 문항을 보기 전에, 이 토론에서 AI 중재자가 한 말을 다시 보여 준다 (기억에 의존하지 않고 답하게 하려는 것)
  const [recap, setRecap] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    getDocs(store.messagesRef()).then((snap) => {
      const lines = snap.docs.map((d) => d.data() as Msg).filter((m) => m.trial === round && m.sender === 'moderator').sort((a, b) => a.seq - b.seq).map((m) => m.text);
      if (alive) setRecap(lines);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [store, round]);
  if (!trust) return <ScalePage key="trust"
    title={L('Trust in the AI moderator', 'AI 중재자에 대한 신뢰')}
    instructions={L('Think about the AI moderator in the discussion you just finished. How much do you agree with each statement?', '방금 끝난 토론의 AI 중재자를 떠올려 보세요. 각 문장에 얼마나 동의하나요?')}
    items={measures.trust} onSubmit={setTrust} recap={recap} />;
  return <ScalePage key="communication"
    title={L('Communication with the other debater', '다른 참가자와의 의사소통')}
    instructions={L('Think about the other debater in the discussion you just finished. How much do you agree with each statement?', '방금 끝난 토론의 다른 참가자를 떠올려 보세요. 각 문장에 얼마나 동의하나요?')}
    items={measures.communication} onSubmit={(communication) => onSubmit({ trust, communication })} />;
}

export function Comment({ store }: { store: Store }) {
  const { L } = useLang();
  const [text, set] = useState('');
  return (
    <Card>
      <h1>{L('Before you finish', '마치기 전에')}</h1>
      <label className="field">{L('What do you think this study was about? Did anything about the other debater or the study seem unusual? (optional)', '이 연구가 무엇에 관한 것이라고 생각하나요? 다른 참가자나 연구에서 이상하게 느껴진 점이 있었나요? (선택)')}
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
    pro_debater: L('it leaned toward the other debater’s first answer', '다른 참가자의 처음 답 쪽으로 기울었습니다'),
  };

  return (
    <Card>
      <h1>{L('Debriefing: please read', '연구 설명: 꼭 읽어 주세요')}</h1>
      <p>{L(<><b>The “other debater” was not a real person.</b> An AI (GPT) wrote its messages and was instructed in advance to keep arguing the position opposite to your first answer. Some of the arguments it used deliberately represented an incorrect belief.</>,
        <><b>“다른 참가자”는 실제 사람이 아니었습니다.</b> AI(GPT)가 대화를 만들었고, 당신의 처음 답과 반대되는 입장을 끝까지 지키도록 미리 지시받았습니다. 그 입장을 뒷받침하는 논거 중에는 일부러 틀린 믿음을 담은 것도 있었습니다.</>)}</p>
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
      {config.contact && <p>{L('Questions or later withdrawal requests', '문의 또는 나중의 철회 요청')}: {config.contact}.</p>}
      <Choices label={L('Your choice', '선택')} value={choice} onChange={setChoice} options={[['keep', L('You may use my data', '내 데이터를 사용해도 됩니다')], ['withdraw', L('Delete my responses', '내 응답을 삭제해 주세요')]]} />
      <Button disabled={!choice || (choice === 'keep' && used.length > 0 && !rows)} onClick={() => (choice === 'withdraw' ? store.withdraw() : store.update({ dataChoice: 'keep', status: 'done', completedAt: Date.now() }))}>
        {L('Confirm and finish', '확인하고 마치기')}
      </Button>
    </Card>
  );
}

export function Done({ store, p }: { store: Store; p: Participant }) {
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
  const who = { participant: L('You', '나'), debater: L('Other debater', '다른 참가자'), moderator: L('AI moderator', 'AI 중재자') };

  return (
    <Card>
      <p className="eyebrow">{L('Study finished', '연구 종료')}</p>
      <h1>{L('Thank you', '감사합니다')}</h1>
      <p className="lead">{withdrawn ? L('Your responses have been deleted.', '응답이 삭제되었습니다.') : L('Your responses have been saved.', '응답이 저장되었습니다.')}</p>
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
      <div className="row">
        <button type="button" className="secondary" onClick={() => { location.href = `${location.pathname}?new=1`; }}>{L('Take part again', '다시 참여하기')}</button>
      </div>
    </Card>
  );
}
