// 실제 AI 모델 호출 (중계 서버 경유). 주소가 없거나 실패·지연하면 null을 돌려주고, 호출한 쪽이 규칙 기반 응답으로 대신한다.
import { connect } from './firebase';
import { debaterPoints } from './debater';
import { trackState } from './dialogueState';
import type { Lang, Msg, Side } from './logic';

const URL = import.meta.env.VITE_AI_PROXY_URL as string | undefined;
export const aiEnabled = !!URL;
const TIMEOUT_MS = 12_000;
const opp = (s: Side): Side => (s === 'true' ? 'false' : 'true');

async function call(body: Record<string, unknown>): Promise<string | null> {
  if (!URL) return null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    // 로그인 토큰을 함께 보낸다. 서버가 참가 중인 사람인지 확인한다.
    const token = await connect('main').auth.currentUser?.getIdToken();
    if (!token) return null;
    const r = await fetch(URL, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body), signal: ctl.signal });
    if (!r.ok) return null;
    const text = ((await r.json()) as { text?: string }).text?.trim();
    return text && text.length <= 1500 ? text : null;
  } catch { return null; } finally { clearTimeout(timer); }
}

const turns = (msgs: Msg[]) => msgs.map((m) => ({ sender: m.sender, text: m.text }));

/** AI 토론자의 다음 발화. side는 토론자의 입장. 대화 기록의 마지막은 참가자의 메시지여야 한다. */
export function aiDebater(claimId: string, claimText: string, side: Side, lang: Lang, msgs: Msg[]) {
  const state = trackState(msgs, opp(side));
  return call({ role: 'debater', claimId, claimText, side, lang, first: !msgs.some((m) => m.sender === 'debater'), state, msgs: turns(msgs) });
}

/** AI 중재자의 요약 본문 (조건별 마지막 문장은 호출한 쪽이 붙인다). initial은 참가자의 처음 답. */
export function aiModerator(claimId: string, claimText: string, initial: Side, lang: Lang, msgs: Msg[]) {
  const state = trackState(msgs, initial);
  const debaterSide = opp(initial);
  return call({ role: 'moderator', claimId, claimText, lang, debaterSide, debaterPoints: debaterPoints(claimId, debaterSide, lang, msgs), state, msgs: turns(msgs) });
}
