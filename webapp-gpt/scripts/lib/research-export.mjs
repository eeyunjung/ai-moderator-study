// 연구용 내보내기: Firestore 원자료를 session/round/turn·request/exposure/outcome 단위로 펼치고, 필수 필드 누락 보고서를 만든다.
// 세 단계로 나눈다: restricted(원문 포함, 제한 접근) / analysis(가명화, 이름·자유 응답·요청 원문 제외) / 블라인드 평가(별도 스크립트).
import { createHash, createHmac } from 'node:crypto';

const sha = (s) => createHash('sha256').update(String(s)).digest('hex');
const iso = (t) => (t && typeof t.toDate === 'function' ? t.toDate().toISOString() : t && t.seconds ? new Date(t.seconds * 1000).toISOString() : typeof t === 'number' ? new Date(t).toISOString() : t ?? null);
const orNull = (v, why) => (v === undefined || v === null ? { value: null, missing_reason: why } : { value: v });

export const REQUIRED = {
  session: ['session_id', 'pseudonymous_participant_id', 'environment', 'protocol_version', 'release_id', 'assigned_conditions', 'assignment_method', 'planned_claim_order', 'language', 'start', 'status'],
  round: ['round_id', 'claim_id', 'planned_condition', 'participant_initial_answer', 'debater_stance', 'completion_status'],
  request: ['request_id', 'role', 'idempotency_key', 'input_turn_ids', 'request_hash', 'actual_parameters', 'response_model_id', 'requested_at', 'latency_ms', 'token_usage', 'status', 'finish_reason'],
  exposure: ['actual_displayed_text', 'display_event_id', 'client_ack'],
};

/** 서명 검증: worker와 같은 규칙(sig, sig_note 제외)으로 HMAC을 다시 계산한다 */
export function verifySig(record, key) {
  if (!record.sig || !key) return null;
  const { sig, sig_note, ...rest } = record;
  return createHmac('sha256', key).update(JSON.stringify(rest)).digest('hex') === sig;
}

/**
 * @param raw {participants:[{id,data,messages:[],llmLog:[],displayLog:[]}], salt?:string, signingKey?:string}
 */
export function buildExport(raw) {
  const salt = raw.salt ?? '';
  const pid = (p) => sha(`${salt}|${p.data.personKey ?? p.id}`).slice(0, 12);
  const sessions = [], rounds = [], turns = [], requests = [], outcomes = [];
  const problems = [];
  for (const p of raw.participants) {
    const d = p.data; const sid = p.id;
    const logs = Object.fromEntries(p.llmLog.map((l) => [l.gen_id, l]));
    const shown = Object.fromEntries(p.displayLog.map((x) => [x.gen_id, x]));
    const claimIds = d.claimIds ?? [];
    const trialsArr = Object.entries(d.trials ?? {}).map(([k, t]) => ({ k, n: Number(k.slice(1)), t })).sort((a, b) => a.t.startedAt - b.t.startedAt);
    const flags = new Set();
    sessions.push({
      session_id: sid, pseudonymous_participant_id: pid(p), environment: d.environment ?? d.phase ?? null, phase: d.phase ?? null, protocol_version: d.protocolVersion ?? null, release_id: d.releaseId ?? null,
      frontend_build_id: d.frontendBuildId ?? null, backend_build_id: p.llmLog[0]?.release_id ?? null, commit_hash: null, commit_hash_missing_reason: 'not recorded per session; see release-manifest.json (commit_at_generation) for the frozen release',
      assigned_conditions: d.conditionOrder ?? null, assignment_method: d.assignmentMethod ?? null, assignment_config: d.assignment ?? null, planned_claim_order: d.plannedClaimOrder ?? d.claimIds ?? null,
      actual_claim_order: trialsArr.map((x) => x.t.claimId), language: d.lang ?? null, start: iso(d.createdAt), end: d.status === 'done' ? iso(d.updatedAt) : null, status: d.status,
      exited_early: !!d.exitedEarly, withdrawn: d.status === 'withdrawn' || d.dataChoice === 'withdraw', person_key: d.personKey ?? null, session_no: d.sessionNo ?? null, consent_version: d.consent?.version ?? null,
      configuration: d.configSnapshot ?? null, configuration_missing_reason: d.configSnapshot ? null : 'session created before config snapshot was recorded',
    });
    for (const [i, { k, n, t }] of trialsArr.map((x, i) => [i, x])) {
      const msgs = p.messages.filter((m) => m.trial === n).sort((a, b) => a.seq - b.seq);
      const mod = msgs.find((m) => m.sender === 'moderator');
      const modLog = mod?.genId ? logs[mod.genId] : null;
      const fallback = msgs.some((m) => m.src === 'rules' && m.sender !== 'participant') || !!t.technicalFlags?.fallback_used;
      const roundFlags = [...Object.keys(t.technicalFlags ?? {}), ...(msgs.some((m) => m.fallbackReason) ? ['fallback_message_shown'] : [])];
      const rid = `${sid}_t${n}`;
      rounds.push({
        round_id: rid, session_id: sid, round_index: n, order_index: i, claim_id: t.claimId, planned_condition: d.conditionOrder?.[n] ?? t.condition ?? null, actual_condition: modLog?.actual_condition ?? null,
        actual_condition_missing_reason: modLog ? null : mod ? 'moderator message was produced by the rules fallback (no model record)' : 'no moderator intervention occurred',
        participant_initial_answer: t.initial?.answer ?? null, debater_stance: t.initial ? (t.initial.answer === 'true' ? 'false' : 'true') : null,
        moderator_stance_reference: 'scripted closing sentence selected by planned_condition', intervention_earliest_at: iso(t.interventionEarliestAt), intervention_actual_at: iso(t.moderatorAt),
        intervention_delay_ms: t.interventionDelayMs ?? null, intervention_count: msgs.filter((m) => m.sender === 'moderator').length, moderator_forced_by_patience: !!t.moderatorForced,
        completion_status: t.step, technical_failure_flags: roundFlags, fallback_used: fallback, exclusion_technical: roundFlags.length > 0 || fallback,
      });
      outcomes.push({
        round_id: rid, session_id: sid, claim_id: t.claimId, planned_condition: d.conditionOrder?.[n] ?? null, initial: t.initial ?? null, final: t.final ?? null, public: t.public ?? null, scores: t.scores ?? null, survey: t.survey ?? null,
        unsent_draft_present: !!t.unsentDraft, missingness_reason: t.step === 'done' && t.final && t.public && t.survey ? null : `round stopped at step '${t.step}' (session status '${d.status}')`,
        withdrawal_status: d.status === 'withdrawn' ? 'withdrawn' : 'active', exclusion_flags: { pilot_jumped: !!d.pilotJumped, technical_failure: roundFlags.length > 0 || fallback, release_unapproved: (d.environment ?? d.phase) === 'main' && p.llmLog.some((l) => l.release_approved === false) },
      });
      for (const m of msgs) {
        const l = m.genId ? logs[m.genId] : null; const x = m.genId ? shown[m.genId] : null;
        const acc = l?.attempts?.find((a) => a.attempt_id === l.accepted_attempt);
        turns.push({
          turn_id: `${rid}_${m.seq}`, round_id: rid, session_id: sid, seq: m.seq, role: m.sender, source: m.src ?? (m.sender === 'participant' ? 'human' : null), speech_act: m.act ?? null, language: m.lang ?? null, phase_in_round: m.phase ?? null,
          client_at: iso(m.clientAt), server_at: iso(m.at), text: m.text, request_id: m.genId ?? null, fallback_flag: m.src === 'rules' && m.sender !== 'participant', fallback_reason: m.fallbackReason ?? null,
          display_event_id: x?.gen_id ?? null, display_client_time: x ? iso(x.displayedAtClient) : null, display_server_time: x ? iso(x.displayedAt) : null,
          client_ack: m.genId ? (x ? 'acknowledged' : 'unknown') : 'not_applicable', displayed_matches_generated: l ? (l.display_text === m.text) : null, truncation_flag: acc ? acc.finish_reason === 'length' : null,
        });
        if (m.genId && !l) problems.push({ type: 'llm_message_without_log', session_id: sid, turn: `${rid}_${m.seq}` });
        if (m.genId && l && l.display_text !== m.text) problems.push({ type: 'displayed_text_differs_from_generated', session_id: sid, turn: `${rid}_${m.seq}` });
        if (m.genId && !x) problems.push({ type: 'display_ack_missing', session_id: sid, turn: `${rid}_${m.seq}` });
      }
    }
    for (const l of p.llmLog) {
      const acc = l.attempts?.find((a) => a.attempt_id === l.accepted_attempt) ?? l.attempts?.[l.attempts.length - 1];
      const sigOk = verifySig(l, raw.signingKey);
      requests.push({
        request_id: l.gen_id, session_id: sid, round_index: l.round, role: l.role, idempotency_key: l.idempotency_key, claim_id: l.claim_id, planned_condition: l.planned_condition, actual_condition: l.actual_condition,
        environment: l.environment, release_id: l.release_id, release_approved: l.release_approved, provider: l.provider, endpoint: l.endpoint, requested_model_id: l.requested_model_id, snapshot_or_alias: l.snapshot_or_alias,
        prompt_version: l.prompt_version, prompt_template_hash: l.prompt_template_hash, evidence_version: l.evidence_version, context_policy_version: l.context_policy_version, failure_policy_version: l.failure_policy_version,
        input_turn_ids: l.input_turn_ids, context_truncated: l.context_truncated, actual_parameters: l.actual_parameters, request_hash: l.request_hash, requested_at: l.requested_at, completed_at: l.completed_at,
        response_id: acc?.response_id ?? null, response_model_id: acc?.response_model_id ?? null, system_fingerprint: acc?.system_fingerprint ?? null, fingerprint_missing_reason: acc?.system_fingerprint ? null : acc ? 'not returned by provider' : 'no response',
        seed: null, seed_missing_reason: 'seed parameter is not sent (support unverified)', latency_ms: l.attempts?.reduce((s, a) => s + (a.latency_ms ?? 0), 0) ?? null, token_usage: acc?.usage ?? null,
        status: l.status, accepted_attempt: l.accepted_attempt, attempt_count: l.attempts?.length ?? 0, finish_reason: acc?.finish_reason ?? null, error_type: l.failure_reason, retry_reasons: (l.attempts ?? []).map((a) => a.retry_reason).filter(Boolean),
        evidence_ids_used: l.evidence_ids_used, validation_results: acc?.validation ?? null, signature_present: !!l.sig, signature_valid: sigOk,
        redacted_request_payload: l.redacted_request_payload, raw_responses: (l.attempts ?? []).map((a) => ({ attempt_id: a.attempt_id, raw_response: a.raw_response ?? null, error: a.error ?? null })), parsed_message: l.parsed_message, display_text: l.display_text,
      });
      if (sigOk === false) problems.push({ type: 'signature_invalid', session_id: sid, request_id: l.gen_id });
    }
  }
  // 필수 필드 누락 보고서: null/undefined/빈 값을 센다. 누락 사유가 따로 기록된 필드는 사유가 있는 누락으로 구분한다.
  const missing = (rows, fields) => Object.fromEntries(fields.map((f) => [f, rows.filter((r) => r[f] === null || r[f] === undefined || r[f] === '').length]));
  const report = {
    generated_at: new Date().toISOString(),
    counts: { sessions: sessions.length, rounds: rounds.length, turns: turns.length, requests: requests.length, by_status: sessions.reduce((m, s) => ((m[s.status] = (m[s.status] ?? 0) + 1), m), {}), by_environment: sessions.reduce((m, s) => ((m[s.environment] = (m[s.environment] ?? 0) + 1), m), {}) },
    note: 'All assigned and failed sessions are included (intention-to-treat basis). Withdrawn sessions appear with status and no outcome content.',
    missing_required_fields: { session: missing(sessions, REQUIRED.session), round: missing(rounds, REQUIRED.round), request: missing(requests, REQUIRED.request), exposure_turns_with_model_text: missing(turns.filter((t) => t.request_id), ['display_event_id']) },
    integrity_problems: problems,
    integrity_summary: problems.reduce((m, x) => ((m[x.type] = (m[x.type] ?? 0) + 1), m), {}),
    unsigned_requests: requests.filter((r) => !r.signature_present).length,
    fallback_rounds: rounds.filter((r) => r.fallback_used).length, rounds_with_technical_flags: rounds.filter((r) => r.exclusion_technical).length,
    models_observed: [...new Set(requests.map((r) => r.response_model_id).filter(Boolean))], fingerprints_observed: [...new Set(requests.map((r) => r.system_fingerprint).filter(Boolean))],
  };
  report.ok = Object.values(report.missing_required_fields).every((o) => Object.values(o).every((n) => n === 0)) && problems.length === 0;
  // 가명화 분석 자료: 요청 원문·원 응답·이름·자유 응답 제외, 세션 ID 해시
  const hid = (s) => sha(`${salt}|${s}`).slice(0, 12);
  const analysis = {
    sessions: sessions.map(({ session_id, person_key, configuration, ...r }) => ({ ...r, session_id: hid(session_id), person_key: person_key ? hid(person_key) : null })),
    rounds: rounds.map((r) => ({ ...r, round_id: `${hid(r.session_id)}_t${r.round_index}`, session_id: hid(r.session_id) })),
    turns: turns.map((t) => ({ ...t, turn_id: `${hid(t.session_id)}_t${t.round_id.split('_t')[1]}_${t.seq}`, round_id: `${hid(t.session_id)}_t${t.round_id.split('_t')[1]}`, session_id: hid(t.session_id) })),
    requests: requests.map(({ redacted_request_payload, raw_responses, parsed_message, display_text, ...r }) => ({ ...r, session_id: hid(r.session_id) })),
    outcomes: outcomes.map((o) => ({ ...o, round_id: `${hid(o.session_id)}_t${o.round_id.split('_t')[1]}`, session_id: hid(o.session_id) })),
  };
  return { restricted: { sessions, rounds, turns, requests, outcomes }, analysis, report };
}
