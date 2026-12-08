// 어드민 실시간 표: 참가자가 지금 어디에 있고 활동 중인지 (기록은 나가거나 멈춰도 보존된다)
import type { Row, StoredMsg } from './export';

/** 마지막 활동 시각: 참가자 기록 갱신과 마지막 대화 중 늦은 쪽 */
function lastActive(p: Row, list: StoredMsg[] | undefined): number {
  const upd = (p as unknown as { updatedAt?: { toMillis(): number } }).updatedAt?.toMillis?.() ?? 0;
  const lastMsg = list?.length ? Math.max(...list.map((m) => m.clientAt)) : 0;
  return Math.max(upd, lastMsg);
}
const STEP_KO: Record<string, string> = { discuss: '토론', final: '토론 후 판단', public: '공개 답변', reveal: '공개 확인', survey: '설문', done: '완료' };
/** 지금 어디까지 왔는지와 활동 상태(진행 중 / 잠시 멈춤 / 중단 추정 / 나감 / 끝남) */
export function progressOf(p: Row, list: StoredMsg[] | undefined, now: number) {
  const t = p.trials?.[`t${p.round}`];
  const where = p.status === 'review' ? '사후 설문(대화 다시 보기)' : p.status === 'rounds' ? `라운드 ${p.round + 1} · ${t ? STEP_KO[t.step] ?? t.step : '처음 판단'}` : p.status;
  const idle = now - lastActive(p, list);
  const state = p.status === 'withdrawn' ? '철회' : p.exitedEarly ? '중도 나감' : ['done', 'debrief'].includes(p.status) ? '끝남'
    : idle < 3 * 60_000 ? '🟢 진행 중' : idle < 10 * 60_000 ? '🟡 잠시 멈춤' : '⚪ 중단 추정';
  return { where, state, idleMin: Math.round(idle / 60_000) };
}

