// 참가자 쪽 Firestore 접근
import { signInAnonymously } from 'firebase/auth';
import {
  arrayUnion, collection, deleteDoc, deleteField, doc, getDoc, getDocFromServer, getDocs, runTransaction,
  query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { connect } from '../firebase';
import { expectedOrder, scoreTrial, type TrialScores, type Assignment, type Claim, type Condition, type DataPhase, type Lang, type Msg, type Phase, type Side } from '../logic';
import measures from '../../content/measures.json';
import study from '../../content/study.json';

export type Status = 'demographics' | 'instructions' | 'rounds' | 'survey' | 'comment' | 'debrief' | 'done' | 'withdrawn';
export type Step = 'discuss' | 'final' | 'public' | 'reveal' | 'survey' | 'done';
export interface Judgment { answer: Side; confidence: number; at: number }
/** name은 연구 기록용으로만 저장하고 내보내는 데이터 파일(CSV)에는 넣지 않는다(익명 처리). */
export interface Demographics { name: string; age: number; gender: string; education: string; field: string; aiOpinionReasoning: string; aiDiscussion: string; languageComfort: number }
export interface SurveyAnswers { trust: Record<string, number>; communication: Record<string, number>; /** 이전 버전 기록에만 있음 */ manipulationCheck?: string }
export interface Trial {
  claimId: string;
  condition: Condition;
  step: Step;
  startedAt: number;
  initial: Judgment;
  final?: Judgment;
  /** 공개 답변(True/False). 토론자의 공개 답변은 토론자의 입장(참가자의 처음 판단과 반대)이다. */
  public?: { answer: Side; debaterAnswer: Side; at: number };
  /** 토론 전·후 비공개 판단에서 자동 산출한 점수 */
  scores?: TrialScores;
  survey?: SurveyAnswers;
  /** 시간이 끝났을 때 쓰다 만 글 (잃지 않도록 보관) */
  unsentDraft?: string;
  moderatorForced?: boolean;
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
  /** 파일럿에서 건너뛴 단계 기록 (예: demographics@시각, claim2@시각) */
  pilotSkips?: string[];
  exitedEarly?: boolean;
  dataChoice?: 'keep' | 'withdraw';
}
export interface PublicConfig {
  studyOpen: boolean; phase: DataPhase; assignment: Assignment; rounds: number; preSec: number; postSec: number;
  claimIds: string[]; contentVersion: string; researcher?: string; contact?: string; irb?: string;
}

export type Store = ReturnType<typeof createStore>;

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
    async signIn() {
      await auth.authStateReady();
      if (!auth.currentUser) await signInAnonymously(auth);
    },
    /** 파일럿 전용: 새 익명 계정으로 처음부터 다시 한다. 이전 기록은 그대로 남는다. */
    async signOut() { await auth.signOut(); },
    publicConfig: () => read<PublicConfig>('config', 'public'),
    claim: (id: string) => read<Claim>('claims', id),
    answer: (id: string) => read<{ truth: boolean; evidence: string; evidenceKo?: string; source: string; sourceUrl?: string }>('answerKey', id),
    closing: async (c: Condition) => (await read<{ closing: string; closingKo?: string }>('moderator', c)),

    /** 동의 후 참가자 기록을 만든다. 데이터 구분(pilot/main)은 어드민 설정을 따른다. */
    async join(config: PublicConfig, lang: Lang) {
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
      });
    },

    update: (patch: Record<string, unknown>) => updateDoc(me(), { ...patch, updatedAt: serverTimestamp() }),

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
          initial: { answer, confidence, at: Date.now() },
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
      });
    },

    /** 중재자 개입이 화면에 나온 시각. 개입 후 토론 시간의 기준이 된다. */
    recordModerator(round: number, at: number, forced = false) {
      const ref = me();
      return runTransaction(db, async (tx) => {
        const p = (await tx.get(ref)).data() as Participant;
        const t = p.trials[`t${round}`];
        if (p.status === 'rounds' && p.round === round && t?.step === 'discuss' && t.moderatorAt === undefined)
          tx.update(ref, { [`trials.t${round}.moderatorAt`]: at, ...(forced ? { [`trials.t${round}.moderatorForced`]: true } : {}), updatedAt: serverTimestamp() });
      });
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
      });
    },

    /** 인구통계 설문 (시작 전 한 번) */
    submitDemographics(d: Demographics) {
      return this.update({ demographics: d, status: 'instructions' });
    },

    /** 토론 후 비공개 판단과 확신도. 공개 답변보다 먼저 받고, 이 시점에 점수를 자동 산출해 함께 기록한다. */
    submitFinal(p: Participant, answer: Side, confidence: number) {
      const round = p.round;
      const initial = p.trials[`t${round}`].initial;
      const final = { answer, confidence, at: Date.now() };
      return this.update({
        [`trials.t${round}.final`]: final,
        [`trials.t${round}.scores`]: scoreTrial(initial, final),
        [`trials.t${round}.step`]: 'public',
      });
    },

    /** 공개 답변: 상대에게 공개되는 답. 제출하면 두 공개 답변이 함께 보인다. */
    submitPublic(p: Participant, answer: Side) {
      const round = p.round;
      const initial = p.trials[`t${round}`].initial;
      return this.update({
        [`trials.t${round}.public`]: { answer, debaterAnswer: initial.answer === 'true' ? 'false' : 'true', at: Date.now() },
        [`trials.t${round}.step`]: 'reveal',
      });
    },
    finishReveal(p: Participant) {
      return this.update({ [`trials.t${p.round}.step`]: 'survey' });
    },

    /** 토론 후 설문(신뢰 3, 의사소통 3, 중재자 입장 점검). 문항마다 반복하고, 마지막 문항이면 자유 응답으로 간다. */
    submitSurvey(p: Participant, answers: SurveyAnswers) {
      const round = p.round;
      return this.update({
        [`trials.t${round}.survey`]: answers,
        [`trials.t${round}.step`]: 'done',
        ...(round + 1 >= p.rounds! ? { status: 'comment' } : { round: round + 1 }),
      });
    },

    messagesRef: () => collection(db, 'participants', uid(), 'messages'),
    /** 문서 id가 정해져 있어 같은 발화가 두 번 저장되지 않는다. */
    send: (m: Msg & { phase: Phase; lang: Lang }) => setDoc(doc(db, 'participants', uid(), 'messages', `t${m.trial}_${String(m.seq).padStart(3, '0')}`), { ...m, at: serverTimestamp() }),

    /**
     * 파일럿 전용: 단계를 건너뛴다. 건너뛴 기록은 pilotSkips에 남는다.
     * target: 'demographics' | 'claim1'..'claim3'(그 문항을 처음부터, 이전 시도의 대화는 지운다) | 'survey'(지금 토론 후 설문) | 'end'(자유 응답 단계로)
     */
    async pilotSkip(p: Participant, target: string) {
      const mark = arrayUnion(`${target}@${Date.now()}`);
      if (target === 'demographics') { if (p.status === 'demographics') await this.update({ status: 'instructions', pilotSkips: mark }); return; }
      if (target === 'end') { await this.update({ status: 'comment', pilotSkips: mark }); return; }
      if (target === 'survey') {
        const t = p.trials?.[`t${p.round}`];
        if (p.status !== 'rounds' || t?.step !== 'survey') return;
        await this.update({ [`trials.t${p.round}.step`]: 'done', ...(p.round + 1 >= p.rounds! ? { status: 'comment' } : { round: p.round + 1 }), pilotSkips: mark });
        return;
      }
      const n = Number(target.replace('claim', '')) - 1;
      if (!(n >= 0 && n <= 2)) return;
      if (!p.conditionOrder) await this.start(); // 아직 배정 전이면 먼저 배정한다
      const old = await getDocs(query(collection(db, 'participants', uid(), 'messages'), where('trial', '==', n)));
      await Promise.all(old.docs.map((d) => deleteDoc(d.ref)));
      await this.update({ status: 'rounds', round: n, [`trials.t${n}`]: deleteField(), pilotSkips: mark });
    },

    /** 데이터 철회: 대화와 응답을 삭제하고 빈 기록만 남긴다. */
    async withdraw() {
      const msgs = await getDocs(collection(db, 'participants', uid(), 'messages'));
      await Promise.all(msgs.docs.map((d) => deleteDoc(d.ref)));
      const gone = ['trials', 'demographics', 'comment', 'conditionOrder', 'claimIds'];
      const batch = writeBatch(db);
      batch.update(me(), { ...Object.fromEntries(gone.map((k) => [k, deleteField()])), status: 'withdrawn', dataChoice: 'withdraw', updatedAt: serverTimestamp() });
      await batch.commit();
    },
  };
}
