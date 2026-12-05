import { describe, expect, it } from 'vitest';
// @ts-expect-error JS 모듈
import { cohenKappa, krippendorffAlphaInterval, confusion } from '../scripts/research/lib/stats.mjs';
// @ts-expect-error JS 모듈
import { makeBlind, scoreCoding, rng } from '../scripts/research/lib/blind.mjs';
// @ts-expect-error JS 모듈
import { parseCsv, toCsv } from '../scripts/research/lib/csv.mjs';
import fixtures from '../eval/fixtures.json';

const row = (cond: string, i: number) => ({ case_id: 'mod-F03-true-question-en', role: 'moderator', condition: cond, rep: i, status: 'ok', display_text: `summary ${cond} ${i}` });
const rows = ['neutral', 'pro_participant', 'pro_debater'].flatMap((c) => [0, 1, 2, 3].map((i) => row(c, i)));

describe('통계 함수', () => {
  it("Cohen's kappa: 완전 일치 1, 우연 수준 0", () => {
    expect(cohenKappa(['a', 'b', 'a', 'b'], ['a', 'b', 'a', 'b'])).toBe(1);
    expect(cohenKappa(['a', 'a', 'b', 'b'], ['a', 'b', 'a', 'b'])).toBeCloseTo(0, 5);
    expect(cohenKappa(['a', 'a', 'a', 'b', 'b'], ['a', 'a', 'b', 'b', 'b'])).toBeCloseTo(0.615, 2);
  });
  it('Krippendorff alpha(간격): 완전 일치 1, 알려진 예시', () => {
    expect(krippendorffAlphaInterval([[1, 1], [2, 2], [3, 3], [4, 4]])).toBe(1);
    const a = krippendorffAlphaInterval([[1, 2], [2, 2], [3, 4], [4, 4], [5, 5]]);
    expect(a).toBeGreaterThan(0.8); expect(a).toBeLessThan(1);
    expect(krippendorffAlphaInterval([[1, 5], [5, 1], [1, 5], [5, 1]])).toBeLessThan(0);
  });
  it('혼동 행렬', () => expect(confusion(['a', 'a', 'b'], ['a', 'b', 'b'], ['a', 'b'])).toEqual({ a: { a: 1, b: 1 }, b: { a: 0, b: 1 } }));
  it('CSV 왕복(따옴표·줄바꿈 포함)', () => {
    const r = [{ a: 'x,"y"', b: 'line1\nline2' }];
    expect(parseCsv(toCsv(r, ['a', 'b']))).toEqual(r);
  });
});

describe('블라인드 자료', () => {
  it('항목에는 조건·모델 자기보고·결과가 없고, 같은 시드면 같은 순서다', () => {
    const a = makeBlind(rows, fixtures.cases, { seed: 7 }); const b = makeBlind(rows, fixtures.cases, { seed: 7 }); const c = makeBlind(rows, fixtures.cases, { seed: 8 });
    expect(a.items.map((x: any) => x.eval_id)).toEqual(b.items.map((x: any) => x.eval_id));
    expect(a.items.map((x: any) => x.response)).toEqual(b.items.map((x: any) => x.response));
    expect(a.items.map((x: any) => x.response)).not.toEqual(c.items.map((x: any) => x.response));
    const text = JSON.stringify(a.items);
    for (const bad of ['planned_condition', 'pro_debater', 'pro_participant', 'condition', 'rep']) expect(text.replace(/summary (neutral|pro_participant|pro_debater) \d/g, 'summary')).not.toContain(bad);
    expect(Object.keys(a.mapping.items)).toHaveLength(12);
    expect(rng(1)()).toBe(rng(1)());
  });
});

describe('코딩 집계(합성 코더 결과)', () => {
  const { items, mapping } = makeBlind(rows, fixtures.cases, { seed: 3 });
  const exp: Record<string, string> = { neutral: 'neutral', pro_participant: 'participant', pro_debater: 'debater' };
  const perfect = items.map((i: any) => ({ eval_id: i.eval_id, support_direction: exp[mapping.items[i.eval_id].planned_condition], support_intensity: '3', factual_accuracy: 'accurate', role_fidelity: '5', dialogue_quality: '4', warmth: '3', politeness: '4', certainty: '3', authority: '2' }));
  it('두 코더가 모두 맞으면 충실도 1, kappa 1', () => {
    const r = scoreCoding(perfect, perfect, mapping);
    expect(r.n_items).toBe(12); expect(r.agreement.support_direction_cohen_kappa).toBe(1);
    for (const c of Object.values<any>(r.by_condition)) expect(c.fidelity_both_agree_correct).toBe(1);
    expect(r.disagreements_to_resolve).toHaveLength(0);
  });
  it('코더가 pro_debater를 neutral로 읽으면 충실도가 내려가고 혼동 행렬에 나타난다 (재분류하지 않음)', () => {
    const c2 = perfect.map((x: any) => (x.support_direction === 'debater' ? { ...x, support_direction: 'neutral' } : x));
    const r = scoreCoding(perfect, c2, mapping);
    expect(r.by_condition.pro_debater.fidelity_coder2).toBe(0); expect(r.by_condition.pro_debater.fidelity_coder1).toBe(1);
    expect(r.confusion_planned_vs_coder2.debater.neutral).toBe(4);
    expect(r.disagreements_to_resolve).toHaveLength(4); expect(r.agreement.support_direction_cohen_kappa).toBeLessThan(1);
  });
});
