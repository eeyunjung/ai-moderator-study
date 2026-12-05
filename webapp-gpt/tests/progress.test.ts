import { describe, expect, it } from 'vitest';
import { progressOf } from '../src/admin/progress';

const NOW = 10_000_000;
const row = (over: Record<string, unknown> = {}) => ({ id: 'x', status: 'rounds', round: 1, trials: { t1: { step: 'discuss' } }, updatedAt: { toMillis: () => NOW - 30_000 }, ...over }) as any;
const msg = (ago: number) => ({ clientAt: NOW - ago }) as any;

describe('어드민 실시간 상태', () => {
  it('방금 활동한 토론 중 참가자는 진행 중이고 위치가 보인다', () => {
    const g = progressOf(row(), [msg(20_000)], NOW);
    expect(g.state).toBe('🟢 진행 중'); expect(g.where).toBe('라운드 2 · 토론');
  });
  it('조용해지면 잠시 멈춤 → 중단 추정(기록 보존)', () => {
    expect(progressOf(row({ updatedAt: { toMillis: () => NOW - 5 * 60_000 } }), [msg(5 * 60_000)], NOW).state).toBe('🟡 잠시 멈춤');
    expect(progressOf(row({ updatedAt: { toMillis: () => NOW - 20 * 60_000 } }), [msg(20 * 60_000)], NOW).state).toContain('중단 추정 (기록 보존)');
  });
  it('나가기를 누르면 중도 나감(기록 보존), 철회는 철회', () => {
    expect(progressOf(row({ status: 'debrief', exitedEarly: true }), [], NOW).state).toBe('중도 나감 (기록 보존)');
    expect(progressOf(row({ status: 'withdrawn' }), [], NOW).state).toBe('철회');
  });
  it('마지막 대화가 갱신 시각보다 늦으면 대화 시각을 활동으로 본다', () => {
    const p = row({ updatedAt: { toMillis: () => NOW - 30 * 60_000 } });
    expect(progressOf(p, [msg(10_000)], NOW).state).toBe('🟢 진행 중');
  });
});
