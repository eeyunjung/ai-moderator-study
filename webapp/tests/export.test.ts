import { describe, expect, it } from 'vitest';
import { balance, messageRows, participantRows, surveyMean, trialRows, type Key, type Row, type StoredMsg } from '../src/admin/export';
import literature from '../content/literature-surveys.json';

const key: Key = { F03: { truth: false }, T01: { truth: true } };
const answers = (value: number) => ({
  trust: Object.fromEntries(literature.trust.map((q) => [q.id, value])),
  communication: Object.fromEntries(literature.communication.map((q) => [q.id, value])),
  manipulationCheck: 'neither',
});
const within = {
  id: 'u1', code: 'AAAAA', phase: 'pilot', status: 'done', assignment: 'balanced_within', rounds: 2, preSec: 180, postSec: 150,
  conditionOrder: ['neutral', 'pro_debater', 'pro_participant'], claimIds: ['F03', 'T01', 'F05'], round: 1,
  trials: {
    t0: { claimId: 'F03', condition: 'neutral', step: 'done', startedAt: 0, initial: { answer: 'true', at: 0 }, discussionOpenedAt: 1000, moderatorAt: 181_000, discussEndAt: 331_000, survey: answers(4) },
    t1: { claimId: 'T01', condition: 'pro_debater', step: 'done', startedAt: 0, initial: { answer: 'true', at: 0 }, survey: answers(6) },
  },
} as unknown as Row;
const msgs: StoredMsg[] = [
  { trial: 0, seq: 0, sender: 'participant', text: 'I think it is definitely true, maybe?', clientAt: 5000, phase: 'pre' },
  { trial: 0, seq: 1, sender: 'moderator', text: 'x', clientAt: 181_000, phase: 'intervention' },
  { trial: 0, seq: 2, sender: 'participant', text: 'No! That is wrong.', clientAt: 200_000, phase: 'post' },
];

describe('내보내기', () => {
  it('신뢰 척도는 역문항을 뒤집어 평균한다', () => {
    const items = literature.trust;
    const a = Object.fromEntries(items.map((q) => [q.id, q.reverse ? 1 : 7]));
    expect(surveyMean(items, a)).toBe(7);
    expect(surveyMean(items, { ...a, [items[0].id]: 0 })).toBe('');
  });
  it('라운드 행은 조건·정답·개입 시각·단계별 발화 지표를 담는다', () => {
    const [first, second] = trialRows([within], key, { u1: msgs });
    expect(first).toMatchObject({ condition: 'neutral', claim_truth: false, initial_correct: false, opponent_side: 'false', moderator_seconds_from_open: 180, post_seconds: 150, p_pre_msgs: 1, p_post_msgs: 1, p_post_exclamations: 1, p_pre_hedges: 2, p_pre_boosters: 1, manipulation_check_correct: true, survey_scope: 'round' });
    expect(second).toMatchObject({ condition: 'pro_debater', initial_correct: true, manipulation_check_correct: false });
    expect(second.tias_mean).toBeCloseTo(52 / 12); // 역문항 5개는 8−6=2, 나머지 7개는 6
  });
  it('참가자 간 설계는 설문이 참가자 행에 있다', () => {
    const between = { ...within, assignment: 'balanced_between', conditionOrder: ['pro_participant', 'pro_participant', 'pro_participant'], survey: answers(5), trials: {} } as unknown as Row;
    const row = participantRows([between])[0];
    expect(row.condition_order).toBe(JSON.stringify(['pro_participant', 'pro_participant', 'pro_participant']));
    expect(row.tias_mean).toBeCloseTo(50 / 12);
  });
  it('대화 행에 단계와 지표가 붙는다', () => {
    const rows = messageRows([within], { u1: msgs });
    expect(rows.map((r) => r.discussion_phase)).toEqual(['pre', 'intervention', 'post']);
    expect(rows[0]).toMatchObject({ n_words: 7, seconds_from_open: 4 });
  });
  it('균형표는 조건별 라운드와 참/거짓 노출을 센다', () => {
    const rows = balance([within], key);
    expect(rows.find((r) => r.condition === 'neutral')).toMatchObject({ rounds: 1, completed: 1, trueClaims: 0, falseClaims: 1 });
    expect(rows.find((r) => r.condition === 'pro_participant')).toMatchObject({ rounds: 0 });
  });
});
