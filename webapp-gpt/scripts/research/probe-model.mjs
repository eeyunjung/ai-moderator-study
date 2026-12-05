// 실제 API가 모델 ID와 각 파라미터를 지원하는지 확인한다 (유료 호출 약 10회, 매우 작음).
//   OPENAI_API_KEY=... node scripts/research/probe-model.mjs --yes [--model gpt-6.2-sol]
// 결과는 docs/model-capabilities.json 에 저장된다. 키는 파일에 쓰지 않는다. 이 결과를 검토한 뒤에만 content/controls.json의
// not_sent 항목을 바꾸고(릴리스가 바뀐다), 어드민 readiness의 "모델 확인" 항목을 표시한다.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const key = process.env.OPENAI_API_KEY;
const model = process.argv.includes('--model') ? process.argv[process.argv.indexOf('--model') + 1] : 'gpt-6.2-sol';
if (!key || !process.argv.includes('--yes')) { console.error('OPENAI_API_KEY 환경변수와 --yes가 필요합니다 (소액 유료 호출).'); process.exit(2); }
const base = 'https://api.openai.com/v1';
const H = { authorization: `Bearer ${key}`, 'content-type': 'application/json' };
const body = (extra = {}) => ({ model, max_completion_tokens: 300, messages: [{ role: 'user', content: 'Reply with the single word: ok' }], ...extra });
async function post(extra) {
  const t0 = Date.now();
  const r = await fetch(`${base}/chat/completions`, { method: 'POST', headers: H, body: JSON.stringify(body(extra)) });
  const j = await r.json().catch(() => ({}));
  return { http: r.status, ms: Date.now() - t0, error: j.error ? `${j.error.type ?? ''}: ${String(j.error.message ?? '').slice(0, 200)}` : null, response_model_id: j.model ?? null, system_fingerprint: j.system_fingerprint ?? null, usage: j.usage ?? null, finish_reason: j.choices?.[0]?.finish_reason ?? null };
}
const out = { probed_at: new Date().toISOString(), requested_model_id: model, endpoint: `${base}/chat/completions`, params: {} };
const m = await fetch(`${base}/models/${encodeURIComponent(model)}`, { headers: H });
const mj = await m.json().catch(() => ({}));
out.models_endpoint = { http: m.status, id: mj.id ?? null, owned_by: mj.owned_by ?? null, error: mj.error ? String(mj.error.message).slice(0, 200) : null };
out.base_call = await post({});
const tests = { temperature: { temperature: 0 }, top_p: { top_p: 1 }, seed: { seed: 1 }, reasoning_effort_low: { reasoning_effort: 'low' }, response_format_json_object: { response_format: { type: 'json_object' } },
  response_format_json_schema: { response_format: { type: 'json_schema', json_schema: { name: 'x', strict: true, schema: { type: 'object', properties: { a: { type: 'string' } }, required: ['a'], additionalProperties: false } } } }, stream: null };
for (const [k, extra] of Object.entries(tests)) { if (!extra) continue; const r = await post(extra); out.params[k] = { accepted: r.http === 200, http: r.http, error: r.error, system_fingerprint: r.system_fingerprint }; }
out.snapshot_note = out.base_call.response_model_id && out.base_call.response_model_id !== model
  ? `The API answered with '${out.base_call.response_model_id}', so '${model}' is an alias that resolves to that snapshot at call time.` : out.base_call.response_model_id ? 'Response model id equals the requested id (no separate snapshot id observed).' : 'No response model id was observed.';
out.fingerprint_note = out.base_call.system_fingerprint ? 'system_fingerprint is returned: changes can be detected.' : 'system_fingerprint is NOT returned: silent model updates cannot be detected by fingerprint.';
out.note = 'accepted=true means the API did not reject the parameter. It does not prove the parameter makes output deterministic. The study does NOT send any of them unless controls.json is changed.';
writeFileSync(fileURLToPath(new URL('../../docs/model-capabilities.json', import.meta.url)), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 1));
