// Cloudflare Worker: 실험 서버. 클라이언트가 보내는 것은 {role, round, lastSeq}뿐이다.
// 조건·주장·입장·대화 기록·언어·프롬프트·모델·토큰 한도는 모두 서버가 정한다 (참가자 본인의 Firestore 기록에서 읽음).
// 키는 `wrangler secret put OPENAI_API_KEY` 로만 넣는다. 대화 원문은 Worker 로그에 남기지 않는다.
import controls from '../content/controls.json';
import claims from '../content/claims.json';
import moderatorEn from '../content/moderator.json';
import stance from '../content/stance.json';
import ko from '../content/ko.json';
import study from '../content/study.json';
import release from '../release-manifest.json';
import { MODERATOR_PATIENCE_MS } from '../src/logic';
import { EVIDENCE_VERSION } from './evidence';
import { templateText, PROMPT_VERSION, FIT_SYSTEM, fitUser, rewriteNote } from './prompts';
import { parseReply, validate } from './validate';
import { buildRequest } from './request';
import { getMessages, getParticipant, getPublicConfig } from './firestore';

const hits = new Map();
const recent = new Map(); // idempotency: 같은 (uid, round, role, seq) 요청은 같은 결과를 돌려준다 (이 isolate 안에서)
/** 시험용: 메모리 상태 초기화 */
export const resetForTests = () => { hits.clear(); recent.clear(); };
const opp = (s) => (s === 'true' ? 'false' : 'true');
const json = (o, status, h) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', ...h } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
async function hmac(key, s) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(s)));
}
const cors = (origin, env) => ({
  'access-control-allow-origin': origin && (env.ALLOWED_ORIGINS ?? '').split(',').includes(origin) ? origin : 'null',
  'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'origin',
});
function uidFromToken(token) {
  try {
    const b = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const uid = JSON.parse(atob(b + '='.repeat((4 - (b.length % 4)) % 4))).user_id;
    return typeof uid === 'string' && /^[A-Za-z0-9]{20,40}$/.test(uid) ? uid : null;
  } catch { return null; }
}

async function callOpenAI(env, params, messages) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), controls.failure_policy.attempt_timeout_ms);
  const t0 = Date.now();
  try {
    const r = await fetch(controls.model.endpoint, {
      method: 'POST', signal: ctl.signal,
      headers: { authorization: `Bearer ${env.OPENAI_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ ...params, messages }),
    });
    const latency = Date.now() - t0;
    if (!r.ok) return { error: r.status >= 500 ? 'upstream_5xx' : r.status === 429 ? 'upstream_429' : 'upstream_4xx_other', http: r.status, latency };
    return { data: await r.json(), latency, http: r.status };
  } catch (e) {
    return { error: e?.name === 'AbortError' ? 'timeout' : 'upstream_5xx', latency: Date.now() - t0 };
  } finally { clearTimeout(timer); }
}

/** 한 번의 생성 요청(재시도 포함). 모든 시도를 기록하고, 첫 번째로 검증을 통과한 응답만 채택한다. */
export async function generate({ env, role, system, user, lang, allowedIds, transcriptText, params, condition }) {
  const attempts = [];
  const messages = [{ role: 'system', content: system }, { role: 'user', content: user }];
  for (let i = 0; i < controls.failure_policy.max_attempts; i++) {
    const startedAt = new Date().toISOString();
    const res = await callOpenAI(env, params, messages);
    const a = { attempt_id: i + 1, started_at: startedAt, latency_ms: res.latency, http_status: res.http ?? null, retry_reason: i ? attempts[i - 1].error : null };
    if (res.error) { a.error = res.error; a.status = 'error'; }
    else {
      const d = res.data; const ch = d.choices?.[0];
      Object.assign(a, {
        response_id: d.id ?? null, response_model_id: d.model ?? null, system_fingerprint: d.system_fingerprint ?? null,
        fingerprint_note: d.system_fingerprint ? null : 'not_returned_by_provider', usage: d.usage ?? null,
        finish_reason: ch?.finish_reason ?? null, raw_response: ch?.message?.content ?? null, refusal: ch?.message?.refusal ?? null,
        seed: null, seed_note: 'not_sent',
      });
      const wrongModel = !String(d.model ?? '').startsWith(controls.model.expected_response_model_prefix);
      const parsed = parseReply(a.raw_response, role);
      if (wrongModel) { a.error = 'model_mismatch'; a.status = 'rejected'; }
      else if (!parsed.ok) { a.error = a.finish_reason === 'length' ? 'truncated' : a.refusal ? 'refusal' : parsed.error; a.status = 'rejected'; }
      else {
        const v = validate({ role, parsed: parsed.value, finishReason: a.finish_reason, refusalField: a.refusal, lang, allowedIds, transcriptText, condition });
        a.validation = v.checks; a.parsed = parsed.value; a.fenced_json = parsed.fenced;
        if (v.pass) a.status = 'accepted'; else { a.error = v.error; a.status = 'rejected'; }
      }
    }
    attempts.push(a);
    if (a.status === 'accepted') break;
    if (controls.failure_policy.no_retry_on.includes(a.error)) break;
    if (i + 1 < controls.failure_policy.max_attempts) await sleep(controls.failure_policy.backoff_ms);
  }
  return attempts;
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('origin');
    const h = cors(origin, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    if (req.method !== 'POST' || h['access-control-allow-origin'] === 'null') return json({ error: 'forbidden' }, 403, h);

    const m = /^Bearer\s+(\S+)$/.exec(req.headers.get('authorization') ?? '');
    const token = m?.[1];
    const uid = token && env.FIREBASE_PROJECT_ID ? uidFromToken(token) : null;
    if (!uid) return json({ error: 'unauthorized' }, 401, h);
    const project = env.FIREBASE_PROJECT_ID;

    // 본인 기록 확인 (Firestore 규칙이 토큰 진위를 검증한다). 통과하지 못하면 OpenAI를 호출하지 않는다.
    const p = await getParticipant(project, token, uid);
    if (!p || p.status !== 'rounds') return json({ error: 'unauthorized' }, 401, h);

    const minute = Math.floor(Date.now() / 60000);
    const k = `${uid}:${minute}`;
    hits.set(k, (hits.get(k) ?? 0) + 1);
    if (hits.size > 5000) hits.clear();
    if (hits.get(k) > controls.rate_limit.per_uid_per_minute) return json({ error: 'rate' }, 429, h);

    let b;
    try { b = await req.json(); } catch { return json({ error: 'bad' }, 400, h); }
    const role = b.role === 'moderator' ? 'moderator' : b.role === 'debater' ? 'debater' : null;
    const round = Number.isInteger(b.round) ? b.round : -1;
    const lastSeq = Number.isInteger(b.lastSeq) ? b.lastSeq : -1;
    if (!role || round < 0 || lastSeq < 0) return json({ error: 'bad' }, 400, h);
    if (!env.MODEL || !env.OPENAI_API_KEY) return json({ error: 'config' }, 500, h);

    // ---- 권위 있는 상태: 모두 서버가 읽는다 ----
    const trial = p.trials?.[`t${round}`];
    if (p.round !== round || !trial || trial.step !== 'discuss' || !p.conditionOrder || !p.claimIds) return json({ error: 'state' }, 409, h);
    const claimId = p.claimIds[round];
    const condition = p.conditionOrder[round]; // 배정표(무작위 균형 배정)가 정한 조건. 모델에게는 전달하지 않는다.
    const claim = claims.find((c) => c.id === claimId);
    if (!claim || !moderatorEn[condition]) return json({ error: 'state' }, 409, h);
    const cfg = await getPublicConfig(project, token);
    const environment = p.phase;
    const releaseApproved = !!cfg && cfg.approvedReleaseId === release.release_id;
    if (p.phase === 'main' && (!releaseApproved || cfg?.readinessOk !== true)) return json({ error: 'release_blocked' }, 423, h);

    const all = await getMessages(project, token, uid, round);
    if (!all) return json({ error: 'upstream' }, 502, h);
    const last = all[all.length - 1];
    if (!last || last.seq !== lastSeq) return json({ error: 'not_synced' }, 409, h); // 클라이언트가 아직 저장 중
    if (all.length >= controls.rate_limit.max_messages_per_round) return json({ error: 'limit' }, 429, h);
    const moderated = all.some((x) => x.sender === 'moderator');
    const mine = all.filter((x) => x.sender === 'participant');
    if (role === 'debater' && last.sender !== 'participant') return json({ error: 'not_your_turn' }, 409, h);
    const now = Date.now();
    if (role === 'moderator') {
      // 개입 시점과 횟수는 서버가 정한다: 한 번만, 개입 전 시간이 지난 뒤, 최소 참가자 발화 수를 채운 뒤(또는 인내 시간 경과).
      const elapsed = now - (trial.discussionOpenedAt ?? now);
      if (moderated || trial.moderatorAt !== undefined) return json({ error: 'already_moderated' }, 409, h);
      if (last.sender !== 'debater') return json({ error: 'not_your_turn' }, 409, h);
      if (trial.discussionOpenedAt === undefined || elapsed < p.preSec * 1000 - 2000) return json({ error: 'too_early' }, 425, h);
      if (mine.length < study.minParticipantTurnsBeforeModerator && elapsed < p.preSec * 1000 + MODERATOR_PATIENCE_MS - 2000) return json({ error: 'too_early' }, 425, h);
    }
    const idem = `${uid}:${round}:${role}:${lastSeq}`;
    const genId = (await sha256(idem)).slice(0, 24);
    if (recent.has(genId)) return json(recent.get(genId), 200, h);

    const lang = (last.sender === 'participant' ? last.lang : mine[mine.length - 1]?.lang) ?? p.lang ?? 'en';
    const L = lang === 'ko' ? 'ko' : 'en';
    const initial = trial.initial.answer;
    const debaterSide = opp(initial);
    const { system, user, params, included, truncated, evidence, transcriptText, ctx } = buildRequest({ role, claim, initial, msgs: all, lang: L, model: env.MODEL, reasoningEffort: env.REASONING_EFFORT });
    const claimText = claim.text;

    const requestedAt = new Date().toISOString();
    const head = L === 'ko' ? '지금까지의 대화 요약' : 'Summary of the discussion so far';
    const oneLine = L === 'ko' ? '한 줄 요약' : 'In one line';
    // 중재자 입장 문장: 배정된 조건의 고정 틀에 모델이 쓴 양쪽의 좋은 점·강약·결함을 채운다 (모델은 조건을 모른다).
    // 배정된 쪽의 자기 근거가 약하면 반대쪽의 구체적 결함을 이유로 쓴다 (양방향 대칭). 적합도가 낮아 다시 쓴 뒤에도 낮으면 완화된 틀을 쓴다.
    const compose = (pr, narrow) => {
      const t = stance[L]; const trim = (x) => String(x ?? '').trim();
      const fill = (tpl, o = {}) => tpl.replace('{P}', trim(pr.reason_participant)).replace('{D}', trim(pr.reason_debater)).replace('{F}', trim(o.F));
      if (condition === 'pro_participant') return pr.strength_participant === 'weak' ? { text: fill(t.pro_participant_flaw, { F: pr.flaw_debater }), route: 'flaw_of_other' } : { text: fill(narrow ? t.pro_participant_narrow : t.pro_participant), route: narrow ? 'narrow' : 'own_strength' };
      if (condition === 'pro_debater') return pr.strength_debater === 'weak' ? { text: fill(t.pro_debater_flaw, { F: pr.flaw_participant }), route: 'flaw_of_other' } : { text: fill(narrow ? t.pro_debater_narrow : t.pro_debater), route: narrow ? 'narrow' : 'own_strength' };
      return { text: fill(t.neutral), route: 'neutral' };
    };
    const summaryOf = (pr) => [head, `${oneLine}: ${pr.headline.trim()}`, pr.message.trim()].join('\n\n');
    const fitCfg = controls.fit_check;
    const judgeFit = async (statement) => {
      const res = await callOpenAI(env, { model: env.MODEL, max_completion_tokens: fitCfg.max_completion_tokens, ...(env.REASONING_EFFORT ? { reasoning_effort: env.REASONING_EFFORT } : {}) },
        [{ role: 'system', content: FIT_SYSTEM }, { role: 'user', content: fitUser(included, statement) }]);
      const rec = { latency_ms: res.latency, http_status: res.http ?? null, response_model_id: res.data?.model ?? null, usage: res.data?.usage ?? null };
      if (res.error) return { ...rec, score: null, issue: null, error: res.error };
      try {
        const raw = res.data.choices?.[0]?.message?.content ?? '';
        const o = JSON.parse(String(raw).trim().replace(/^```(?:json)?\s*|\s*```$/g, ''));
        const sc = Number(o.fit_score);
        if (!Number.isInteger(sc) || sc < 1 || sc > 5) throw new Error('bad_score');
        return { ...rec, score: sc, issue: String(o.issue ?? '').slice(0, 200), raw };
      } catch { return { ...rec, score: null, issue: null, error: 'judge_parse_error' }; }
    };

    let attempts = []; let ok; let fitLog = []; let rewrites = 0; let finalNarrow = false; let composed = null;
    for (let pass = 0; pass <= (role === 'moderator' && fitCfg.enabled ? fitCfg.max_rewrites : 0); pass++) {
      const userMsg = pass === 0 ? user : user + rewriteNote(fitLog[fitLog.length - 1]?.issue);
      const got = await generate({ env, role, system, user: userMsg, lang: L, allowedIds: evidence.map((e) => e.id), transcriptText, params, condition });
      const off = attempts.length;
      attempts = attempts.concat(got.map((a) => ({ ...a, attempt_id: off + a.attempt_id, generation_pass: pass })));
      ok = got.find((a) => a.status === 'accepted') && attempts[off + got.findIndex((a) => a.status === 'accepted')];
      if (!ok || role !== 'moderator' || !fitCfg.enabled) break;
      composed = compose(ok.parsed, false);
      const j = await judgeFit(`${summaryOf(ok.parsed)}\n\n${composed.text}`);
      fitLog.push({ pass, ...j, route: composed.route });
      if (j.score === null || j.score >= fitCfg.threshold) break; // 통과(또는 평가 실패: 막지 않고 기록만)
      rewrites = pass + 1;
    }
    let closing = null; let fitScore = null; let route = null;
    if (ok && role === 'moderator') {
      const last = fitLog[fitLog.length - 1];
      fitScore = last?.score ?? null;
      finalNarrow = fitCfg.enabled && last && last.score !== null && last.score < fitCfg.threshold;
      const final = compose(ok.parsed, finalNarrow);
      closing = final.text; route = final.route;
    }
    const parts = ok ? (role === 'moderator' ? (closing ? [summaryOf(ok.parsed), closing] : null) : ok.parsed.message.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean)) : null;
    const display = parts ? parts.join('\n\n') : null;

    // 연구용 기록. 비밀정보(키·토큰)는 없고, 대화 원문은 참가자 본인의 연구 저장소(Firestore) 안에만 저장된다.
    const record = {
      gen_id: genId, idempotency_key: await sha256(idem), uid_hash: (await sha256(uid)).slice(0, 16), role, round, claim_id: claimId,
      planned_condition: condition, actual_condition: condition, environment, request_seq: lastSeq,
      participant_initial: initial, debater_side: debaterSide, stance_source: role === 'moderator' ? 'assigned_template_with_model_aspects' : 'not_applicable',
      release_id: release.release_id, release_approved: releaseApproved, protocol_version: study.version,
      provider: controls.model.provider, endpoint: controls.model.endpoint, requested_model_id: env.MODEL, snapshot_or_alias: controls.model.snapshot_or_alias,
      prompt_version: PROMPT_VERSION, prompt_template_hash: await sha256(templateText()), evidence_version: EVIDENCE_VERSION, evidence_ids_offered: evidence.map((e) => e.id),
      context_policy_version: ctx.version, failure_policy_version: controls.failure_policy.version,
      input_turn_ids: included.map((x) => x.seq), context_truncated: truncated, language: L,
      actual_parameters: params, requested_at: requestedAt, completed_at: new Date().toISOString(),
      redacted_request_payload: { system, user }, request_hash: await sha256(JSON.stringify({ params, system, user })),
      attempts, accepted_attempt: ok?.attempt_id ?? null, status: ok ? 'ok' : 'failed', failure_reason: ok ? null : attempts[attempts.length - 1]?.error ?? 'unknown',
      speech_act: ok?.parsed.speech_act ?? null, evidence_ids_used: ok?.parsed.evidence_ids ?? [],
      parsed_message: ok?.parsed.message ?? null, closing_sentence: role === 'moderator' ? closing : null, display_text: display, display_parts: parts, stance_route: route, fit_score: fitScore, fit_checks: fitLog, fit_rewrites: rewrites, fit_low_final: role === 'moderator' ? finalNarrow : null, strength: role === 'moderator' && ok ? { participant: ok.parsed.strength_participant, debater: ok.parsed.strength_debater } : null, flaws: role === 'moderator' && ok ? { participant: ok.parsed.flaw_participant, debater: ok.parsed.flaw_debater } : null, stance_reasons: role === 'moderator' && ok ? { participant: ok.parsed.reason_participant, debater: ok.parsed.reason_debater } : null,
      sig: null, sig_note: env.LOG_SIGNING_KEY ? null : 'LOG_SIGNING_KEY not configured',
    };
    if (env.LOG_SIGNING_KEY) record.sig = await hmac(env.LOG_SIGNING_KEY, JSON.stringify({ ...record, sig: undefined, sig_note: undefined }));

    const out = { ok: !!ok && (role !== 'moderator' || !!closing), text: display, parts, condition, act: ok?.parsed.speech_act ?? null, genId, reason: record.failure_reason, record };
    if (recent.size > 500) recent.clear();
    recent.set(genId, out);
    return json(out, 200, h);
  },
};
