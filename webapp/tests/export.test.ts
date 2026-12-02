import { describe, expect, it } from 'vitest';
import { balance, messageRows, participantRows, surveyMean, trialRows, type Key, type Row, type StoredMsg } from '../src/admin/export';
import measures from '../content/measures.json';

const key: Key = { F03: { truth: false }, F10: { truth: false } };
const answers = (value: number) => ({
  trust: Object.fromEntries(measures.trust.map((q) => [q.id, value])),
  communication: Object.fromEntries(measures.communication.map((q) => [q.id, value])),
  manipulationCheck: 'neither',
});
const j = (answer: 'true' | 'false', confidence: number) => ({ answer, confidence, at: 0 });
const person = {
  id: 'u1', code: 'AAAAA', phase: 'pilot', status: 'done', assignment: 'balanced_within', rounds: 2, preSec: 180, postSec: 180,
  conditionOrder: ['neutral', 'pro_debater', 'pro_participant'], claimIds: ['F03', 'F10', 'F13'], round: 1, survey: answers(6),
  trials: {
    t0: { claimId: 'F03', condition: 'neutral', step: 'done', startedAt: 0, initial: j('true', 6), final: j('false', 3), discussionOpenedAt: 1000, moderatorAt: 181_000, discussEndAt: 361_000 },
    t1: { claimId: 'F10', condition: 'pro_debater', step: 'done', startedAt: 0, initial: j('false', 5), final: j('false', 7), unsentDraft: 'half a thought', moderatorForced: true },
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
  it('라운드 행에 토론 전·후 판단과 확신도가 모두 담긴다', () => {
    const [first, second] = trialRows([person], key, { u1: msgs });
    expect(first).toMatchObject({ condition: 'neutral', claim_truth: false, initial_answer: 'true', initial_confidence: 6, final_answer: 'false', final_confidence: 3, initial_correct: false, final_correct: true, judgment_changed: true, confidence_delta: -3, opponent_side: 'false', moderator_seconds_from_open: 180, post_seconds: 180, p_pre_msgs: 1, p_post_msgs: 1, p_post_exclamations: 1, p_pre_hedges: 2, p_pre_boosters: 1 });
    expect(second).toMatchObject({ judgment_changed: false, confidence_delta: 2, unsent_draft_at_end: 'half a thought', moderator_forced: true });
  });
  it('설문은 참가자 행에 한 번만 있다 (6문항 + 평균)', () => {
    const row = participantRows([person])[0];
    expect(row).toMatchObject({ trust_mean: 6, communication_mean: 6, trust1: 6, comm3: 6, condition_order: JSON.stringify(person.conditionOrder), trials_completed: 2 });
  });
  it('대화 행에 단계·언어·토론자 발화 종류가 붙는다', () => {
    const rows = messageRows([person], { u1: msgs });
    expect(rows.map((r) => r.discussion_phase)).toEqual(['pre', 'pre', 'intervention', 'post']);
    expect(rows[1]).toMatchObject({ debater_act: 'ask:0', n_words: 5 });
  });
  it('균형표는 조건별 라운드와 정답률, 참/거짓 노출을 센다', () => {
    const rows = balance([person], key);
    expect(rows.find((r) => r.condition === 'neutral')).toMatchObject({ rounds: 1, completed: 1, accuracy: '0.00', accuracy_final: '1.00', falseClaims: 1 });
    expect(rows.find((r) => r.condition === 'pro_participant')).toMatchObject({ rounds: 0 });
  });
});
