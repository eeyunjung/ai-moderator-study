import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error JS 모듈
import worker, { resetForTests } from '../worker/index.js';
import { baseWorld, ENV, install, token, UID } from './helpers/fakeCloud';

const call = (body: unknown, headers: Record<string, string> = {}, env = ENV) =>
  worker.fetch(new Request('https://w.example/', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:4173', ...headers }, body: JSON.stringify(body) }), env);
const GOOD = { role: 'debater', round: 0, lastSeq: 0 };
const auth = (uid = UID) => ({ authorization: `Bearer ${token(uid)}` });
afterEach(() => { vi.unstubAllGlobals(); resetForTests(); });

describe('Worker 서버 측 인증', () => {
  it('인증 헤더가 없으면 401이고 OpenAI를 호출하지 않는다 (Origin을 위조해도)', async () => {
    const s = install(baseWorld());
    expect((await call(GOOD)).status).toBe(401);
    expect(s.openaiCalls()).toHaveLength(0);
  });
  it('형식이 틀린 토큰은 401', async () => {
    const s = install(baseWorld());
    expect((await call(GOOD, { authorization: 'Bearer not-a-jwt' })).status).toBe(401);
    expect(s.openaiCalls()).toHaveLength(0);
  });
  it('다른 사람의 uid로 위조한 토큰(다른 세션 접근)은 Firestore가 거절해 401', async () => {
    const s = install(baseWorld()); // 기록 주인은 UID
    expect((await call(GOOD, auth('zyxwvutsrq0987654321ZYXW'))).status).toBe(401);
    expect(s.openaiCalls()).toHaveLength(0);
  });
  it('토론 단계(rounds)가 아닌 참가자는 401', async () => {
    const w = baseWorld(); w.participant.status = 'demographics';
    const s = install(w);
    expect((await call(GOOD, auth())).status).toBe(401);
    expect(s.openaiCalls()).toHaveLength(0);
  });
  it('허용되지 않은 Origin은 403', async () => {
    install(baseWorld());
    expect((await call(GOOD, { ...auth(), origin: 'https://evil.example' })).status).toBe(403);
  });
  it('참가 중인 사람이면 통과해 검증된 응답을 돌려준다', async () => {
    const s = install(baseWorld());
    const r = await call(GOOD, auth());
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.ok).toBe(true);
    expect(s.openaiCalls()).toHaveLength(1);
  });
  it('참가자별 분당 호출 제한 (같은 요청은 캐시되지만 제한은 요청 수 기준)', async () => {
    const w = baseWorld(); const uid = 'rrrrrrrrrr4444444444RRRR'; w.ownerUid = uid;
    install(w);
    let last = 200;
    for (let i = 0; i < 14; i++) last = (await call(GOOD, auth(uid))).status;
    expect(last).toBe(429);
  });
  it('키가 없으면 500 (조용히 다른 모델로 바꾸지 않는다)', async () => {
    install(baseWorld());
    expect((await call(GOOD, auth(), { ...ENV, OPENAI_API_KEY: '' })).status).toBe(500);
  });
});
