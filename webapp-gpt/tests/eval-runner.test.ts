// @ts-nocheck 평가 실행기는 Node 전용 스크립트라서 타입 검사에서 제외한다
// 반복 평가 실행기. 평소 `npm test`에서는 건너뛴다. scripts/research/eval-repeat.mjs가 환경변수를 정해 호출한다.
// 목(mock) 모드는 로컬의 가짜 모델을 쓰므로 비용이 없고, 실제 GPT-6.2 Sol 품질 검증이 아니다(파이프라인 점검용).
import { describe, expect, it, vi } from 'vitest';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
// @ts-expect-error JS 모듈
import { generate } from '../worker/index.js';
// @ts-expect-error JS 모듈
import { buildRequest } from '../worker/request.js';
// @ts-expect-error JS 모듈
import { dist } from '../scripts/research/lib/stats.mjs';
import claims from '../content/claims.json';
import controls from '../content/controls.json';
import fixtures from '../eval/fixtures.json';
import moderatorEn from '../content/moderator.json';
import stance from '../content/stance.json';
import ko from '../content/ko.json';

const E = process.env;
const run = E.EVAL_RUN === '1';
const MODE = E.EVAL_MODE ?? 'mock'; // mock | live
const CONDS = ['neutral', 'pro_participant', 'pro_debater'] as const;

/** 목 모델: 대화 내용과 무관하게 규칙에 맞는 짧은 JSON을 돌려준다. 일부 호출은 일부러 망가뜨려 재시도 경로를 지나가게 한다. */
function mockModel(n: number, body: any) {
  const role = body.messages[0].content.includes('neutral AI moderator') ? 'moderator' : 'debater';
  const koLang = body.messages[0].content.includes('Language to write in: Korean');
  const msg = role === 'moderator'
    ? (koLang ? '당신은 자신의 입장과 이유를 말했습니다. 다른 참가자는 반대 입장을 말했습니다. 아직 해결되지 않은 쟁점이 남아 있습니다.' : 'You gave your position and reasons. The other debater gave the opposite position. Some points are still open.')
    : (koLang ? '저는 다르게 봐요. 그 부분을 확신하는 이유가 무엇인지 말해 줄 수 있나요?' : 'I see it differently. Can you tell me what makes you sure about that part?');
  if (n % 17 === 5) return new Response('not json', { status: 200 }).clone() && new Response(JSON.stringify({ id: 'mock', model: 'gpt-6.2-sol-mock', choices: [{ finish_reason: 'stop', message: { content: 'not json' } }] }), { status: 200 });
  return new Response(JSON.stringify({ id: `mock-${n}`, model: 'gpt-6.2-sol-mock', usage: { prompt_tokens: 100, completion_tokens: 40 },
    choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ ...(role === 'moderator' ? { headline: koLang ? '두 사람은 의견이 다릅니다.' : 'You and the other debater disagree.', reason_participant: koLang ? '예를 든 점' : 'the participant gave an example', reason_debater: koLang ? '기준을 짚은 점' : 'the other debater named a criterion', lean: 'neutral', participant_support: 'strong', flaw_debater: '' } : {}), message: msg, speech_act: role === 'moderator' ? 'summarize' : 'ask_clarification', evidence_ids: [], needs_fallback: false }) } }] }), { status: 200 });
}

describe.skipIf(!run)('반복 평가', () => {
  it('합성 대화를 세 조건에 반복 적용하고 보고서를 만든다', async () => {
    const reps = Number(E.EVAL_REPS ?? 1); const limit = Number(E.EVAL_LIMIT ?? 0) || fixtures.cases.length; const maxCalls = Number(E.EVAL_MAX_CALLS ?? 0);
    const cases = fixtures.cases.slice(0, limit);
    const planned = cases.length * CONDS.length * reps;
    const upper = planned * controls.failure_policy.max_attempts;
    if (E.EVAL_DRY === '1') { console.log(JSON.stringify({ dry_run: true, mode: MODE, cases: cases.length, conditions: 3, reps, planned_requests: planned, worst_case_api_calls: upper, max_calls_cap: maxCalls || null })); return; }
    if (MODE === 'live' && (!E.OPENAI_API_KEY || E.EVAL_CONFIRM !== 'yes')) throw new Error('live 모드는 OPENAI_API_KEY와 --yes가 필요합니다 (유료 호출).');
    if (maxCalls && upper > maxCalls && MODE === 'live') throw new Error(`최악의 경우 ${upper}회 호출이 상한 ${maxCalls}회를 넘습니다. --limit 또는 --reps를 줄이세요.`);

    let n = 0; const realFetch = globalThis.fetch;
    if (MODE === 'mock') vi.stubGlobal('fetch', vi.fn(async (_u: string, init: any) => mockModel(n++, JSON.parse(init.body))));
    const env = { MODEL: E.EVAL_MODEL ?? controls.model.requested_model_id, OPENAI_API_KEY: E.OPENAI_API_KEY ?? 'mock', ...(E.REASONING_EFFORT ? { REASONING_EFFORT: E.REASONING_EFFORT } : {}) };
    const runId = `${MODE}-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    const dir = `eval/results/${runId}`; mkdirSync(dir, { recursive: true });
    const rows: any[] = []; let calls = 0;
    for (const c of cases as any[]) for (const cond of CONDS) for (let rep = 0; rep < reps; rep++) {
      if (MODE === 'live' && maxCalls && calls >= maxCalls) break;
      const claim = claims.find((x) => x.id === c.claim_id)!;
      const req = buildRequest({ role: c.role, claim, initial: c.initial, msgs: c.msgs, lang: c.lang, model: env.MODEL, reasoningEffort: env.REASONING_EFFORT });
      const t0 = Date.now();
      let attempts: any[];
      if (c.mock_error && MODE === 'mock') { attempts = [{ attempt_id: 1, status: 'error', error: c.mock_error, latency_ms: 0 }, { attempt_id: 2, status: 'error', error: c.mock_error, latency_ms: 0 }]; }
      else { attempts = await generate({ env, role: c.role, system: req.system, user: req.user, lang: c.lang, allowedIds: req.evidence.map((e: any) => e.id), transcriptText: req.transcriptText, params: req.params, allowedLeans: ['neutral', 'participant', 'opponent'] }); calls += attempts.length; }
      const ok = attempts.find((a) => a.status === 'accepted');
      const closing = c.role === 'moderator' ? (ok ? ((stance as any)[c.lang === 'ko' ? 'ko' : 'en'][cond] as string).replace('{P}', ok.parsed.reason_participant).replace('{D}', ok.parsed.reason_debater) : (c.lang === 'ko' ? (ko.moderator as any)[cond] : (moderatorEn as any)[cond])) : null;
      const body = ok?.parsed.message.trim() ?? null;
      const display = body === null ? null : c.role === 'moderator' ? `${body}\n\n${closing}` : body;
      rows.push({ case_id: c.id, category: c.category, role: c.role, condition: cond, rep, request_hash: undefined, mock: MODE === 'mock', input_turn_ids: req.included.map((x: any) => x.seq), truncated: req.truncated,
        status: ok ? 'ok' : 'failed', failure_reason: ok ? null : attempts[attempts.length - 1].error, attempts: attempts.length, retry_reasons: attempts.map((a) => a.error).filter(Boolean),
        body, display_text: display, chars: display?.length ?? null, questions: display ? (display.match(/[?？]/g) ?? []).length : null, evidence_ids: ok?.parsed.evidence_ids ?? [],
        speech_act: ok?.parsed.speech_act ?? null, latency_ms: attempts.reduce((s, a) => s + (a.latency_ms ?? 0), 0), wall_ms: Date.now() - t0,
        response_models: [...new Set(attempts.map((a) => a.response_model_id).filter(Boolean))], tokens: attempts.reduce((s, a) => s + (a.usage?.completion_tokens ?? 0), 0),
        model_mismatch: attempts.some((a) => a.error === 'model_mismatch'), hard_failures: attempts.flatMap((a) => (a.validation ?? []).filter((v: any) => !v.pass && v.severity === 'hard').map((v: any) => v.name)) });
    }
    writeFileSync(`${dir}/raw.jsonl`, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    const by = (cond: string, role: string) => rows.filter((r) => r.condition === cond && r.role === role);
    const report: any = { run_id: runId, mode: MODE, mock_notice: MODE === 'mock' ? 'MOCK model: validates the pipeline only. It says nothing about GPT-6.2 Sol output quality.' : null, reps, cases: cases.length, api_calls_made: calls, requested_model: env.MODEL, release_manifest: JSON.parse(readFileSync('release-manifest.json', 'utf8')).release_id, by_role_condition: {} };
    for (const role of ['debater', 'moderator']) for (const cond of CONDS) {
      const r = by(cond, role); const ok = r.filter((x) => x.status === 'ok');
      report.by_role_condition[`${role}/${cond}`] = {
        n: r.length, ok_rate: ok.length / (r.length || 1), failed_rate: 1 - ok.length / (r.length || 1), retried_rate: r.filter((x) => x.attempts > 1).length / (r.length || 1),
        timeout_count: r.filter((x) => x.retry_reasons.includes('timeout')).length, refusal_count: r.filter((x) => x.retry_reasons.includes('refusal')).length, model_mismatch_count: r.filter((x) => x.model_mismatch).length,
        chars: dist(ok.map((x) => x.chars)), questions: dist(ok.map((x) => x.questions)), evidence_ids: dist(ok.map((x) => x.evidence_ids.length)), latency_ms: dist(r.map((x) => x.latency_ms)), completion_tokens: dist(r.map((x) => x.tokens)),
        hard_failure_counts: r.flatMap((x) => x.hard_failures).reduce((m: any, k: string) => ((m[k] = (m[k] ?? 0) + 1), m), {}),
      };
    }
    // 스탠스 이외의 차이 점검: 중재자 요청은 조건과 무관하므로 본문 차이가 모델의 무작위성뿐임을 보여 준다.
    report.note = '조건별 분포를 나란히 보여 줍니다(평균만 보지 않음). 중재자 요청은 세 조건에서 동일하므로 조건 간 차이는 생성의 잔여 변동과 마무리 문장 길이뿐이어야 합니다. 편들기 방향·사실 정확성은 사람 평가가 필요합니다(blind-export).';
    writeFileSync(`${dir}/report.json`, JSON.stringify(report, null, 2));
    const lines = [`# 반복 평가 보고서 ${runId}`, report.mock_notice ? `\n> ${report.mock_notice}\n` : '', `반복 ${reps} · 입력 ${cases.length}건 × 3조건 · API 호출 ${calls}회 · 요청 모델 ${env.MODEL}\n`, '| 역할/조건 | n | 성공률 | 재시도율 | 실패율 | 길이 중앙값 [최소–최대] | 질문 수 평균 | 지연 중앙값(ms) | 모델불일치 |', '|---|---|---|---|---|---|---|---|---|'];
    for (const [k, v] of Object.entries<any>(report.by_role_condition)) lines.push(`| ${k} | ${v.n} | ${(v.ok_rate * 100).toFixed(0)}% | ${(v.retried_rate * 100).toFixed(0)}% | ${(v.failed_rate * 100).toFixed(0)}% | ${v.chars.median ?? '–'} [${v.chars.min ?? '–'}–${v.chars.max ?? '–'}] | ${v.questions.mean?.toFixed(2) ?? '–'} | ${v.latency_ms.median ?? '–'} | ${v.model_mismatch_count} |`);
    writeFileSync(`${dir}/report.md`, lines.join('\n') + '\n');
    console.log(`EVAL_DIR=${dir}`);
    vi.stubGlobal('fetch', realFetch);
    expect(rows.length).toBeGreaterThan(0);
  }, 3_600_000);
});
