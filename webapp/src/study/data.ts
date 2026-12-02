// 참가자 쪽 Firestore 접근
import { signInAnonymously } from 'firebase/auth';
import {
  collection, deleteDoc, deleteField, doc, getDoc, getDocFromServer, getDocs, runTransaction,
  serverTimestamp, setDoc, updateDoc, writeBatch,
} from 'firebase/firestore';
import { connect } from '../firebase';
import { expectedOrder, isWithin, type Assignment, type Claim, type Condition, type DataPhase, type Lang, type Msg, type Phase, type Side } from '../logic';
import literatureSurveys from '../../content/literature-surveys.json';
import study from '../../content/study.json';

export type Status = 'instructions' | 'rounds' | 'survey' | 'comment' | 'debrief' | 'done' | 'withdrawn';
export type Step = 'discuss' | 'survey' | 'done';
export interface SurveyAnswers { trust: Record<string, number>; communication: Record<string, number>; manipulationCheck: string }
export interface Trial {
  claimId: string;
  condition: Condition;
  step: Step;
  startedAt: number;
  initial: { answer: Side; at: number };
  discussionOpenedAt?: number;
  moderatorAt?: number;
  discussEndAt?: number;
  survey?: SurveyAnswers;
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
  survey?: SurveyAnswers;
  comment?: string;
  exitedEarly?: boolean;
  dataChoice?: 'keep' | 'withdraw';
}
export interface PublicConfig {
  studyOpen: boolean; phase: DataPhase; assignment: Assignment; rounds: number; preSec: number; postSec: number;
  claimIds: string[]; contentVersion: string; researcher?: string; contact?: string; irb?: string;
}

export type Store = ReturnType<typeof createStore>;

/** 참가자 내 설계는 라운드마다, 참가자 간 설계는 끝에 한 번 설문을 받는다. */
export const surveyPerRound = (p: Pick<Participant, 'assignment'>) => isWithin(p.assignment);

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
        status: 'instructions',
        contentVersion: config.contentVersion,
        surveyVersion: literatureSurveys.version,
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

    /** 주장에 대한 초기 응답(True/False)을 저장하고 토론 단계로 간다. */
    async answerInitial(p: Participant, answer: Side) {
      const round = p.round;
      await this.update({
        [`trials.t${round}`]: {
          claimId: p.claimIds![round], condition: p.conditionOrder![round], step: 'discuss', startedAt: Date.now(),
          initial: { answer, at: Date.now() },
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
    recordModerator(round: number, at: number) {
      const ref = me();
      return runTransaction(db, async (tx) => {
        const p = (await tx.get(ref)).data() as Participant;
        const t = p.trials[`t${round}`];
        if (p.status === 'rounds' && p.round === round && t?.step === 'discuss' && t.moderatorAt === undefined)
          tx.update(ref, { [`trials.t${round}.moderatorAt`]: at, updatedAt: serverTimestamp() });
      });
    },

    /** 개입 후 토론 시간이 지나면 다음 단계로 간다. */
    finishDiscussion(round: number) {
      const ref = me();
      return runTransaction(db, async (tx) => {
        const p = (await tx.get(ref)).data() as Participant;
        const t = p.trials[`t${round}`];
        if (p.status !== 'rounds' || p.round !== round || t?.step !== 'discuss') return;
        if (t.moderatorAt === undefined || Date.now() < t.moderatorAt + p.postSec! * 1000) throw new Error('Discussion time has not ended.');
        const last = round + 1 >= p.rounds!;
        const within = surveyPerRound(p);
        tx.update(ref, {
          [`trials.t${round}.discussEndAt`]: Date.now(),
          ...(within
            ? { [`trials.t${round}.step`]: 'survey' }
            : { [`trials.t${round}.step`]: 'done', ...(last ? { status: 'survey' } : { round: round + 1 }) }),
          updatedAt: serverTimestamp(),
        });
      });
    },

    /** 설문 제출. 참가자 내 설계는 라운드마다, 참가자 간 설계는 마지막에 한 번이다. */
    submitSurvey(p: Participant, answers: SurveyAnswers) {
      if (!surveyPerRound(p)) return this.update({ survey: answers, status: 'comment' });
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

    /** 데이터 철회: 대화와 응답을 삭제하고 빈 기록만 남긴다. */
    async withdraw() {
      const msgs = await getDocs(collection(db, 'participants', uid(), 'messages'));
      await Promise.all(msgs.docs.map((d) => deleteDoc(d.ref)));
      const gone = ['trials', 'survey', 'comment', 'conditionOrder', 'claimIds'];
      const batch = writeBatch(db);
      batch.update(me(), { ...Object.fromEntries(gone.map((k) => [k, deleteField()])), status: 'withdrawn', dataChoice: 'withdraw', updatedAt: serverTimestamp() });
      await batch.commit();
    },
  };
}
