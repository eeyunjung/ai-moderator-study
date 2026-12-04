import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error JS 모듈
import worker from '../worker/index.js';

const env = { ALLOWED_ORIGINS: 'http://localhost:4173', MODEL: 'test-model', OPENAI_API_KEY: 'sk-test-not-real', FIREBASE_PROJECT_ID: 'proj' };
const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const token = (uid: string) => `${b64({ alg: 'none' })}.${b64({ user_id: uid })}.sig`;
const UID = 'abcdefghij1234567890ABCD';
const body = JSON.stringify({ role: 'debater', claimId: 'F03', claimText: 'x', side: 'false', lang: 'en', first: true, state: { initial: 'true', current: 'true' }, msgs: [{ sender: 'participant', text: 'hi there' }] });
const call = (headers: Record<string, string>) => worker.fetch(new Request('https://w.example/', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:4173', ...headers }, body }), env);

afterEach(() => vi.unstubAllGlobals());
function mockFetch(firestore: { ok: boolean; status?: string }) {
  const f = vi.fn(async (url: string) => {
    if (String(url).includes('firestore.googleapis.com')) return new Response(JSON.stringify(firestore.status ? { fields: { status: { stringValue: firestore.status } } } : {}), { status: firestore.ok ? 200 : 403 });
    return new Response(JSON.stringify({ choices: [{ message: { content: 'ok reply' } }] }), { status: 200 });
  });
  vi.stubGlobal('fetch', f);
  return f;
}
const openaiCalls = (f: ReturnType<typeof vi.fn>) => f.mock.calls.filter((c) => String(c[0]).includes('api.openai.com')).length;

describe('Worker 서버 측 인증', () => {
  it('인증 헤더가 없으면 401이고 OpenAI를 호출하지 않는다 (Origin을 위조해도)', async () => {
    const f = mockFetch({ ok: true, status: 'rounds' });
    expect((await call({})).status).toBe(401);
    expect(openaiCalls(f)).toBe(0);
  });
  it('형식이 틀린 토큰은 401', async () => {
    const f = mockFetch({ ok: true, status: 'rounds' });
    expect((await call({ authorization: 'Bearer not-a-jwt' })).status).toBe(401);
    expect(openaiCalls(f)).toBe(0);
  });
  it('Firestore가 거절하면(위조 토큰·남의 uid·참가 기록 없음) 401', async () => {
    const f = mockFetch({ ok: false });
    expect((await call({ authorization: `Bearer ${token('zyxwvutsrq0987654321ZYXW')}` })).status).toBe(401);
    expect(openaiCalls(f)).toBe(0);
  });
  it('토론 단계(rounds)가 아닌 참가자는 401', async () => {
    const f = mockFetch({ ok: true, status: 'demographics' });
    expect((await call({ authorization: `Bearer ${token('qqqqqqqqqq1111111111QQQQ')}` })).status).toBe(401);
    expect(openaiCalls(f)).toBe(0);
  });
  it('허용되지 않은 Origin은 403', async () => {
    mockFetch({ ok: true, status: 'rounds' });
    expect((await call({ origin: 'https://evil.example', authorization: `Bearer ${token('wwwwwwwwww2222222222WWWW')}` })).status).toBe(403);
  });
  it('참가 중인 사람(rounds)이면 통과해 OpenAI 응답을 돌려준다', async () => {
    const f = mockFetch({ ok: true, status: 'rounds' });
    const r = await call({ authorization: `Bearer ${token('eeeeeeeeee3333333333EEEE')}` });
    expect(r.status).toBe(200);
    expect((await r.json()).text).toBe('ok reply');
    expect(openaiCalls(f)).toBe(1);
  });
  it('참가자별 분당 호출 제한', async () => {
    mockFetch({ ok: true, status: 'rounds' });
    const h = { authorization: `Bearer ${token('rrrrrrrrrr4444444444RRRR')}` };
    let last = 200;
    for (let i = 0; i < 14; i++) last = (await call(h)).status;
    expect(last).toBe(429);
  });
});
