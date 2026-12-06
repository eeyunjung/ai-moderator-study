// 실제 AI 모델 호출 (중계 서버 경유). 클라이언트는 {role, round, lastSeq}만 보낸다.
// 조건·주장·입장·대화 기록·프롬프트·모델·토큰 한도는 서버가 참가자 본인의 기록에서 직접 정한다.
// 주소가 없거나 서버가 실패(검증 통과 못함·시간 초과 등)하면 ok=false를 돌려주고, 호출한 쪽이 승인된 규칙 기반 응답으로 대신한다.
import { connect } from '../firebase';

const URL = import.meta.env.VITE_AI_PROXY_URL as string | undefined;
export const aiEnabled = !!URL;
/** 서버의 재시도(2회 × 20초)를 기다릴 수 있는 시간 */
const CLIENT_TIMEOUT_MS = 50_000;

export interface Generation {
  ok: boolean;
  text: string | null;
  /** 중재자는 두 말풍선으로 나누어 보인다: [요약, 입장 문장] */
  parts?: string[] | null;
  /** 중재자: 서버가 맥락으로 고른, 실제로 나간 쏠림 */ condition?: string | null;
  act: string | null;
  genId: string | null;
  reason: string | null;
  /** 서버가 만든 연구용 기록 전체 (Firestore llmLog에 그대로 저장한다) */
  record: Record<string, unknown> | null;
}
const none = (reason: string): Generation => ({ ok: false, text: null, act: null, genId: null, reason, record: null });

export async function generate(role: 'debater' | 'moderator', round: number, lastSeq: number): Promise<Generation> {
  if (!URL) return none('proxy_not_configured');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), CLIENT_TIMEOUT_MS);
  try {
    const token = await connect('main').auth.currentUser?.getIdToken();
    if (!token) return none('no_token');
    // 방금 저장한 참가자 메시지가 서버에 아직 보이지 않으면(409 not_synced) 잠시 뒤 다시 묻는다. 이것은 재생성이 아니라 같은 요청의 재전송이다.
    for (let i = 0; i < 4; i++) {
      const r = await fetch(URL, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ role, round, lastSeq }), signal: ctl.signal });
      if (r.status === 409 && ((await r.json().catch(() => ({}))) as { error?: string }).error === 'not_synced') { await new Promise((x) => setTimeout(x, 700)); continue; }
      if (!r.ok) return none(`http_${r.status}`);
      return (await r.json()) as Generation;
    }
    return none('not_synced');
  } catch { return none('client_timeout_or_network'); } finally { clearTimeout(timer); }
}
