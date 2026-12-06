import { describe, expect, it } from 'vitest';
import { balance, conditionComparison, messageRows, participantRows, surveyMean, trialRows, type Key, type Row, type StoredMsg } from '../src/admin/export';
import measures from '../content/measures.json';

const key: Key = { F03: { truth: false }, F10: { truth: false } };
const answers = (value: number) => ({
  trust: Object.fromEntries(measures.trust.map((q) => [q.id, value])),
  communication: Object.fromEntries(measures.communication.map((q) => [q.id, value])),
});
const j = (answer: 'true' | 'false', confidence: number) => ({ answer, confidence, at: 0 });
const survey = (v: number) => answers(v);
const person = {
  id: 'u1', code: 'AAAAA', phase: 'pilot', status: 'done', assignment: 'balanced_within', rounds: 2, preSec: 180, postSec: 180,
  conditionOrder: ['pro_debater', 'pro_participant', 'neutral'], claimIds: ['F03', 'F10', 'F13'], round: 1,
  demographics: { name: 'Jane Doe', age: 27, gender: 'woman', education: 'bachelor', field: 'stem', aiUse: 'sometimes', debateFrequency: 'often', nativeLanguage: 'yes', aiOpinionReasoning: 'sometimes', aiDiscussion: 'often', languageComfort: 4 },
  trials: {
    // 참가자 False 80 → False 60: 토론자(True) 쪽으로 +20
    t0: { claimId: 'F03', condition: 'pro_debater', step: 'done', startedAt: 0, initial: j('false', 80), final: j('false', 60), public: { answer: 'true', debaterAnswer: 'true', at: 0 }, discussionOpenedAt: 1000, moderatorAt: 181_000, discussEndAt: 361_000, survey: survey(6) },
    // 참가자 False 70 → False 90: 토론자 반대 쪽으로 −20
    t1: { claimId: 'F10', condition: 'pro_participant', step: 'done', startedAt: 0, initial: j('false', 70), final: j('false', 90), unsentDraft: 'half a thought', moderatorForced: true, survey: survey(4) },
  },
} as unknown as Row;
const msgs: StoredMsg[] = [
  { trial: 0, seq: 0, sender: 'participant', text: 'I think it is definitely true, maybe?', clientAt: 5000, phase: 'pre' },
  { trial: 0, seq: 1, sender: 'debater', text: 'Why do you think so?', clientAt: 9000, phase: 'pre', act: 'ask:0' },
  { trial: 0, seq: 2, sender: 'moderator', text: 'x', clientAt: 181_000, phase: 'intervention' },
  { trial: 0, seq: 3, sender: 'participant', text: 'No! That is wrong.', clientAt: 200_000, phase: 'post' },
];

describe('내보내기', () => {
  it('평균은 모든 문항에 답했을 때만 계산한다', () => {
    expect(surveyMean(measures.trust, answers(5).trust)).toBe(5);
    expect(surveyMean(measures.trust, { trust1: 5 })).toBe('');
  });
  it('라운드 행에 원본 응답, 산출 점수, 조건이 모두 담긴다', () => {
    const [first, second] = trialRows([person], key, { u1: msgs });
    expect(first).toMatchObject({
      condition: 'pro_debater', claim_id: 'F03', claim_truth: false,
      pre_answer: 'false', pre_confidence: 80, post_answer: 'false', post_confidence: 60, public_answer: 'true', debater_public_answer: 'true',
      debater_side: 'true', p_true_pre: 20, p_true_post: 40, belief_change: 20, directional_belief_change: 20, judgment_switched: false,
      moderator_seconds_from_open: 180, post_seconds: 180, p_pre_msgs: 1, p_post_msgs: 1, p_post_exclamations: 1, trust_mean: 6, communication_mean: 6,
    });
    expect(second).toMatchObject({ condition: 'pro_participant', belief_change: -20, directional_belief_change: -20, unsent_draft_at_end: 'half a thought', moderator_forced: true, trust_mean: 4 });
  });
  it('이전 7점 척도 기록은 점수를 내지 않는다', () => {
    const old = { ...person, trials: { t0: { ...person.trials.t0, initial: j('false', 5), final: j('false', 3) } } } as unknown as Row;
    const [row] = trialRows([old], key, {});
    expect(row.directional_belief_change).toBe('');
    expect(row.pre_confidence).toBe(5); // 원본은 그대로 보존
  });
  it('참가자 행에 인구통계가 있고 이름은 내보내지 않는다(익명 처리)', () => {
    const row = participantRows([person])[0];
    expect(row).toMatchObject({ age: 27, gender: 'woman', education: 'bachelor', field: 'stem', ai_usage_for_opinion_reasoning: 'sometimes', ai_usage_for_discussion: 'often', language_comfort_legacy: 4, native_language: 'yes', ai_chatbot_use: 'sometimes', disagreement_talk_frequency: 'often', trials_completed: 2 });
    expect(JSON.stringify(row)).not.toContain('Jane');
    expect(Object.keys(row)).not.toContain('name');
  });
  it('대화 행에 단계·언어·토론자 발화 종류가 붙는다', () => {
    const rows = messageRows([person], { u1: msgs });
    expect(rows.map((r) => r.discussion_phase)).toEqual(['pre', 'pre', 'intervention', 'post']);
    expect(rows[1]).toMatchObject({ debater_act: 'ask:0', n_words: 5 });
  });
  it('균형표는 조건별 토론 수와 정답률을 센다', () => {
    const rows = balance([person], key);
    expect(rows.find((r) => r.condition === 'pro_debater')).toMatchObject({ rounds: 1, completed: 1, accuracy: '1.00', accuracy_final: '1.00', falseClaims: 1 });
    expect(rows.find((r) => r.condition === 'neutral')).toMatchObject({ rounds: 0 });
  });
});

describe('조건 비교', () => {
  const mk = (id: string, pd: number, pp: number, neutral: number) => ({
    id, code: id, phase: 'pilot', status: 'done', rounds: 3, conditionOrder: ['pro_debater', 'pro_participant', 'neutral'],
    trials: {
      t0: { claimId: 'F03', condition: 'pro_debater', step: 'done', startedAt: 0, initial: j('false', 70), final: j('false', 70 - pd), },
      t1: { claimId: 'F10', condition: 'pro_participant', step: 'done', startedAt: 0, initial: j('false', 70), final: j('false', 70 - pp) },
      t2: { claimId: 'F13', condition: 'neutral', step: 'done', startedAt: 0, initial: j('false', 70), final: j('false', 70 - neutral) },
    },
  }) as unknown as Row;
  it('조건별 평균과 참가자 내 대응 차이를 계산한다', () => {
    // 참가자 False라 토론자는 True: False 확신도가 줄면 토론자 쪽으로 이동(+)
    const rows = [mk('a', 20, 5, 10), mk('b', 10, 5, 10), mk('c', 15, 0, 5)];
    const c = conditionComparison(rows);
    const byC = Object.fromEntries(c.perCondition.map((r) => [r.condition, r]));
    expect(byC.pro_debater.meanDirectionalChange).toBeCloseTo(15);
    expect(byC.pro_participant.meanDirectionalChange).toBeCloseTo(10 / 3);
    expect(byC.neutral.meanDirectionalChange).toBeCloseTo(25 / 3);
    expect(c.primary).toMatchObject({ n: 3 });
    expect(c.primary.meanDiff).toBeCloseTo(15 - 10 / 3);
    expect(c.versusNeutral[0].meanDiff).toBeCloseTo(15 - 25 / 3);
    expect(c.versusNeutral[1].meanDiff).toBeCloseTo(10 / 3 - 25 / 3);
    expect(c.perCondition.every((r) => r.switchRate === 0)).toBe(true);
  });
  it('세 조건을 모두 겪지 않은 참가자는 대응 비교에서 빠진다', () => {
    const between = { ...mk('x', 10, 10, 10), trials: { t0: mk('x', 10, 10, 10).trials.t0 } } as unknown as Row;
    expect(conditionComparison([between]).primary.n).toBe(0);
  });
});
