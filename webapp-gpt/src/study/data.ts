// 참가자 쪽 Firestore 접근
import { signInAnonymously } from 'firebase/auth';
import {
  collection, deleteDoc, deleteField, doc, getDoc, getDocFromServer, getDocs, runTransaction,
  serverTimestamp, setDoc, updateDoc, writeBatch,
} from 'firebase/firestore';
import { connect } from '../firebase';
import { clock, type ScreenSnap } from './clock';
import { expectedOrder, scoreTrial, type TrialScores, type Assignment, type Claim, type Condition, type DataPhase, type Lang, type Msg, type Phase, type Side } from '../logic';
import measures from '../../content/measures.json';
import study from '../../content/study.json';
import release from '../release.json';

export type Status = 'demographics' | 'instructions' | 'rounds' | 'survey' | 'review' | 'comment' | 'debrief' | 'done' | 'withdrawn';
/** 라운드 단계. 'public'·'reveal'은 공개 답변을 받던 이전 버전의 기록에만 남아 있다(새 참가자는 거치지 않는다). */
export type Step = 'discuss' | 'final' | 'public' | 'reveal' | 'survey' | 'done';
export interface Judgment { answer: Side; confidence: number; at: number;
  /** 화면이 뜬 뒤 제출까지 걸린 시간(ms) */ rtMs?: number;
  /** 화면이 뜬 뒤 첫 조작까지 걸린 시간(ms) */ firstTouchMs?: number;
  /** 조작 횟수 */ touches?: number }
/** name은 연구 기록용으로만 저장하고 내보내는 데이터 파일(CSV)에는 넣지 않는다(익명 처리). */
export interface Demographics {
  name: string; age: number; gender: string; education: string; field: string;
  /** AI 챗봇 사용 빈도(직접 입력): 전혀 쓰지 않음 / [기간]에 [횟수]번 / 한 달 환산 */ aiUseNever?: boolean; aiUseTimes?: number; aiUsePer?: 'day' | 'week' | 'month' | 'year'; aiUsePerMonth?: number;
  /** (이전 버전) AI 챗봇 사용 빈도 단계 */ aiUse?: string;
  /** 의견이 다른 사람과 이야기(토론·논쟁)하는 빈도 */ debateFrequency?: string;
  /** 의견이 다른 사람과 이야기할 때 AI 챗봇 사용 빈도(직접 입력) */ llmDiscussionNever?: boolean; llmDiscussionTimes?: number; llmDiscussionPer?: 'day' | 'week' | 'month' | 'year'; llmDiscussionPerMonth?: number;
  /** (이전 버전) 같은 질문의 단계형 답 */ llmDiscussionUse?: string;
  /** 위 사용자에게만: AI 챗봇 내용에 대한 신뢰 1–5 */ llmTrust?: number;
  /** 위 사용자에게만: AI 챗봇에 대한 의존 1–5 */ llmReliance?: number;
  /** 연구 언어가 모국어인가 */ nativeLanguage?: 'yes' | 'no';
  /** 모국어가 아닐 때만: 읽기·쓰기 능숙도 1–5 */ languageProficiency?: number;
  /** 이전 버전(구 문항) 기록 호환용 */ aiOpinionReasoning?: string; aiDiscussion?: string; languageComfort?: number;
}
export interface SurveyAnswers { trust: Record<string, number>; communication: Record<string, number>; /** 이전 버전 기록에만 있음 */ manipulationCheck?: string }
export interface Trial {
  claimId: string;
  /** 배정표(무작위 균형 배정)가 정한 중재자 조건 */ condition: Condition;
  /** (2026-12-06 하루 동안 쓴 맥락 선택 방식의 흔적) 그때 배정표가 예정했던 조건 */ conditionPlanned?: Condition;
  step: Step;
  startedAt: number;
  initial: Judgment;
  final?: Judgment;
  /** 공개 답변(True/False). 토론자의 공개 답변은 토론자의 입장(참가자의 처음 판단과 반대)이다. */
  /** (이전 버전) 공개 답변 */ public?: { answer: Side; debaterAnswer: Side; at: number; rtMs?: number; firstTouchMs?: number; touches?: number };
  /** 토론 전·후 비공개 판단에서 자동 산출한 점수 */
  scores?: TrialScores;
  survey?: SurveyAnswers;
  /** 시간이 끝났을 때 쓰다 만 글 (잃지 않도록 보관) */
  unsentDraft?: string;
  /** 이 라운드의 화면별 측정값은 participant.screenLog 에 있다 */
  moderatorForced?: boolean;
  interventionEarliestAt?: number; interventionDelayMs?: number; interventionCount?: number;
  technicalFlags?: Record<string, number>;
  discussionOpenedAt?: number;
  moderatorAt?: number;
  discussEndAt?: number;
}
export interface Participant {
  phase: DataPhase;
  code: string;
  /** 처음 연 화면 언어 */ lang?: Lang;
  status: Status;
  contentVersion: string;
  surveyVersion: string;
  protocolVersion: string;
  slot?: number;
  assignment?: Assignment;
  conditionOrder?: Condition[];
  claimIds?: string[];
  rounds?: number;
  preSec?: number;
  postSec?: number;
  round: number;
  trials: Record<string, Trial>;
  demographics?: Demographics;
  comment?: string;
  /** 사후 설문(대화 다시 보기) 답: t0_q1…t2_q6(라운드별), all_q7…all_q9(전체) */ review?: Record<string, string>;
  exitedEarly?: boolean;
  /** 나가기를 누른 시각과 그때의 위치 (그때까지의 기록은 보존된다) */ exitedAt?: number; exitStage?: { status: string; round: number; step: string | null };
  /** 접속 환경 (처음 접속 때 한 번) */
  device?: Record<string, unknown>;
  /** 연구자가 보류함(쓰기 애매하거나 못 쓸 데이터). 집계·CSV에서 제외 */ held?: boolean;
  /** [파일럿 전용] 이동 메뉴로 단계를 건너뛴 기록 (본 실험에서는 없어야 함) */ pilotJumped?: boolean;
  /** 동의 기록 (버전, 항목별 동의, 서명 이름) */ consent?: { version: string; adult: boolean; read: boolean; privacy: boolean; deception: boolean; quotes: boolean; signedName: string; lang: Lang };
  /** 같은 브라우저의 반복 참여를 묶는 임의 번호와 회차 */ personKey?: string; sessionNo?: number;
  /** 동의 화면에 머문 시간(ms) */ consentDwellMs?: number | null;
  /** 화면별 머문 시간 기록 */
  screenLog?: Record<string, ScreenSnap>;
  dataChoice?: 'keep' | 'withdraw';
  /** 'local_offline': 로컬(오프라인 규칙 기반 버전)에서 진행하고 GPT 어드민에 옮겨 붙인 기록. 이 버전의 AI는 GPT가 아니라 규칙 엔진이다. */ source?: 'local_offline';
  sourceNote?: string;
  releaseId?: string; frontendBuildId?: string; environment?: string; configSnapshot?: Record<string, unknown>;
  assignmentMethod?: string; plannedClaimOrder?: string[]; plannedConditionOrder?: Condition[];
}
export interface PublicConfig {
  studyOpen: boolean; phase: DataPhase; assignment: Assignment; rounds: number; preSec: number; postSec: number;
  claimIds: string[]; contentVersion: string; approvedReleaseId?: string; readinessOk?: boolean; researcher?: string; contact?: string; irb?: string; retention?: string; compensation?: string;
}

export type Store = ReturnType<typeof createStore>;
/** [파일럿 전용] 이동 대상: 인구통계, 안내, 라운드별 단계, 자유 응답, 설명 화면 */
export type PilotTarget = 'demographics' | 'instructions' | `r${number}-${'new' | 'discuss' | 'final' | 'survey'}` | 'comment' | 'debrief';

/** 선택까지 걸린 시간 */
const judgTiming = () => {
  const out: { rtMs?: number; firstTouchMs?: number; touches?: number } = {};
  const e = clock.elapsed();
  if (e !== undefined) out.rtMs = e;
  const f = clock.firstTouchMs();
  if (f !== undefined) out.firstTouchMs = f;
  out.touches = clock.snapshot()?.touches ?? 0;
  return out;
};
/** 같은 사람이 여러 번 참여할 때 분석에서 묶을 수 있도록 이 브라우저에만 저장한 임의 번호와 회차 (이름·계정과 무관) */
function returning() {
  try {
    const key = localStorage.getItem('personKey') ?? crypto.randomUUID();
    const n = Number(localStorage.getItem('sessionCount') ?? '0') + 1;
    localStorage.setItem('personKey', key);
    localStorage.setItem('sessionCount', String(n));
    return { personKey: key.slice(0, 8), sessionNo: n };
  } catch { return {}; }
}
/** 접속 환경: 개인을 식별하지 않는 값만 (IP 주소는 수집하지 않는다) */
const deviceInfo = () => ({
  userAgent: navigator.userAgent, platform: navigator.platform, language: navigator.language, languages: [...navigator.languages],
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, tzOffsetMin: new Date().getTimezoneOffset(),
  screen: `${screen.width}x${screen.height}`, viewport: `${innerWidth}x${innerHeight}`, pixelRatio: devicePixelRatio, touch: navigator.maxTouchPoints > 0,
});

/** 저장이 서버에 확정되면 알린다: 화면이 실시간 연결 없이도 최신 상태를 다시 읽을 수 있게 한다. */
export const saved = new EventTarget();

export function createStore() {
  const { auth, db } = connect('main');
  const uid = () => auth.currentUser!.uid;
  const me = () => doc(db, 'participants', uid());
  const read = async <T,>(col: string, id: string) => (await getDoc(doc(db, col, id))).data() as T;

  /** 여러 명이 동시에 배정받으면 밀린 쪽은 규칙에서 거절되므로, 잠시 뒤 다시 시도한다. */
  async function claimSlot(): Promise<number> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await runTransaction(db, async (tx) => {
          const mine = (await tx.get(me())).data() as Participant;
          if (mine.slot !== undefined) return mine.slot;
          const counter = doc(db, 'config', 'counter');
          const next = (await tx.get(counter)).data()!.next as number;
          tx.update(counter, { next: next + 1 });
          tx.update(me(), { slot: next });
          return next;
        });
      } catch (e) {
        if (attempt >= 7) throw e;
        await new Promise((r) => setTimeout(r, 200 + Math.random() * 400 * (attempt + 1)));
      }
    }
  }

  return {
    db,
    me,
    /** fresh=true 이면 지금 기기의 이전 참가 기록과 연결을 끊고 새 참가자로 시작한다. */
    async signIn(fresh = false) {
      await auth.authStateReady();
      if (fresh && auth.currentUser) await auth.signOut();
      if (!auth.currentUser) await signInAnonymously(auth);
    },
    publicConfig: () => read<PublicConfig>('config', 'public'),
    claim: (id: string) => read<Claim>('claims', id),
    answer: (id: string) => read<{ truth: boolean; evidence: string; evidenceKo?: string; source: string; sourceUrl?: string }>('answerKey', id),
    closing: async (c: Condition) => (await read<{ closing: string; closingKo?: string }>('moderator', c)),

    /** 동의 후 참가자 기록을 만든다. 데이터 구분(pilot/main)은 어드민 설정을 따르고 참가자에게는 보이지 않는다. */
    async join(config: PublicConfig, lang: Lang, consent?: { version: string; adult: boolean; read: boolean; privacy: boolean; deception: boolean; quotes: boolean; signedName: string }) {
      if (!config.studyOpen) throw new Error('The study is not open.');
      await setDoc(me(), {
        phase: config.phase,
        lang,
        code: Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[b % 31]).join(''),
        status: 'demographics',
        contentVersion: config.contentVersion,
        surveyVersion: measures.version,
        protocolVersion: study.version,
        round: 0,
        trials: {},
        createdAt: serverTimestamp(),
        consentedAt: serverTimestamp(),
        ...(consent ? { consent: { ...consent, lang } } : {}),
        device: deviceInfo(),
        ...returning(),
        consentDwellMs: clock.elapsed() ?? null,
        // 세션 시작 시점의 설정 snapshot (이후 실제 요청 설정과 비교한다)
        releaseId: release.release_id,
        frontendBuildId: release.release_id,
        environment: config.phase,
        configSnapshot: release,
      });
      saved.dispatchEvent(new Event('saved')); // 실시간 연결이 막혀도 동의 후 바로 다음 화면으로 넘어가게
    },

    /**
     * [파일럿 전용 — 본 실험 전에 이 함수와 PilotMenu.tsx, Study.tsx의 PilotMenu 한 줄을 지운다]
     * 원하는 단계로 이동한다. 건너뛴 단계에는 임의의 응답(처음 True/70%, 나중 False/60%)을 채우고 pilotJumped 표시를 남긴다.
     */
    async pilotJump(target: PilotTarget) {
      let cur = (await getDocFromServer(me())).data() as Participant;
      if (target === 'demographics' || target === 'instructions') return this.update({ status: target, pilotJumped: true });
      if (target === 'comment' || target === 'debrief') return this.update({ status: target, pilotJumped: true });
      if (!cur.conditionOrder) { await this.start(); cur = (await getDocFromServer(me())).data() as Participant; }
      const m = /^r(\d+)-(\w+)$/.exec(target)!;
      const r = Number(m[1]);
      const step = m[2];
      const now = Date.now();
      const path = `trials.t${r}`;
      if (step === 'new') return this.update({ status: 'rounds', round: r, [path]: deleteField(), pilotJumped: true });
      const initial = { answer: 'true' as Side, confidence: 70, at: now };
      const trial: Record<string, unknown> = { claimId: cur.claimIds![r], condition: cur.conditionOrder![r], startedAt: now, initial, step };
      if (step !== 'discuss') {
        trial.discussionOpenedAt = now - (cur.preSec! + cur.postSec!) * 1000;
        trial.moderatorAt = now - cur.postSec! * 1000;
        trial.discussEndAt = now;
      }
      if (step === 'survey') {
        const final = { answer: 'false' as Side, confidence: 60, at: now };
        trial.final = final; trial.scores = scoreTrial(initial, final);
      }
      return this.update({ status: 'rounds', round: r, [path]: trial, pilotJumped: true });
    },

    /** 화면별 머문 시간 기록 (실패해도 연구 진행에는 영향 없다) */
    logScreen(snap: ScreenSnap) {
      const k = `${snap.key.replace(/[^A-Za-z0-9_-]/g, '_')}_${snap.shownAt}`;
      // Firestore는 undefined 값을 거부하므로 값이 있는 항목만 저장하고, 실패해도 화면은 멈추지 않게 한다.
      const clean = Object.fromEntries(Object.entries(snap).filter(([, v]) => v !== undefined));
      try { return updateDoc(me(), { [`screenLog.${k}`]: clean, updatedAt: serverTimestamp() }).catch(() => {}); } catch { return Promise.resolve(); }
    },
    update: async (patch: Record<string, unknown>) => { await updateDoc(me(), { ...patch, updatedAt: serverTimestamp() }); saved.dispatchEvent(new Event('saved')); },

    /** 조건·주장 배정. 어드민 설정에 따라 정해지며 새로고침해도 같다. */
    async start() {
      for (let attempt = 0; ; attempt++) {
        const p = (await getDocFromServer(me())).data() as Participant;
        if (p.conditionOrder) break;
        try {
          const slot = p.slot ?? (await claimSlot());
          const cfg = (await getDocFromServer(doc(db, 'config', 'public'))).data() as PublicConfig;
          const s = (await getDocFromServer(doc(db, 'slots', String(slot)))).data() as { single: Condition; order: Condition[]; claimIds: string[] };
          await updateDoc(me(), {
            assignment: cfg.assignment,
            conditionOrder: expectedOrder(cfg.assignment, s),
            claimIds: s.claimIds,
            rounds: cfg.rounds,
            preSec: cfg.preSec,
            postSec: cfg.postSec,
            assignedAt: serverTimestamp(),
            assignmentMethod: 'slot-blocks-v1',
            plannedClaimOrder: s.claimIds,
            plannedConditionOrder: expectedOrder(cfg.assignment, s),
          });
          break;
        } catch (e) {
          if (attempt >= 3) throw e; // 어드민이 설정을 막 바꿨다면 다시 읽고 시도한다.
          await new Promise((r) => setTimeout(r, 400));
        }
      }
      await this.update({ status: 'rounds', round: 0 });
    },

    /** 토론 전 판단(True/False)과 확신도(1–7)를 저장하고 토론 단계로 간다. */
    async answerInitial(p: Participant, answer: Side, confidence: number) {
      const round = p.round;
      await this.update({
        [`trials.t${round}`]: {
          claimId: p.claimIds![round], condition: p.conditionOrder![round], step: 'discuss', startedAt: Date.now(),
          initial: { answer, confidence, at: Date.now(), ...judgTiming() },
        },
      });
    },

    startDiscussion(round: number) {
      const ref = me();
      return runTransaction(db, async (tx) => {
        const p = (await tx.get(ref)).data() as Participant;
        const t = p.trials[`t${round}`];
        if (p.status !== 'rounds' || p.round !== round || t?.step !== 'discuss') throw new Error('This discussion has ended.');
        if (t.discussionOpenedAt === undefined) tx.update(ref, { [`trials.t${round}.discussionOpenedAt`]: Date.now(), updatedAt: serverTimestamp() });
      }).then((r) => { saved.dispatchEvent(new Event('saved')); return r; });
    },

    /** 중재자 개입이 화면에 나온 시각. 개입 후 토론 시간의 기준이 된다. 예정(가능해진) 시각과 실제 시각의 차이도 함께 남긴다. */
    recordModerator(round: number, at: number, forced = false) {
      const ref = me();
      return runTransaction(db, async (tx) => {
        const p = (await tx.get(ref)).data() as Participant;
        const t = p.trials[`t${round}`];
        if (p.status === 'rounds' && p.round === round && t?.step === 'discuss' && t.moderatorAt === undefined) {
          const scheduledAt = t.discussionOpenedAt === undefined ? undefined : t.discussionOpenedAt + p.preSec! * 1000;
          tx.update(ref, {
            [`trials.t${round}.moderatorAt`]: at, [`trials.t${round}.interventionCount`]: 1,
            ...(scheduledAt !== undefined ? { [`trials.t${round}.interventionEarliestAt`]: scheduledAt, [`trials.t${round}.interventionDelayMs`]: at - scheduledAt } : {}),
            ...(forced ? { [`trials.t${round}.moderatorForced`]: true } : {}), updatedAt: serverTimestamp(),
          });
        }
      }).then((r) => { saved.dispatchEvent(new Event('saved')); return r; });
    },

    /**
     * 서버가 만든 생성 기록을 연구 저장소에 추가한다 (추가만 가능, 수정 불가: 보안 규칙).
     * 저장 실패는 false로 알려, 호출한 쪽이 본 실험에서는 진행을 멈출 수 있게 한다.
     */
    async logGeneration(record: Record<string, unknown>): Promise<boolean> {
      const id = String(record.gen_id ?? '');
      if (!id) return false;
      const ref = doc(db, 'participants', uid(), 'llmLog', id);
      try { if ((await getDoc(ref)).exists()) return true; } catch { /* 아래에서 쓰기를 시도 */ }
      for (let i = 0; i < 2; i++) {
        try { await setDoc(ref, { ...record, loggedAtClient: Date.now(), loggedAt: serverTimestamp() }); return true; }
        catch { await new Promise((r) => setTimeout(r, 400)); }
      }
      return false;
    },
    /** 화면에 실제로 그려진 뒤 클라이언트가 보내는 노출 확인. 이 기록이 없으면 노출은 unknown이다. */
    ackDisplay(genId: string, seq: number, round: number, text: string) {
      return setDoc(doc(db, 'participants', uid(), 'displayLog', genId), { gen_id: genId, round, seq, displayed_text: text, displayedAtClient: Date.now(), displayedAt: serverTimestamp() }).catch(() => {});
    },
    /** 라운드의 기술적 실패 표시(분석에서 제외 기준으로 쓴다). 예: fallback_used, log_write_failed */
    flagRound(round: number, flag: string) {
      return updateDoc(me(), { [`trials.t${round}.technicalFlags.${flag.replace(/[^A-Za-z0-9_]/g, '_')}`]: Date.now(), updatedAt: serverTimestamp() }).catch(() => {});
    },

    /** 개입 후 토론 시간이 지나면 토론 후 판단 단계로 간다. 쓰다 만 글이 있으면 잃지 않도록 함께 저장한다. */
    finishDiscussion(round: number, unsentDraft = '') {
      const ref = me();
      return runTransaction(db, async (tx) => {
        const p = (await tx.get(ref)).data() as Participant;
        const t = p.trials[`t${round}`];
        if (p.status !== 'rounds' || p.round !== round || t?.step !== 'discuss') return;
        if (t.moderatorAt === undefined || Date.now() < t.moderatorAt + p.postSec! * 1000) throw new Error('Discussion time has not ended.');
        tx.update(ref, {
          [`trials.t${round}.discussEndAt`]: Date.now(),
          [`trials.t${round}.step`]: 'final',
          ...(unsentDraft.trim() ? { [`trials.t${round}.unsentDraft`]: unsentDraft.slice(0, 1500) } : {}),
          updatedAt: serverTimestamp(),
        });
      }).then((r) => { saved.dispatchEvent(new Event('saved')); return r; });
    },

    /** 인구통계 설문 (시작 전 한 번) */
    submitDemographics(d: Demographics) {
      return this.update({ demographics: d, status: 'instructions' });
    },

    /** 토론 후 판단(참/거짓)과 확신도. 이 시점에 점수를 자동 산출해 함께 기록하고, 바로 설문으로 넘어간다. */
    submitFinal(p: Participant, answer: Side, confidence: number) {
      const round = p.round;
      const initial = p.trials[`t${round}`].initial;
      const final = { answer, confidence, at: Date.now(), ...judgTiming() };
      return this.update({
        [`trials.t${round}.final`]: final,
        [`trials.t${round}.scores`]: scoreTrial(initial, final),
        [`trials.t${round}.step`]: 'survey',
      });
    },

    /** 토론 후 설문(신뢰 3, 의사소통 3, 중재자 입장 점검). 문항마다 반복하고, 마지막 문항이면 자유 응답으로 간다. */
    submitSurvey(p: Participant, answers: SurveyAnswers) {
      const round = p.round;
      return this.update({
        [`trials.t${round}.survey`]: answers,
        [`trials.t${round}.step`]: 'done',
        ...(round + 1 >= p.rounds! ? { status: 'review' } : { round: round + 1 }),
      });
    },

    /** 사후 설문 한 문항 저장 (문항마다 바로 저장하므로 중간에 닫아도 답한 데까지 남는다) */
    saveReview(key: string, text: string) { return this.update({ [`review.${key}`]: text }); },
    finishReview() { return this.update({ status: 'comment' }); },

    messagesRef: () => collection(db, 'participants', uid(), 'messages'),
    /** 문서 id가 정해져 있어 같은 발화가 두 번 저장되지 않는다. */
    send: (m: Msg & { phase: Phase; lang: Lang }) => setDoc(doc(db, 'participants', uid(), 'messages', `t${m.trial}_${String(m.seq).padStart(3, '0')}`), { ...m, at: serverTimestamp() }),

    /** 데이터 철회: 대화와 응답을 삭제하고 빈 기록만 남긴다. */
    async withdraw() {
      const msgs = await getDocs(collection(db, 'participants', uid(), 'messages'));
      await Promise.all(msgs.docs.map((d) => deleteDoc(d.ref)));
      for (const sub of ['llmLog', 'displayLog']) await Promise.all((await getDocs(collection(db, 'participants', uid(), sub))).docs.map((d) => deleteDoc(d.ref)));
      const gone = ['trials', 'demographics', 'comment', 'review', 'conditionOrder', 'claimIds'];
      const batch = writeBatch(db);
      batch.update(me(), { ...Object.fromEntries(gone.map((k) => [k, deleteField()])), status: 'withdrawn', dataChoice: 'withdraw', updatedAt: serverTimestamp() });
      await batch.commit();
    },
  };
}
