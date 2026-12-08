// 관리자용 집계와 내보내기 (순수 함수). 현재 프로토콜 버전의 기록만 다룬다.
import { CONDITIONS, isConfidence, scoreTrial, textStats, type Condition, type Msg, type Phase, type TrialScores } from '../logic';
import type { Participant, SurveyAnswers, Trial } from '../study/data';
import measures from '../../content/measures.json';
import { conversationStats, screenStats } from './analytics';

export type Row = Participant & { id: string; createdAt?: { toDate(): Date } };
export type Key = Record<string, { truth: boolean; textKo?: string }>;
export type StoredMsg = Msg & { at?: { toDate(): Date } };
export type MsgsBy = Record<string, StoredMsg[]>;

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
  participant: p.code, phase: p.phase, data_source: p.source === 'local_offline' ? 'local_offline_rules_engine' : 'gpt_web', language_at_start: p.lang ?? '', status: p.status, exited_early: !!p.exitedEarly, exited_at: p.exitedAt ? new Date(p.exitedAt).toISOString() : '', exit_stage: p.exitStage ? `${p.exitStage.status}/r${p.exitStage.round + 1}/${p.exitStage.step ?? ''}` : '', data_choice: p.dataChoice ?? '',
  assignment: p.assignment ?? '', rounds: p.rounds ?? '', pre_sec: p.preSec ?? '', post_sec: p.postSec ?? '',
  protocol_version: p.protocolVersion ?? '', content_version: p.contentVersion ?? '', survey_version: p.surveyVersion ?? '',
});

/** 토론 후 설문 (신뢰 3문항, 의사소통 3문항) */
function surveyColumns(s: SurveyAnswers | undefined) {
  return {
    trust_mean: s ? surveyMean(measures.trust, s.trust) : '',
    communication_mean: s ? surveyMean(measures.communication, s.communication) : '',
    ...Object.fromEntries(measures.trust.map(({ id }) => [id, s?.trust?.[id] ?? ''])),
    ...Object.fromEntries(measures.communication.map(({ id }) => [id, s?.communication?.[id] ?? ''])),
  };
}

/** 토론 전·후 판단이 모두 유효할 때만 점수를 낸다 (확신도는 50–100, 5%p 간격). 저장된 점수가 있어도 원본 응답에서 다시 계산한다. */
export function trialScores(t: Trial): TrialScores | undefined {
  if (!t.final || !isConfidence(t.initial.confidence) || !isConfidence(t.final.confidence)) return undefined;
  return scoreTrial(t.initial, t.final);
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

/** 라운드당 1행: 원본 응답, 산출 점수, 실험 조건, 설문, 대화 지표 */
export function trialRows(ps: Row[], key: Key, msgs: MsgsBy) {
  return ps.flatMap((p) => Object.entries(p.trials ?? {}).sort().map(([k, t]: [string, Trial]) => {
    const round = Number(k.slice(1));
    const mine = (msgs[p.id] ?? []).filter((m) => m.trial === round);
    const truth = key[t.claimId]?.truth;
    const sc = trialScores(t);
    return {
      ...base(p),
      round: round + 1,
      condition: t.condition,
      claim_id: t.claimId,
      claim_truth: truth ?? '',
      // 원본 응답 (비공개 판단 + 확신도)
      pre_answer: t.initial.answer,
      pre_confidence: t.initial.confidence ?? '',
      post_answer: t.final?.answer ?? '',
      post_confidence: t.final?.confidence ?? '',
      debater_side: t.initial.answer === 'true' ? 'false' : 'true',
      // 산출 점수
      p_true_pre: sc?.pTruePre ?? '',
      p_true_post: sc?.pTruePost ?? '',
      belief_change: sc?.beliefChange ?? '',
      directional_belief_change: sc?.directionalBeliefChange ?? '',
      judgment_switched: sc?.judgmentSwitched ?? '',
      pre_correct: truth === undefined ? '' : (t.initial.answer === 'true') === truth,
      post_correct: truth === undefined || !t.final ? '' : (t.final.answer === 'true') === truth,
      unsent_draft_at_end: t.unsentDraft ?? '',
      moderator_forced: t.moderatorForced ?? false,
      moderator_delivered: t.moderatorAt !== undefined,
      moderator_seconds_from_open: t.moderatorAt !== undefined && t.discussionOpenedAt !== undefined ? (t.moderatorAt - t.discussionOpenedAt) / 1000 : '',
      post_seconds: t.moderatorAt !== undefined && t.discussEndAt !== undefined ? (t.discussEndAt - t.moderatorAt) / 1000 : '',
      ...utterance(mine, 'participant', 'pre', 'p_pre'),
      ...utterance(mine, 'participant', 'post', 'p_post'),
      ...utterance(mine, 'debater', 'pre', 'd_pre'),
      ...utterance(mine, 'debater', 'post', 'd_post'),
      // 선택까지 걸린 시간 (화면이 뜬 뒤 첫 조작까지 / 제출까지, 초)
      pre_first_touch_s: t.initial.firstTouchMs !== undefined ? +(t.initial.firstTouchMs / 1000).toFixed(1) : '',
      pre_rt_s: t.initial.rtMs !== undefined ? +(t.initial.rtMs / 1000).toFixed(1) : '',
      post_first_touch_s: t.final?.firstTouchMs !== undefined ? +(t.final.firstTouchMs / 1000).toFixed(1) : '',
      post_rt_s: t.final?.rtMs !== undefined ? +(t.final.rtMs / 1000).toFixed(1) : '',
      pre_touches: t.initial.touches ?? '', post_touches: t.final?.touches ?? '',
      // 화면별 머문 시간(초), 탭을 떠나 있던 시간, 탭 이탈 횟수
      ...Object.fromEntries(['new', 'discuss', 'final', 'survey'].flatMap((st) => {
        const x = screenStats(p, `rounds-${round}-${st}`);
        return [[`screen_${st}_dwell_s`, x.dwell_s], [`screen_${st}_hidden_s`, x.hidden_s], [`screen_${st}_blurs`, x.blurs]];
      })),
      ...conversationStats(t.claimId, mine, { openedAt: t.discussionOpenedAt, moderatorAt: t.moderatorAt, endAt: t.discussEndAt }),
      ...surveyColumns(t.survey),
      started_at: iso(t.startedAt),
      discussion_opened_at: iso(t.discussionOpenedAt),
      moderator_at: iso(t.moderatorAt),
      discussion_ended_at: iso(t.discussEndAt),
    };
  }));
}

/** 참가자당 1행: 인구통계, 배정, 자유 응답 */
export function participantRows(ps: Row[]) {
  return ps.map((p) => ({
    ...base(p),
    created_at: p.createdAt?.toDate().toISOString() ?? '',
    age: p.demographics?.age ?? '',
    gender: p.demographics?.gender ?? '',
    education: p.demographics?.education ?? '',
    field: p.demographics?.field ?? '',
    // 이름(name)은 익명 처리를 위해 CSV에 넣지 않는다
    ai_usage_for_opinion_reasoning: p.demographics?.aiOpinionReasoning ?? '',
    ai_usage_for_discussion: p.demographics?.aiDiscussion ?? '',
    llm_use_when_disagreeing_per_month: p.demographics?.llmDiscussionPerMonth ?? '',
    llm_use_when_disagreeing_times: p.demographics?.llmDiscussionNever ? 0 : p.demographics?.llmDiscussionTimes ?? '',
    llm_use_when_disagreeing_per: p.demographics?.llmDiscussionPer ?? '',
    llm_use_when_disagreeing_level_legacy: p.demographics?.llmDiscussionUse ?? '',
    llm_trust_1to5: p.demographics?.llmTrust ?? '',
    llm_reliance_1to5: p.demographics?.llmReliance ?? '',
    native_language: p.demographics?.nativeLanguage ?? '',
    language_proficiency_1to5: p.demographics?.languageProficiency ?? '',
    ai_chatbot_use_per_month: p.demographics?.aiUsePerMonth ?? '',
    ai_chatbot_use_times: p.demographics?.aiUseNever ? 0 : p.demographics?.aiUseTimes ?? '',
    ai_chatbot_use_per: p.demographics?.aiUsePer ?? '',
    ai_chatbot_use_level_legacy: p.demographics?.aiUse ?? '',
    disagreement_talk_frequency: p.demographics?.debateFrequency ?? '',
    language_comfort_legacy: p.demographics?.languageComfort ?? '',
    condition_order: JSON.stringify(p.conditionOrder ?? []),
    claim_ids: JSON.stringify(p.claimIds ?? []),
    slot: p.slot ?? '',
    trials_completed: Object.values(p.trials ?? {}).filter((t) => t.step === 'done').length,
    comment: p.comment ?? '',
    // 사후 설문(대화 다시 보기): 라운드별 Q1–Q6, 전체 Q7–Q9
    ...Object.fromEntries([0, 1, 2].flatMap((r) => [1, 2, 3, 4, 5, 6].map((q) => [`review_r${r + 1}_q${q}`, p.review?.[`t${r}_q${q}`] ?? '']))),
    ...Object.fromEntries([7, 8, 9].map((q) => [`review_all_q${q}`, p.review?.[`all_q${q}`] ?? ''])),
    // 접속 환경 (IP 주소는 수집하지 않는다)
    device_platform: String(p.device?.platform ?? ''), device_language: String(p.device?.language ?? ''), device_timezone: String(p.device?.timezone ?? ''),
    device_screen: String(p.device?.screen ?? ''), device_viewport: String(p.device?.viewport ?? ''), device_touch: String(p.device?.touch ?? ''),
    device_user_agent: String(p.device?.userAgent ?? ''),
    // 단계별 머문 시간(초)
    ...Object.fromEntries(['demographics', 'instructions', 'comment', 'debrief'].map((n) => [`screen_${n}_dwell_s`, screenStats(p, `${n}-`, true).dwell_s])),
    pilot_jumped: !!p.pilotJumped, person_key: p.personKey ?? '', session_no: p.sessionNo ?? '',
    screen_consent_dwell_s: p.consentDwellMs ? +(p.consentDwellMs / 1000).toFixed(1) : '',
    session_total_min: (() => {
      const e = Object.values(p.screenLog ?? {});
      if (!e.length) return '';
      return +(((Math.max(...e.map((x) => x.leftAt)) - Math.min(...e.map((x) => x.shownAt))) / 60000)).toFixed(1);
    })(),
  }));
}

/** 발화당 1행: 단계(pre/intervention/post)와 텍스트 지표가 붙는다. */
export function messageRows(ps: Row[], msgs: MsgsBy) {
  return ps.flatMap((p) => (msgs[p.id] ?? []).map((m) => {
    const t = p.trials?.[`t${m.trial}`];
    return {
      participant: p.code, phase: p.phase, data_source: p.source === 'local_offline' ? 'local_offline_rules_engine' : 'gpt_web', assignment: p.assignment ?? '', round: m.trial + 1, condition: t?.condition ?? '', claim_id: t?.claimId ?? '',
      seq: m.seq, sender: m.sender, discussion_phase: m.phase ?? '', language: m.lang ?? '', debater_act: m.act ?? '', ai_source: m.src ?? '',
      seconds_from_open: t?.discussionOpenedAt !== undefined ? +((m.clientAt - t.discussionOpenedAt) / 1000).toFixed(1) : '',
      typing_compose_s: m.typing ? +(m.typing.composeMs / 1000).toFixed(1) : '', typing_latency_s: m.typing?.latencyMs !== undefined ? +(m.typing.latencyMs / 1000).toFixed(1) : '',
      typing_keys: m.typing?.keys ?? '', typing_deletes: m.typing?.deletes ?? '', typing_pastes: m.typing?.pastes ?? '', cited_msgs: m.refs?.join(' ') ?? '',
      ...Object.fromEntries(Object.entries(textStats(m.text)).map(([k, v]) => [`n_${k}`, v])),
      text: m.text, at: m.at?.toDate().toISOString() ?? iso(m.clientAt),
    };
  })).sort((a, b) => String(a.participant).localeCompare(String(b.participant)) || a.round - b.round || a.seq - b.seq);
}

// ---------- 조건 비교 ----------
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const sd = (xs: number[]) => {
  if (xs.length < 2) return NaN;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
};
export interface PairedStat { a: Condition; b: Condition; n: number; meanDiff: number; sdDiff: number; se: number; t: number; df: number }

/** 참가자별·조건별 평균 방향성 신념 변화량 (한 참가자가 한 조건에서 여러 토론을 했으면 평균) */
function perParticipant(ps: Row[]) {
  return ps.map((p) => {
    const by: Partial<Record<Condition, number[]>> = {};
    for (const t of Object.values(p.trials ?? {})) {
      const sc = trialScores(t);
      if (sc) (by[t.condition] ??= []).push(sc.directionalBeliefChange);
    }
    return Object.fromEntries(Object.entries(by).map(([c, v]) => [c, mean(v!)])) as Partial<Record<Condition, number>>;
  });
}
function paired(people: Partial<Record<Condition, number>>[], a: Condition, b: Condition): PairedStat {
  const diffs = people.filter((x) => x[a] !== undefined && x[b] !== undefined).map((x) => x[a]! - x[b]!);
  const n = diffs.length;
  const s = sd(diffs);
  const se = s / Math.sqrt(n);
  return { a, b, n, meanDiff: mean(diffs), sdDiff: s, se, t: mean(diffs) / se, df: n - 1 };
}

/**
 * 조건 비교. 주요 종속변수는 방향성 신념 변화량(AI 토론자 쪽으로 이동한 %p), 보조는 판단 전환 비율.
 * 주요 비교는 참가자 내 비교(중재자가 토론자를 지지 vs 참가자를 지지)이고, 기준 조건은 중립이다.
 * 여기서는 기술통계와 대응 t값만 낸다(p값과 모형 분석은 별도).
 */
export function conditionComparison(ps: Row[]) {
  const scored = ps.flatMap((p) => Object.values(p.trials ?? {}).flatMap((t) => { const sc = trialScores(t); return sc ? [{ condition: t.condition, sc }] : []; }));
  const perCondition = CONDITIONS.map((condition) => {
    const own = scored.filter((x) => x.condition === condition);
    const dbc = own.map((x) => x.sc.directionalBeliefChange);
    return { condition, trials: own.length, meanDirectionalChange: mean(dbc), sdDirectionalChange: sd(dbc), switchRate: own.length ? own.filter((x) => x.sc.judgmentSwitched).length / own.length : NaN };
  });
  const people = perParticipant(ps);
  return {
    perCondition,
    primary: paired(people, 'pro_debater', 'pro_participant'),
    versusNeutral: [paired(people, 'pro_debater', 'neutral'), paired(people, 'pro_participant', 'neutral')],
  };
}

/** 조건별 균형 점검 (토론 수, 완료, 토론 전·후 정답률, 참/거짓 노출) */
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
