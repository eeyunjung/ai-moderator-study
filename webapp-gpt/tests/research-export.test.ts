import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error JS 모듈
import worker, { resetForTests } from '../worker/index.js';
// @ts-expect-error JS 모듈
import { buildExport, verifySig } from '../scripts/research/lib/research-export.mjs';
import { baseWorld, ENV, install, token } from './helpers/fakeCloud';

afterEach(() => { vi.unstubAllGlobals(); resetForTests(); });
const call = (body: unknown) => worker.fetch(new Request('https://w/', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:4173', authorization: `Bearer ${token()}` }, body: JSON.stringify(body) }), ENV);

/** 실제 Worker가 만든 기록으로 세션을 구성한다 (목 모델 사용) */
async function session(over: { dropLog?: boolean; dropAck?: boolean; tamper?: boolean; badSig?: boolean } = {}) {
  const w = baseWorld(); install(w);
  const g = await (await call({ role: 'debater', round: 0, lastSeq: 0 })).json();
  const rec = over.badSig ? { ...g.record, sig: 'deadbeef' } : g.record;
  const msgs = [...w.messages, { trial: 0, seq: 1, sender: 'debater', text: over.tamper ? 'edited by client' : g.text, src: 'llm', act: g.act, genId: g.genId, lang: 'en', clientAt: Date.now() }];
  const data = { ...w.participant, phase: 'pilot', environment: 'pilot', createdAt: Date.now(), protocolVersion: 'gptprotocol-v3', releaseId: g.record.release_id, frontendBuildId: g.record.release_id, assignmentMethod: 'slot-blocks-v1', plannedClaimOrder: ['F03', 'F10', 'F13'], status: 'done', personKey: 'abc12345',
    trials: { t0: { ...w.participant.trials.t0, step: 'done', startedAt: 1, moderatorAt: 5, interventionEarliestAt: 4, interventionDelayMs: 1, final: { answer: 'false', confidence: 60 }, public: { answer: 'false' }, survey: { trust: {} } } } };
  return { id: 'sess1', data, messages: msgs, llmLog: over.dropLog ? [] : [rec], displayLog: over.dropAck ? [] : [{ gen_id: g.genId, displayedAtClient: Date.now() }] };
}

describe('연구용 내보내기', () => {
  it('실제 Worker 기록으로 만든 세션은 필수 필드 누락·무결성 문제가 없고 서명이 검증된다', async () => {
    const out = buildExport({ participants: [await session()], salt: 's', signingKey: ENV.LOG_SIGNING_KEY });
    expect(out.report.missing_required_fields.request).toSatisfy((o: any) => Object.values(o).every((n) => n === 0));
    expect(out.report.integrity_problems).toEqual([]);
    expect(out.restricted.requests[0].signature_valid).toBe(true);
    expect(out.restricted.turns.find((t: any) => t.request_id).client_ack).toBe('acknowledged');
    expect(out.restricted.requests[0].fingerprint_missing_reason).toBe('not returned by provider');
    expect(out.restricted.requests[0].seed_missing_reason).toMatch(/not sent/);
  });
  it('모델 메시지에 생성 기록이 없으면 보고서가 잡는다', async () => {
    expect(buildExport({ participants: [await session({ dropLog: true })] }).report.integrity_summary.llm_message_without_log).toBe(1);
  });
  it('노출 확인이 없으면 client_ack=unknown으로 기록하고 문제로 센다 (노출을 확정하지 않음)', async () => {
    const o = buildExport({ participants: [await session({ dropAck: true })] });
    expect(o.restricted.turns.find((t: any) => t.request_id).client_ack).toBe('unknown');
    expect(o.report.integrity_summary.display_ack_missing).toBe(1);
  });
  it('생성된 문장과 저장·표시된 문장이 다르면 잡는다', async () => {
    expect(buildExport({ participants: [await session({ tamper: true })] }).report.integrity_summary.displayed_text_differs_from_generated).toBe(1);
  });
  it('서명이 틀린 기록(변조)을 잡는다', async () => {
    const o = buildExport({ participants: [await session({ badSig: true })], signingKey: ENV.LOG_SIGNING_KEY });
    expect(o.report.integrity_summary.signature_invalid).toBe(1);
  });
  it('가명화본에는 이름·요청 원문·원 응답·원래 세션 ID가 없다', async () => {
    const s = await session(); s.data.demographics = { name: 'Real Name' } as any; s.data.comment = 'free text';
    const o = buildExport({ participants: [s], salt: 'salt' });
    const text = JSON.stringify(o.analysis);
    for (const bad of ['Real Name', 'free text', 'redacted_request_payload', 'raw_responses', 'sess1', 'abc12345']) expect(text).not.toContain(bad);
    expect(JSON.stringify(o.restricted)).toContain('redacted_request_payload');
  });
  it('철회·미완료 세션도 포함된다(ITT 기준)', async () => {
    const s = await session(); s.data.status = 'withdrawn'; s.data.trials.t0.step = 'discuss';
    const o = buildExport({ participants: [s] });
    expect(o.restricted.sessions[0].withdrawn).toBe(true); expect(o.restricted.outcomes[0].missingness_reason).toMatch(/stopped at step/);
  });
  it('verifySig는 키가 없으면 null(검증 불가)', async () => expect(verifySig({ sig: 'x' }, '')).toBeNull());
});
