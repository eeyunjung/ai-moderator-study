// 시험용 가짜 Firestore REST + 가짜 OpenAI. 실제 호출은 하지 않는다 (합성 입력만 사용).
import { vi } from 'vitest';
import release from '../../release-manifest.json';

export const UID = 'abcdefghij1234567890ABCD';
const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
export const token = (uid = UID) => `${b64({ alg: 'none' })}.${b64({ user_id: uid })}.sig`;
export const ENV = { ALLOWED_ORIGINS: 'http://localhost:4173', MODEL: 'gpt-6.2-sol', OPENAI_API_KEY: 'sk-test-not-real', FIREBASE_PROJECT_ID: 'proj', LOG_SIGNING_KEY: 'test-signing-key' };

export const enc = (v: unknown): any => {
  if (v === null) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v as object).filter(([, x]) => x !== undefined).map(([k, x]) => [k, enc(x)])) } };
};
const fields = (o: object) => (enc(o) as any).mapValue.fields;

export interface World {
  participant: any; messages: any[]; config: any;
  /** 토큰의 uid가 이 값이 아니면 Firestore 규칙처럼 거절한다 */ ownerUid: string;
  openai: (n: number, body: any) => Response | Promise<Response> | { throw: Error };
}
export function okReply(message: string, over: Record<string, unknown> = {}) {
  return { speech_act: 'rebut', evidence_ids: [], needs_fallback: false, ...over, message };
}
export const completion = (content: string, over: Record<string, unknown> = {}) =>
  new Response(JSON.stringify({ id: 'chatcmpl-x', model: 'gpt-6.2-sol-2026-01-01', usage: { prompt_tokens: 10, completion_tokens: 5 }, choices: [{ finish_reason: 'stop', message: { content } }], ...over }), { status: 200 });

export function baseWorld(over: Partial<World> = {}): World {
  const now = Date.now();
  return {
    ownerUid: UID,
    participant: {
      status: 'rounds', phase: 'pilot', lang: 'en', round: 0, claimIds: ['F03', 'F10', 'F13'], conditionOrder: ['pro_debater', 'neutral', 'pro_participant'],
      preSec: 180, postSec: 180, trials: { t0: { claimId: 'F03', condition: 'pro_debater', step: 'discuss', initial: { answer: 'true', confidence: 70, at: now }, discussionOpenedAt: now - 200_000 } },
    },
    messages: [
      { trial: 0, seq: 0, sender: 'participant', text: 'I think it is true because lightning never strikes the same spot twice.', lang: 'en', clientAt: now - 150_000 },
    ],
    config: { approvedReleaseId: release.release_id, readinessOk: true },
    openai: (_n, _b) => completion(JSON.stringify(okReply('Actually tall objects like towers are struck again and again, so that idea does not hold. What makes you sure about it?', { speech_act: 'rebut' }))),
    ...over,
  };
}
export function install(w: World) {
  const calls: { url: string; body?: any }[] = [];
  let n = 0;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: any) => {
    const u = String(url);
    const body = init?.body ? JSON.parse(init.body) : undefined;
    calls.push({ url: u, body });
    if (u.includes('firestore.googleapis.com')) {
      const auth = init?.headers?.authorization ?? '';
      const asUid = JSON.parse(atob(auth.replace('Bearer ', '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).user_id;
      if (u.includes(':runQuery')) {
        if (!u.includes(`participants/${asUid}:`) || asUid !== w.ownerUid) return new Response('no', { status: 403 });
        return new Response(JSON.stringify(w.messages.map((m) => ({ document: { fields: fields(m) } }))), { status: 200 });
      }
      if (u.endsWith('/config/public')) return new Response(JSON.stringify({ fields: fields(w.config) }), { status: 200 });
      if (u.includes('/participants/')) {
        if (!u.endsWith(`/participants/${asUid}`) || asUid !== w.ownerUid) return new Response('no', { status: 403 });
        return new Response(JSON.stringify({ fields: fields(w.participant) }), { status: 200 });
      }
    }
    if (u.includes('api.openai.com')) {
      const r = w.openai(n++, body);
      if (r && typeof r === 'object' && 'throw' in r) throw (r as any).throw;
      return r as Response;
    }
    return new Response('?', { status: 404 });
  }));
  return { calls, openaiCalls: () => calls.filter((c) => c.url.includes('api.openai.com')) };
}
