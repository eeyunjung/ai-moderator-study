import { describe, expect, it } from 'vitest';
import { acceptanceUnset, CONFIRMATIONS, emptyHealth, evaluateReadiness, healthOf, type ReadinessInput } from '../src/admin/readiness';

const full = (): ReadinessInput => ({
  confirmations: Object.fromEntries(CONFIRMATIONS.map((c) => [c.key, { at: 1 }])) as ReadinessInput['confirmations'],
  releaseId: 'r1', approvedReleaseId: 'r1',
  consent: { researcher: 'x', contact: 'y', irb: 'z', retention: 'w' }, settings: { assignment: 'balanced_within', rounds: 3, preSec: 180, postSec: 180 },
  health: { ...emptyHealth, generations: 5 },
});
const filled = { approved: true, repetitions_per_cell: 1, human_sample_ratio: 1, min_stance_fidelity: 1, max_factual_error_rate: 1, max_length_diff_ratio: 1, max_latency_diff_ms: 1, max_failure_rate_stop: 1, max_fallback_rate: 1, coder_disagreement_rule: 'x', min_agreement: 1 };

describe('본 실험 readiness', () => {
  it('모든 항목이 채워지면 통과한다', () => expect(evaluateReadiness(full(), filled).ok).toBe(true));
  it('출고 상태(기준 미설정)에서는 통과하지 못한다: 임의의 승인 수치가 없다', () => {
    const r = evaluateReadiness(full());
    expect(r.ok).toBe(false); expect(r.checks.find((c) => c.id === 'pilot_acceptance')!.pass).toBe(false);
    expect(acceptanceUnset().length).toBeGreaterThan(5);
  });
  it.each(CONFIRMATIONS.map((c) => c.key))('연구자 확인 %s이(가) 없으면 막힌다', (key) => {
    const i = full(); delete i.confirmations[key];
    expect(evaluateReadiness(i, filled).ok).toBe(false);
  });
  it('릴리스가 바뀌면(승인된 id와 다르면) 막힌다', () => { const i = full(); i.releaseId = 'r2'; expect(evaluateReadiness(i, filled).ok).toBe(false); });
  it('동의서 정보가 비어 있으면 막힌다', () => { const i = full(); i.consent.irb = ''; expect(evaluateReadiness(i, filled).ok).toBe(false); });
  it('모델 ID 불일치·필수 로그 누락·노출 확인 누락이 있으면 막힌다', () => {
    for (const patch of [{ modelMismatch: 1 }, { missingFields: 1 }, { displayAckMissing: 1 }, { fingerprints: ['a', 'b'] }, { generations: 0 }]) {
      const i = full(); i.health = { ...i.health, ...patch }; expect(evaluateReadiness(i, filled).ok, JSON.stringify(patch)).toBe(false);
    }
  });
  it('fingerprint가 없으면 통과하되 감지 불가라고 명시한다', () => {
    const c = evaluateReadiness(full(), filled).checks.find((x) => x.id === 'fingerprint_stable')!;
    expect(c.pass).toBe(true); expect(c.detail).toMatch(/감지할 수 없음/);
  });
});

describe('모델 상태 요약(healthOf)', () => {
  const rec = (over: Record<string, unknown> = {}) => ({ gen_id: 'g', role: 'debater', round: 0, claim_id: 'F03', planned_condition: 'neutral', actual_condition: 'neutral', environment: 'pilot', release_id: 'r', requested_model_id: 'm', prompt_template_hash: 'h', actual_parameters: {}, request_hash: 'x', status: 'ok', sig: 's',
    attempts: [{ response_model_id: 'gpt-6.2-sol-x', system_fingerprint: null }], ...over });
  it('정상 기록은 누락 0', () => { const h = healthOf([rec()], [{ gen_id: 'g' }], [{ genId: 'g', src: 'llm' }]); expect(h.missingFields).toBe(0); expect(h.displayAckMissing).toBe(0); expect(h.fingerprintMissing).toBe(1); });
  it('실패·누락·모델 불일치·노출 확인 없음·fingerprint 변경을 센다', () => {
    const logs = [rec({ status: 'failed', attempts: [{ response_model_id: 'other', system_fingerprint: 'a', error: 'model_mismatch' }] }), rec({ request_hash: null, attempts: [{ response_model_id: 'm2', system_fingerprint: 'b' }] })];
    const h = healthOf(logs, [], [{ genId: 'g', src: 'llm' }, { src: 'rules' }]);
    expect(h).toMatchObject({ failed: 1, modelMismatch: 1, missingFields: 1, displayAckMissing: 1, fallbackShown: 1 });
    expect(h.fingerprints).toHaveLength(2);
  });
});
