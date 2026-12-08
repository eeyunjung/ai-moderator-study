import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { signInWithEmailAndPassword, onAuthStateChanged } from 'firebase/auth';
import { collection, collectionGroup, doc, getDoc, getDocs, onSnapshot, setDoc, updateDoc } from 'firebase/firestore';
import { ADMIN_EMAIL, connect } from '../firebase';
import { ASSIGNMENTS, toCsv, type Assignment, type DataPhase } from '../logic';
import type { PublicConfig } from '../study/data';
import { Button, Card } from '../study/ui';
import study from '../../content/study.json';
import release from '../release.json';
import { Readiness } from './ReadinessPanel';
import { progressOf } from './progress';
import { TranslateToggle } from './translate';
import { conversationStats, screenStats } from './analytics';
import { balance, conditionComparison, messageRows, participantRows, trialRows, type Key, type MsgsBy, type Row, type StoredMsg } from './export';

const { auth, db } = connect('admin');

const ASSIGNMENT_LABEL: Record<Assignment, string> = {
  balanced_between: '참가자 간 · 세 조건 균등 무작위 (한 참가자 = 한 조건)',
  balanced_within: '참가자 내 · 한 참가자가 세 조건을 모두 경험 (순서 상쇄균형, 라운드 3)',
  neutral: '고정 · 모두 중립(neutral)',
  pro_participant: '고정 · 모두 참가자 편(pro_participant)',
  pro_debater: '고정 · 모두 토론자 편(pro_debater)',
};

function save(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const dot = name.lastIndexOf('.');
  const file = `${name.slice(0, dot)}_${new Date().toISOString().slice(0, 10)}${name.slice(dot)}`; // 날짜는 확장자 앞에
  Object.assign(document.createElement('a'), { href: url, download: file }).click();
  URL.revokeObjectURL(url);
}
const downloadCsv = (name: string, rows: Record<string, unknown>[]) => save(`${name}.csv`, toCsv(rows), 'text/csv;charset=utf-8');

export default function Admin() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  useEffect(() => onAuthStateChanged(auth, (u) => setSignedIn(!!u)), []);

  if (signedIn === null) return <main><Card><p>불러오는 중…</p></Card></main>;
  if (!signedIn)
    return (
      <main>
        <Card>
          <h1>연구자 로그인</h1>
          <label className="field">비밀번호 (ADMIN_LOGIN.txt)
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <Button disabled={!password} onClick={() => signInWithEmailAndPassword(auth, ADMIN_EMAIL, password)}>로그인</Button>
        </Card>
      </main>
    );
  return <Dashboard />;
}

type SortKey = 'oldest' | 'newest' | 'changed';
const signedOf = (j?: { answer?: string; confidence?: number }) => (j?.answer && typeof j.confidence === 'number' ? (j.answer === 'true' ? 1 : -1) * j.confidence : null);
/** 의견 변화량: 라운드마다 (토론 후 − 처음)의 부호 있는 확신도 차이 절댓값의 합. 참→거짓으로 뒤집으면 크게 잡힌다. */
const changeOf = (p: Row) => Object.values(p.trials ?? {}).reduce((sum, t) => {
  const a = signedOf(t.initial), b = signedOf(t.final);
  return a === null || b === null ? sum : sum + Math.abs(b - a);
}, 0);
const fmtTime = (ms?: number) => (ms ? new Date(ms).toLocaleString('ko-KR', { year: '2-digit', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '');
const endedMs = (p: Row) => (p as Row & { completedAt?: number; exitedAt?: number }).completedAt ?? (p as Row & { exitedAt?: number }).exitedAt;
const createdMs = (p: Row) => p.createdAt?.toDate?.().getTime?.() ?? 0;
const sortRows = (rows: Row[], by: SortKey) => [...rows].sort((a, b) => by === 'changed' ? changeOf(b) - changeOf(a) || createdMs(a) - createdMs(b) : by === 'newest' ? createdMs(b) - createdMs(a) : createdMs(a) - createdMs(b));
function SortSelect({ value, onChange }: { value: SortKey; onChange: (v: SortKey) => void }) {
  return (
    <label className="field sort">정렬
      <select value={value} onChange={(e) => onChange(e.target.value as SortKey)}>
        <option value="oldest">오래된순 (맨 아래가 최신)</option><option value="newest">최신순 (맨 위가 최신)</option><option value="changed">의견이 가장 많이 바뀐 순</option>
      </select>
    </label>
  );
}

function Dashboard() {
  const [people, setPeople] = useState<Row[] | null>(null);
  const [msgs, setMsgs] = useState<MsgsBy>({});
  const [key, setKey] = useState<Key>({});
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [draft, setDraft] = useState<PublicConfig | null>(null);
  const [filter, setFilter] = useState<'all' | DataPhase>('all');
  const [noJump, setNoJump] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [sortAll, setSortAll] = useState<SortKey>('oldest');
  const [sortHeld, setSortHeld] = useState<SortKey>('oldest');
  const [viewing, setViewing] = useState<string | null>(null);

  const [liveAt, setLiveAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  // 설정과 정답표는 한 번 읽고, 참가자와 대화는 실시간으로 구독한다 (참가자가 보내는 즉시 반영, 중간에 나가도 그때까지의 기록이 남는다).
  const load = async () => {
    const [answers, pub] = await Promise.all([getDocs(collection(db, 'answerKey')), getDoc(doc(db, 'config', 'public'))]);
    setKey(Object.fromEntries(answers.docs.map((d) => [d.id, d.data() as Key[string]])));
    setConfig(pub.data() as PublicConfig);
    setDraft(pub.data() as PublicConfig);
  };
  useEffect(() => {
    load().catch(() => setError('데이터를 읽을 수 없습니다. 연구자 계정인지 확인하세요.'));
    const fail = () => setError('실시간 연결에 문제가 있습니다. 페이지를 새로고침하세요.');
    const offPeople = onSnapshot(collection(db, 'participants'), (snap) => {
      setPeople(snap.docs.map((d) => ({ ...(d.data() as Row), id: d.id }))); setLiveAt(Date.now());
    }, fail);
    const offMsgs = onSnapshot(collectionGroup(db, 'messages'), (snap) => {
      const by: MsgsBy = {};
      for (const d of snap.docs) (by[d.ref.parent.parent!.id] ??= []).push(d.data() as StoredMsg);
      for (const list of Object.values(by)) list.sort((a, b) => a.trial - b.trial || a.seq - b.seq);
      setMsgs(by); setLiveAt(Date.now());
    }, fail);
    const tick = setInterval(() => setNow(Date.now()), 15_000);
    return () => { offPeople(); offMsgs(); clearInterval(tick); };
  }, []);

  // 이전 버전(데이터 구분이 없거나 다른 프로토콜 버전, 예: 7점 확신도) 기록은 따로 둔다.
  const { current, legacy } = useMemo(() => ({
    current: (people ?? []).filter((p) => p.phase && p.protocolVersion === study.version),
    legacy: (people ?? []).filter((p) => !(p.phase && p.protocolVersion === study.version)),
  }), [people]);
  // 보류 데이터: 쓰기 애매하거나 못 쓸 기록. 집계·내보내기에서 빠지고, 전체 백업에는 남는다.
  const held = current.filter((p) => p.held);
  const scoped = current.filter((p) => !p.held && (filter === 'all' || p.phase === filter) && !(noJump && p.pilotJumped));
  // 철회한 참가자의 응답은 분석 자료에서 제외한다.
  const usable = scoped.filter((p) => p.status !== 'withdrawn');

  if (error) return <main><Card><p className="error">{error}</p></Card></main>;
  if (!config || !draft || !people) return <main><Card><p>불러오는 중…</p></Card></main>;

  const within = draft.assignment === 'balanced_within';
  const rounds = within ? 3 : draft.rounds;
  const postOk = draft.postSec >= study.limits.postSecMin && draft.postSec <= study.limits.postSecMax;
  const dirty = JSON.stringify([draft.assignment, rounds, draft.preSec, draft.postSec, draft.phase, draft.studyOpen])
    !== JSON.stringify([config.assignment, config.rounds, config.preSec, config.postSec, config.phase, config.studyOpen]);
  const num = (v: string) => (v === '' ? 0 : Number(v));
  const saveConfig = async () => {
    if (draft.phase === 'main' && !(config.readinessOk && config.approvedReleaseId === release.release_id)) {
      setSaved('본 실험(main)으로 바꾸려면 아래 “본 실험 준비 점검”을 모두 통과하고 이 빌드를 동결·승인해야 합니다.'); return;
    }
    const patch = {
      studyOpen: draft.studyOpen, assignment: draft.assignment, rounds, preSec: draft.preSec, postSec: draft.postSec, phase: draft.phase,
      researcher: draft.researcher ?? '', contact: draft.contact ?? '', irb: draft.irb ?? '', retention: draft.retention ?? '', compensation: draft.compensation ?? '',
    };
    await setDoc(doc(db, 'config', 'public'), patch, { merge: true });
    setConfig({ ...config, ...patch });
    setDraft({ ...draft, rounds });
    setSaved('저장했습니다. 지금부터 새로 들어오는 참가자에게 적용됩니다.');
  };

  const url = location.origin;
  const viewed = people.find((p) => p.id === viewing);
  const set = (patch: Partial<PublicConfig>) => { setSaved(''); setDraft({ ...draft, ...patch }); };

  const renderRow = (p: Row, isHeld: boolean) => {
              
    const g = progressOf(p, msgs[p.id], now);
    return (
                  <tr key={p.id} className={viewing === p.id ? 'sel' : ''}>
                    <td><b>{p.demographics?.name || '(이름 없음)'}</b>{p.source === 'local_offline' && <span className="chip src-local" title={p.sourceNote}>로컬 진행 · 규칙 AI</span>}<br /><small className="muted">{p.code} · {p.phase}</small><br /><small className="muted">시작 {fmtTime(createdMs(p)) || '–'}<br />종료 {fmtTime(endedMs(p)) || (p.status === 'withdrawn' ? '철회' : '진행 중')}</small></td>
                    <td>{g.state}<br /><small className="muted">{g.where}</small></td>
                    {[0, 1, 2].map((r) => <td key={r} className="rcell"><RoundCell t={p.trials?.[`t${r}`]} key_={key} /></td>)}
                    <td><small className="muted">대화 {msgs[p.id]?.length ?? 0}개<br />{g.idleMin < 1 ? '방금' : `${g.idleMin}분 전`}</small><br /><button type="button" className="link" onClick={() => setViewing(viewing === p.id ? null : p.id)}>{viewing === p.id ? '닫기' : '자세히'}</button> <button type="button" className="link" onClick={() => void updateDoc(doc(db, 'participants', p.id), { held: !isHeld })}>{isHeld ? '되돌리기' : '보류로'}</button></td>
                  </tr>
                );
  };

  return (
    <div className="admin">
      <header><span>연구자 화면</span><TranslateToggle /><button type="button" className="link" onClick={() => void auth.signOut()}>로그아웃</button></header>
      <main>
        <div className="data-counts" role="status">
          <span><b>{current.filter((p) => !p.held && p.status !== 'withdrawn').length}</b>사용 데이터</span>
          <span><b>{held.length}</b>보류 데이터</span>
          <span><b>{people.length}</b>총 데이터</span>
          {people.length - current.filter((p) => !p.held && p.status !== 'withdrawn').length - held.length > 0 && <small className="muted">나머지 {people.length - current.filter((p) => !p.held && p.status !== 'withdrawn').length - held.length}명 = 철회 또는 이전 버전 기록</small>}
        </div>








        <Card wide>
          <h2>내보내기</h2>
          <div className="addr">
            <span>참가자 주소 <a href={url} target="_blank" rel="noreferrer">{url}</a></span>
            <span>연구자 주소 <a href={`${url}/admin`}>{url}/admin</a></span>
          </div>
          <p className="muted">아래 “진행 현황”의 보기 선택(전체/pilot/main)을 따릅니다. 철회한 데이터는 빠집니다. 전체 백업은 모든 기록을 그대로 담습니다.</p>
          <div className="export-row">
            <Button onClick={() => downloadCsv(`trials_${filter}`, trialRows(usable, key, msgs))}>라운드별 (CSV)</Button>
            <Button onClick={() => downloadCsv(`messages_${filter}`, messageRows(usable, msgs))}>대화 로그 (CSV)</Button>
            <Button onClick={() => downloadCsv(`participants_${filter}`, participantRows(usable))}>참가자·인구통계 (CSV)</Button>
            <Button secondary onClick={() => downloadCsv(`condition_comparison_${filter}`, comparisonRows(usable))}>조건 비교 (CSV)</Button>
            <Button secondary onClick={() => save('backup_all.json', JSON.stringify({ exportedAt: new Date().toISOString(), config, participants: people, messages: msgs }, null, 1), 'application/json')}>전체 백업 (JSON)</Button>
          </div>
        </Card>

        <Card wide>
          <h2>모든 데이터 <small className="muted">· 실시간{liveAt ? ` (마지막 수신 ${new Date(liveAt).toLocaleTimeString('ko-KR')})` : ''}</small></h2>
          <div className="legend">
            <span><b>읽는 법</b> 토론 전 답·확신도 <i>→</i> 토론 후 답·확신도 · 막대는 가운데에서 오른쪽이 <b>참</b>, 왼쪽이 <b>거짓</b>, 길수록 확신이 큼</span>
            <span><span className="chip ans is-true">참</span> <span className="chip ans is-false">거짓</span></span>
            <span><b>AI 중재자</b> <span className="chip cond-neutral">중립</span> <span className="chip cond-pp">참가자 편</span> <span className="chip cond-pd">토론자 편</span> = 라운드마다 중재자가 한 말</span>
          </div>
          <p className="muted">참가자가 보내는 즉시 갱신됩니다. 중간에 나가도 그때까지의 기록은 남습니다(철회를 직접 선택한 경우만 삭제).</p>
          <SortSelect value={sortAll} onChange={setSortAll} />
          <div className="table-wrap">
          <table className="data fixed">
            <colgroup>
              <col style={{ width: '13%' }} /><col style={{ width: '10%' }} />
              <col style={{ width: '23%' }} /><col style={{ width: '23%' }} /><col style={{ width: '23%' }} />
              <col style={{ width: '8%' }} />
            </colgroup>
            <thead>
              <tr><th>참가자</th><th>상태</th><th>1라운드</th><th>2라운드</th><th>3라운드</th><th>활동</th></tr>
            </thead>
            <tbody>
              {sortRows(scoped, sortAll).map((p) => renderRow(p, false))}
            </tbody>
          </table>
          </div>
          {viewed && (
            <div className="admin-transcript">
              <h3>{viewed.demographics?.name || '(이름 없음)'} <small className="muted">· {viewed.code}</small>{viewed.source === 'local_offline' && <span className="chip src-local">로컬 진행 · 규칙 AI</span>}</h3>{viewed.source === 'local_offline' && <p className="warn">{viewed.sourceNote}</p>}
              <details className="fold">
                <summary>인구통계 정보 보기</summary>
                {viewed.demographics ? (
                  <table className="kv"><tbody>
                    {([['이름', 'name'], ['나이', 'age'], ['성별', 'gender'], ['학력', 'education'], ['전공', 'field'], ['AI 챗봇 사용(한 달 환산 횟수)', 'aiUsePerMonth'], ['의견이 다른 사람과 이야기하는 빈도', 'debateFrequency'], ['의견이 다른 사람과 이야기할 때 AI 챗봇 사용(한 달 환산 횟수)', 'llmDiscussionPerMonth'], ['  신뢰(1–5)', 'llmTrust'], ['  의존(1–5)', 'llmReliance'], ['연구 언어가 모국어인가', 'nativeLanguage'], ['읽기·쓰기 능숙도(1–5, 모국어 아닐 때)', 'languageProficiency'], ['(구 문항) AI로 의견 정리', 'aiOpinionReasoning'], ['(구 문항) AI와 토론', 'aiDiscussion'], ['(구 문항) 언어 편안함', 'languageComfort']] as const).map(([label, k]) => (
                      <tr key={k}><th>{label}</th><td>{String(viewed.demographics![k] ?? '–')}</td></tr>
                    ))}
                  </tbody></table>
                ) : <p className="muted">아직 입력하지 않았습니다.</p>}
              </details>
              {Object.entries(viewed.trials ?? {}).sort().map(([k, t]) => (
                <div key={k}>
                  <p><b>{Number(k.slice(1)) + 1}라운드</b> · 중재자 <CondChip c={t.condition} /> · 주장 {t.claimId}({key[t.claimId]?.truth ? '참' : '거짓'})</p>
                  <Detail p={viewed} k={k} t={t} msgs={(msgs[viewed.id] ?? []).filter((m) => `t${m.trial}` === k)} />
                  <div className="chat transcript">
                    {(msgs[viewed.id] ?? []).filter((m) => `t${m.trial}` === k).map((m) => (
                      <div key={m.seq} className={`msg ${m.sender}`}>
                        <span className="who">{{ participant: '참가자', debater: '가상 토론자', moderator: 'AI 중재자' }[m.sender]} · {m.phase ?? ''}</span><p>{m.text}</p>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              {viewed.review && (
                <details className="fold" open>
                  <summary>사후 설문 (대화 다시 보기)</summary>
                  <table className="kv"><tbody>
                    {Object.entries(viewed.review).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => (
                      <tr key={k}><th>{k.startsWith('all_') ? `전체 ${k.slice(4).toUpperCase()}` : `${Number(k[1]) + 1}라운드 ${k.slice(3).toUpperCase()}`}</th><td>{v}</td></tr>
                    ))}
                  </tbody></table>
                </details>
              )}
              {viewed.comment && <p><b>자유 응답:</b> {viewed.comment}</p>}
            </div>
          )}
        </Card>

        <Card wide>
          <h2>보류 데이터 <small className="muted">· {held.length}명</small></h2>
          <p className="muted">쓰기 애매하거나 못 쓸 데이터를 모아 둡니다. 진행 현황·조건 비교·내보내기(CSV)에서 빠지고, 전체 백업(JSON)에는 남습니다. “되돌리기”로 다시 모든 데이터로 옮길 수 있습니다.</p>
          {held.length === 0 ? <p className="muted">보류한 데이터가 없습니다.</p> : (
            <>
            <SortSelect value={sortHeld} onChange={setSortHeld} />
            <div className="table-wrap">
              <table className="data fixed">
                <colgroup><col style={{ width: '13%' }} /><col style={{ width: '10%' }} /><col style={{ width: '23%' }} /><col style={{ width: '23%' }} /><col style={{ width: '23%' }} /><col style={{ width: '8%' }} /></colgroup>
                <thead><tr><th>참가자</th><th>상태</th><th>1라운드</th><th>2라운드</th><th>3라운드</th><th>활동</th></tr></thead>
                <tbody>{sortRows(held, sortHeld).map((p) => renderRow(p, true))}</tbody>
              </table>
            </div>
            </>
          )}
        </Card>

        <Card wide>
          <h2>진행 현황</h2>
          <p><b>지금 모집 중인 데이터 구분: {config.phase}</b> ({config.studyOpen ? '모집 열림' : '모집 닫힘'}) — 새 참가자는 이 구분으로 저장됩니다.</p>
          <p className="muted">저장된 기록: pilot {current.filter((p) => p.phase === 'pilot').length}명 · main {current.filter((p) => p.phase === 'main').length}명. 두 구분은 같은 DB에 따로 표시되어 저장되며, 구분을 바꿔도 이미 쌓인 기록은 지워지지 않습니다. 아래 “보기”와 내보내기 파일 이름(trials_pilot, trials_main 등)으로 구분해서 받으세요.</p>
          <label className="field">보기
            <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
              <option value="all">전체 (pilot + main)</option><option value="pilot">pilot만</option><option value="main">main만</option>
            </select>
          </label>
          <label className="agree" style={{ margin: '8px 0' }}><input type="checkbox" checked={noJump} onChange={(e) => setNoJump(e.target.checked)} /><span>파일럿 이동 메뉴로 단계를 건너뛴 기록 제외 ({current.filter((p) => p.pilotJumped).length}명)</span></label>
          <p>참가 {scoped.length}명 · 배정 {scoped.filter((p) => p.conditionOrder).length}명 · 완료 {scoped.filter((p) => p.status === 'done' && !p.exitedEarly).length}명 · 중도 이탈 {scoped.filter((p) => p.exitedEarly).length}명 · 철회 {scoped.filter((p) => p.status === 'withdrawn').length}명</p>
          <table>
            <thead><tr><th>조건</th><th>참가자</th><th>토론 수</th><th>완료</th><th>초기 정답률</th><th>토론 후 정답률</th><th>참 주장</th><th>거짓 주장</th></tr></thead>
            <tbody>
              {balance(usable, key).map((b) => (
                <tr key={b.condition}><td><CondChip c={b.condition} /></td><td>{b.participants}</td><td>{b.rounds}</td><td>{b.completed}</td><td>{b.accuracy}</td><td>{b.accuracy_final}</td><td>{b.trueClaims}</td><td>{b.falseClaims}</td></tr>
              ))}
            </tbody>
          </table>
          {legacy.length > 0 && <p className="muted">이전 프로토콜 버전(예: 7점 확신도)의 기록 {legacy.length}건은 위 집계와 내보내기에서 제외됩니다. 전체 백업(JSON)에는 포함됩니다.</p>}
          <div className="row"><Button secondary onClick={() => load()}>새로고침</Button></div>
        </Card>

        <Comparison rows={usable} />

        <Fold title="실험 설정" hint="모집 열기/닫기, 배정 방식, 토론 시간, 데이터 구분">
          <p>모집 상태: <b>{config.studyOpen ? '🟢 열림' : '⚪ 닫힘'}</b></p>
          <label className="field">조건 배정 방식
            <select value={draft.assignment} onChange={(e) => set({ assignment: e.target.value as Assignment })}>
              {ASSIGNMENTS.map((a) => <option key={a} value={a}>{ASSIGNMENT_LABEL[a]}</option>)}
            </select>
          </label>
          <div className="row">
            <label className="field">라운드(토론 횟수)
              <select value={rounds} disabled={within} onChange={(e) => set({ rounds: Number(e.target.value) })}>
                {[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label className="field">개입 전 토론(초)
              <input type="number" min={30} step={10} value={draft.preSec} onChange={(e) => set({ preSec: num(e.target.value) })} />
            </label>
            <label className="field">개입 후 토론(초)
              <input type="number" min={10} step={10} value={draft.postSec} onChange={(e) => set({ postSec: num(e.target.value) })} />
            </label>
            <label className="field">데이터 구분
              <select value={draft.phase} onChange={(e) => set({ phase: e.target.value as DataPhase })}>
                <option value="pilot">pilot (파일럿)</option>
                <option value="main">main (본 실험)</option>
              </select>
            </label>
          </div>
          {!postOk && <p className="warn">프로토콜은 개입 후 토론을 2–3분({study.limits.postSecMin}–{study.limits.postSecMax}초)으로 정했습니다. 본 실험(main)에서는 이 범위를 지키세요.</p>}
          {within && <p className="muted">참가자 내 설계에서는 라운드가 3으로 고정되고, 라운드마다 설문을 받습니다. 참가자 간·고정 설계는 마지막에 한 번 받습니다.</p>}
          <p className="muted">설정은 새로 시작하는 참가자부터 적용되고, 이미 배정된 참가자는 처음 설정을 유지합니다. 데이터에 설정이 함께 기록됩니다.</p>
          <div className="row">
            <Button secondary={draft.studyOpen} onClick={async () => {
              if (!draft.studyOpen && draft.phase === 'main' && !confirm(`본 실험 데이터로 모집을 엽니다. IRB 승인과 자료 검토가 끝났는지 확인하세요.\n(기존 pilot 기록 ${current.filter((p) => p.phase === 'pilot').length}건은 그대로 보존되고 main과 구분되어 저장됩니다.)`)) return;
              set({ studyOpen: !draft.studyOpen });
            }}>{draft.studyOpen ? '모집 닫기(저장 필요)' : '모집 열기(저장 필요)'}</Button>
            <Button disabled={!dirty && !saved && JSON.stringify([draft.researcher, draft.contact, draft.irb, draft.retention, draft.compensation]) === JSON.stringify([config.researcher, config.contact, config.irb, config.retention, config.compensation])} onClick={saveConfig}>설정 저장</Button>
          </div>
          {saved && <p>{saved}</p>}
        </Fold>

        <Readiness db={db} config={config} onChange={(patch) => { setConfig({ ...config, ...patch }); setDraft((d) => (d ? { ...d, ...patch } : d)); }} />

        <Fold title="동의서·디브리핑에 표시할 정보" hint="연구자, 연락처, IRB 번호, 보유 기간, 보상">
          {(['researcher', 'contact', 'irb', 'retention', 'compensation'] as const).map((k) => (
            <label className="field" key={k}>{{ researcher: '연구자 / 소속', contact: '연락처', irb: 'IRB 승인번호', retention: '개인정보 보유 기간 (예: 연구 종료 후 3년)', compensation: '참여 보상 (없으면 비워 둠)' }[k]}
              <input value={draft[k] ?? ''} onChange={(e) => set({ [k]: e.target.value })} />
            </label>
          ))}
          {(['researcher', 'contact', 'irb', 'retention'] as const).some((k) => !config[k]) && <p className="error">동의서 필수 항목 중 비어 있는 것이 있습니다: {(['researcher', 'contact', 'irb', 'retention'] as const).filter((k) => !config[k]).map((k) => ({ researcher: '연구자', contact: '연락처', irb: 'IRB 승인번호', retention: '보유 기간' }[k])).join(', ')}. 모집 전에 입력해 주세요.</p>}
          <p className="muted">위 “설정 저장”을 누르면 함께 저장됩니다.</p>
        </Fold>
      </main>
    </div>
  );
}

const fmt = (x: number, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : '–');

function comparisonRows(rows: Row[]) {
  const c = conditionComparison(rows);
  return [
    ...c.perCondition.map((r) => ({ kind: 'condition', condition: r.condition, n: r.trials, mean_directional_belief_change: r.meanDirectionalChange, sd: r.sdDirectionalChange, switch_rate: r.switchRate })),
    ...[{ label: 'primary: pro_debater - pro_participant', ...c.primary }, ...c.versusNeutral.map((x) => ({ label: `reference: ${x.a} - ${x.b}`, ...x }))]
      .map((x) => ({ kind: 'paired_difference', label: x.label, n: x.n, mean_diff: x.meanDiff, sd_diff: x.sdDiff, se: x.se, t: x.t, df: x.df })),
  ];
}

/** 조건 비교: 주요 종속변수는 방향성 신념 변화량, 보조는 판단 전환 비율. 주요 비교는 참가자 내 비교(토론자 편 vs 참가자 편), 기준은 중립. */
function Comparison({ rows }: { rows: Row[] }) {
  const c = conditionComparison(rows);
  const line = (label: string, x: typeof c.primary) => (
    <tr key={label}><td>{label}</td><td>{x.n}</td><td>{fmt(x.meanDiff)}</td><td>{fmt(x.se)}</td><td>{fmt(x.t, 2)} (df {Number.isFinite(x.df) ? x.df : '–'})</td></tr>
  );
  return (
    <Card wide>
      <h2>조건 비교</h2>
      <p className="muted">주요 종속변수: 방향성 신념 변화량(AI 토론자 쪽으로 이동한 %p, 클수록 토론자 쪽). 보조: 판단 전환 비율. 사전·사후 비공개 판단과 확신도에서 자동 계산합니다. 대응 t값은 참고용 기술통계이며 p값과 혼합모형 분석은 내려받은 데이터로 따로 합니다.</p>
      <table>
        <thead><tr><th>조건</th><th>토론 수</th><th>평균 방향성 변화(%p)</th><th>SD</th><th>판단 전환 비율</th></tr></thead>
        <tbody>
          {c.perCondition.map((r) => (
            <tr key={r.condition}><td>{r.condition}{r.condition === 'neutral' ? ' (기준)' : ''}</td><td>{r.trials}</td><td>{fmt(r.meanDirectionalChange)}</td><td>{fmt(r.sdDirectionalChange)}</td><td>{Number.isFinite(r.switchRate) ? `${Math.round(r.switchRate * 100)}%` : '–'}</td></tr>
          ))}
        </tbody>
      </table>
      <h3>참가자 내 비교 (참가자별 평균의 차이)</h3>
      <table>
        <thead><tr><th>비교</th><th>참가자 수</th><th>평균 차이(%p)</th><th>SE</th><th>대응 t</th></tr></thead>
        <tbody>
          {line('주요: 토론자 편 − 참가자 편', c.primary)}
          {c.versusNeutral.map((x) => line(`기준: ${x.a} − ${x.b}`, x))}
        </tbody>
      </table>
      <p className="muted">참가자 내 설계(세 조건을 모두 경험)에서만 비교 가능한 참가자가 생깁니다. 표시 값이 –이면 아직 해당 쌍을 모두 마친 참가자가 없는 것입니다.</p>
    </Card>
  );
}

/** 한 라운드의 시간·대화·주제어 상세 */
function Detail({ p, k, t, msgs }: { p: Row; k: string; t: Row['trials'][string]; msgs: StoredMsg[] }) {
  const round = Number(k.slice(1));
  const c = conversationStats(t.claimId, msgs, { openedAt: t.discussionOpenedAt, moderatorAt: t.moderatorAt, endAt: t.discussEndAt });
  const sec = (ms?: number) => (ms === undefined ? '–' : `${(ms / 1000).toFixed(1)}초`);
  const dwell = (st: string) => { const x = screenStats(p, `rounds-${round}-${st}`); return x.dwell_s === '' ? '–' : `${x.dwell_s}초${x.hidden_s ? ` (탭 이탈 ${x.hidden_s}초)` : ''}`; };
  const rows: [string, ReactNode][] = [
    ['토론 전 선택: 첫 조작까지 / 제출까지', `${sec(t.initial.firstTouchMs)} / ${sec(t.initial.rtMs)}`],
    ['토론 후 선택: 첫 조작까지 / 제출까지', `${sec(t.final?.firstTouchMs)} / ${sec(t.final?.rtMs)}`],
    ['화면별 머문 시간', `토론 전 ${dwell('new')} · 대화 ${dwell('discuss')} · 토론 후 ${dwell('final')} · 설문 ${dwell('survey')}`],
    ['대화 길이', `${c.conv_duration_s || '–'}초 (개입 전 ${c.conv_pre_s || '–'} / 후 ${c.conv_post_s || '–'}) · 메시지 ${c.conv_msgs_total}개(참가자 ${c.conv_msgs_participant}, 토론자 ${c.conv_msgs_debater}) · 단어 참가자 ${c.conv_words_participant} / 토론자 ${c.conv_words_debater}`],
    ['입력 행동', `첫 메시지까지 ${c.first_participant_msg_s || '–'}초 · 쓰는 데 평균 ${c.participant_compose_s_mean || '–'}초 · 읽고 쓰기 시작까지 평균 ${c.participant_latency_s_mean || '–'}초 · 키 ${c.participant_keys} / 지움 ${c.participant_deletes} / 붙여넣기 ${c.participant_pastes}`],
    ['토론자 답 지연(평균)', `${c.debater_reply_delay_s_mean || '–'}초 · 방식 AI ${c.ai_msgs_llm} / 규칙 ${c.ai_msgs_rules}`],
    ['주제어 묶음 (참가자 / 토론자)', `${c.keyword_groups_participant || '–'} / ${c.keyword_groups_debater || '–'}`],
    ['자주 나온 단어 (참가자)', String(c.top_words_participant || '–')],
    ['자주 나온 단어 (토론자)', String(c.top_words_debater || '–')],
  ];
  return (
    <table className="muted" style={{ fontSize: 13 }}>
      <tbody>{rows.map(([a, b]) => <tr key={a}><th style={{ textAlign: 'left', whiteSpace: 'nowrap' }}>{a}</th><td>{b}</td></tr>)}</tbody>
    </table>
  );
}


const ans = (a?: string) => (a === 'true' ? '참' : a === 'false' ? '거짓' : '–');
type Trial = Row['trials'][string];
type Judg = { answer?: string; confidence?: number } | undefined;
/** 참=+확신도, 거짓=−확신도 (−100 … +100) */
const signed = (j: Judg) => (j?.answer ? (j.answer === 'true' ? 1 : -1) * (j.confidence ?? 0) : undefined);
/** 가운데(0)에서 오른쪽=참(파랑), 왼쪽=거짓(빨강)으로 뻗는 막대 */
function Bar({ j }: { j: Judg; truth?: boolean }) {
  const v = signed(j);
  if (v === undefined) return <div className="dbar"><i className="mid" /></div>;
  return <div className="dbar"><i className="mid" /><b className={v >= 0 ? 'side-true' : 'side-false'} style={{ left: v >= 0 ? '50%' : `${50 + v / 2}%`, width: `${Math.abs(v) / 2}%` }} /></div>;
}
/** 한 라운드 한 칸: 주장·중재자, 토론 전 → 토론 후(화살표), 변화 문구, 막대 두 줄 */
function RoundCell({ t, key_ }: { t: Trial | undefined; key_: Key }) {
  if (!t) return <span className="muted">–</span>;
  const truth = key_[t.claimId]?.truth;
  const chip = (j: Judg, waiting: string) => {
    if (!j?.answer) return <span className="chip none">{waiting}</span>;
    return <span className={`chip ans ${j.answer === 'true' ? 'is-true' : 'is-false'}`}>{ans(j.answer)} {j.confidence ?? '?'}%</span>;
  };

  const a = signed(t.initial); const f = signed(t.final);
  const flipped = a !== undefined && f !== undefined && Math.sign(a) !== Math.sign(f);
  const d = a !== undefined && f !== undefined ? f - a : undefined;
  const note = d === undefined ? '' : flipped ? '입장이 바뀜' : d === 0 ? '변화 없음' : `${d > 0 ? '참' : '거짓'} 쪽으로 ${Math.abs(d)}%p`;
  return (
    <div className="rc">
      <div className="rc-top"><CondChip c={t.condition} /><small className="muted">{t.claimId} · 정답 {truth === undefined ? '–' : truth ? '참' : '거짓'}</small></div>
      <div className="rc-flow">{chip(t.initial, '–')}<span className={`arrow ${flipped ? 'flip' : ''}`}>→</span>{chip(t.final, '진행 중')}</div>
      {note && <small className={flipped ? 'flipnote' : 'muted'}>{note}</small>}
      <div className="bars"><small className="muted">전</small><Bar j={t.initial} /><small className="muted">후</small><Bar j={t.final} /></div>
    </div>
  );
}


const COND_KO: Record<string, string> = { neutral: '중립', pro_participant: '참가자 편', pro_debater: '토론자 편' };
const COND_CLS: Record<string, string> = { neutral: 'cond-neutral', pro_participant: 'cond-pp', pro_debater: 'cond-pd' };
function CondChip({ c }: { c: string }) { return <span className={`chip ${COND_CLS[c] ?? ''}`}>{COND_KO[c] ?? c}</span>; }

/** 접어 둘 수 있는 카드 */
function Fold({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <Card wide>
      <details className="fold">
        <summary><h2>{title}</h2>{hint && <small className="muted"> · {hint}</small>}</summary>
        {children}
      </details>
    </Card>
  );
}
