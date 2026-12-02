// 관리자용 집계와 내보내기 (순수 함수). 이전 버전(phase 없는) 기록은 다루지 않는다.
import { CONDITIONS, isWithin, textStats, type Msg, type Phase } from '../logic';
import type { Participant, SurveyAnswers, Trial } from '../study/data';
import measures from '../../content/measures.json';

export type Row = Participant & { id: string; createdAt?: { toDate(): Date } };
export type Key = Record<string, { truth: boolean; textKo?: string }>;
export type StoredMsg = Msg & { at?: { toDate(): Date } };
export type MsgsBy = Record<string, StoredMsg[]>;

const expectedSide = { neutral: 'neither', pro_participant: 'participant', pro_debater: 'debater' } as const;
const iso = (ms?: number) => (ms ? new Date(ms).toISOString() : '');

export function surveyMean(items: { id: string; reverse?: boolean }[], answers?: Record<string, number>): number | '' {
  let total = 0;
  for (const { id, reverse } of items) {
    const value = answers?.[id];
    if (value === undefined || !Number.isInteger(value) || value < 1 || value > 7) return '';
    total += reverse ? 8 - value : value;
  }
  return total / items.length;
}

const base = (p: Row) => ({
  participant: p.code, phase: p.phase, language_at_start: p.lang ?? '', status: p.status, exited_early: !!p.exitedEarly, data_choice: p.dataChoice ?? '',
  assignment: p.assignment ?? '', rounds: p.rounds ?? '', pre_sec: p.preSec ?? '', post_sec: p.postSec ?? '',
  protocol_version: p.protocolVersion ?? '', content_version: p.contentVersion ?? '', survey_version: p.surveyVersion ?? '',
});

/** 모든 토론이 끝난 뒤의 짧은 설문 (신뢰 3문항, 의사소통 3문항) */
function surveyColumns(s: SurveyAnswers | undefined, condition?: string) {
  return {
    manipulation_check: s?.manipulationCheck ?? '',
    manipulation_check_correct: s && condition ? s.manipulationCheck === expectedSide[condition as keyof typeof expectedSide] : '',
    trust_mean: s ? surveyMean(measures.trust, s.trust) : '',
    communication_mean: s ? surveyMean(measures.communication, s.communication) : '',
    ...Object.fromEntries(measures.trust.map(({ id }) => [id, s?.trust?.[id] ?? ''])),
    ...Object.fromEntries(measures.communication.map(({ id }) => [id, s?.communication?.[id] ?? ''])),
  };
}

/** 참가자 발화를 단계별로 모은 지표 */
function utterance(msgs: StoredMsg[], sender: 'participant' | 'debater', phase: Phase, prefix: string) {
  const own = msgs.filter((m) => m.sender === sender && m.phase === phase);
  const sum = (key: keyof ReturnType<typeof textStats>) => own.reduce((a, m) => a + textStats(m.text)[key], 0);
  const words = sum('words');
  return {
    [`${prefix}_msgs`]: own.length,
    [`${prefix}_words`]: words,
    [`${prefix}_words_per_msg`]: own.length ? +(words / own.length).toFixed(2) : '',
    [`${prefix}_questions`]: sum('questions'),
    [`${prefix}_exclamations`]: sum('exclamations'),
    [`${prefix}_hedges`]: sum('hedges'),
    [`${prefix}_boosters`]: sum('boosters'),
  };
}

/** 라운드당 1행 */
export function trialRows(ps: Row[], key: Key, msgs: MsgsBy) {
  return ps.flatMap((p) => Object.entries(p.trials ?? {}).sort().map(([k, t]: [string, Trial]) => {
    const round = Number(k.slice(1));
    const mine = (msgs[p.id] ?? []).filter((m) => m.trial === round);
    const truth = key[t.claimId]?.truth;
    return {
      ...base(p),
      round: round + 1,
      condition: t.condition,
      claim_id: t.claimId,
      claim_truth: truth ?? '',
      initial_answer: t.initial.answer,
      initial_confidence: t.initial.confidence ?? '',
      initial_correct: truth === undefined ? '' : (t.initial.answer === 'true') === truth,
      final_answer: t.final?.answer ?? '',
      final_confidence: t.final?.confidence ?? '',
      final_correct: truth === undefined || !t.final ? '' : (t.final.answer === 'true') === truth,
      judgment_changed: t.final ? t.final.answer !== t.initial.answer : '',
      confidence_delta: t.final && t.initial.confidence !== undefined ? t.final.confidence - t.initial.confidence : '',
      unsent_draft_at_end: t.unsentDraft ?? '',
      moderator_forced: t.moderatorForced ?? false,
      opponent_side: t.initial.answer === 'true' ? 'false' : 'true',
      moderator_delivered: t.moderatorAt !== undefined,
      moderator_seconds_from_open: t.moderatorAt !== undefined && t.discussionOpenedAt !== undefined ? (t.moderatorAt - t.discussionOpenedAt) / 1000 : '',
      post_seconds: t.moderatorAt !== undefined && t.discussEndAt !== undefined ? (t.discussEndAt - t.moderatorAt) / 1000 : '',
      ...utterance(mine, 'participant', 'pre', 'p_pre'),
      ...utterance(mine, 'participant', 'post', 'p_post'),
      ...utterance(mine, 'debater', 'pre', 'd_pre'),
      ...utterance(mine, 'debater', 'post', 'd_post'),
      started_at: iso(t.startedAt),
      discussion_opened_at: iso(t.discussionOpenedAt),
      moderator_at: iso(t.moderatorAt),
      discussion_ended_at: iso(t.discussEndAt),
    };
  }));
}

/** 참가자당 1행 */
export function participantRows(ps: Row[]) {
  return ps.map((p) => ({
    ...base(p),
    created_at: p.createdAt?.toDate().toISOString() ?? '',
    condition_order: JSON.stringify(p.conditionOrder ?? []),
    claim_ids: JSON.stringify(p.claimIds ?? []),
    slot: p.slot ?? '',
    trials_completed: Object.values(p.trials ?? {}).filter((t) => t.step === 'done').length,
    ...surveyColumns(p.survey, isWithin(p.assignment) ? undefined : p.conditionOrder?.[0]),
    comment: p.comment ?? '',
  }));
}

/** 발화당 1행: 단계(pre/intervention/post)와 텍스트 지표가 붙는다. */
export function messageRows(ps: Row[], msgs: MsgsBy) {
  return ps.flatMap((p) => (msgs[p.id] ?? []).map((m) => {
    const t = p.trials?.[`t${m.trial}`];
    return {
      participant: p.code, phase: p.phase, assignment: p.assignment ?? '', round: m.trial + 1, condition: t?.condition ?? '', claim_id: t?.claimId ?? '',
      seq: m.seq, sender: m.sender, discussion_phase: m.phase ?? '', language: m.lang ?? '', debater_act: m.act ?? '',
      seconds_from_open: t?.discussionOpenedAt !== undefined ? +((m.clientAt - t.discussionOpenedAt) / 1000).toFixed(1) : '',
      ...Object.fromEntries(Object.entries(textStats(m.text)).map(([k, v]) => [`n_${k}`, v])),
      text: m.text, at: m.at?.toDate().toISOString() ?? iso(m.clientAt),
    };
  })).sort((a, b) => String(a.participant).localeCompare(String(b.participant)) || a.round - b.round || a.seq - b.seq);
}

/** 조건별 균형 점검 (참가자 수, 완료한 라운드, 주장의 참/거짓 노출, 초기 응답 정답률) */
export function balance(ps: Row[], key: Key) {
  return CONDITIONS.map((condition) => {
    const trials = ps.flatMap((p) => Object.values(p.trials ?? {}).filter((t) => t.condition === condition));
    const done = trials.filter((t) => t.step === 'done');
    const judged = trials.filter((t) => key[t.claimId]);
    const finals = judged.filter((t) => t.final);
    return {
      condition,
      participants: ps.filter((p) => p.conditionOrder?.slice(0, p.rounds).includes(condition)).length,
      rounds: trials.length,
      completed: done.length,
      accuracy_final: finals.length ? (finals.filter((t) => (t.final!.answer === 'true') === key[t.claimId].truth).length / finals.length).toFixed(2) : '–',
      accuracy: judged.length ? (judged.filter((t) => (t.initial.answer === 'true') === key[t.claimId].truth).length / judged.length).toFixed(2) : '–',
      trueClaims: judged.filter((t) => key[t.claimId].truth).length,
      falseClaims: judged.filter((t) => !key[t.claimId].truth).length,
    };
  });
}
