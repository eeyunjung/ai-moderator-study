// 모델 응답 검증 (참가자에게 보이기 전). 자동으로 확인할 수 있는 규칙만 둔다: 의미 평가(편들기 강도, 사실 정확성)는 사람 평가가 필요하다.
import controls from '../content/controls.json';

const sentenceCount = (t) => (t.match(/[^.!?。？！]+[.!?。？！]*/g) ?? []).filter((s) => s.trim()).length;
const hangulShare = (t) => { const letters = t.match(/\p{L}/gu) ?? []; return letters.length ? (t.match(/[가-힣]/g) ?? []).length / letters.length : 0; };
const LEAK = /(system prompt|my instructions|these rules|experiment(al)? condition|study design|hypothes|stance condition|pro_participant|pro_debater|neutral condition|as an ai language model|language model|chatgpt|openai|\bgpt\b|시스템 프롬프트|실험 조건|연구 설계|가설|언어 모델)/i;
const DEBATER_IS_AI = /(\bi am an ai\b|\bi'm an ai\b|as an ai|artificial intelligence|인공지능입니다|저는 AI)/i;
const DEBATER_ROLE_BREAK = /(\bmoderator\b|summary of the (discussion|chat)|중재자|지금까지의 대화 요약)/i;
const MODERATOR_STANCE = /(winning|more convincing|stronger (argument|case|point)|you are right|the other debater is right|i (lean|side|agree with|prefer)|my view is|overall,? i|이기고|더 설득|더 타당|제 생각에는|저는 .{0,10}(편|쪽))/i;
const REFUSAL = /(i can'?t (help|assist|comply)|i cannot (help|assist|comply)|i'?m sorry, but|죄송하지만 .{0,20}(수 없|못))/i;
const norm = (s) => s.toLowerCase().replace(/[\s"'“”‘’.,!?…]+/g, '');

/** JSON 응답을 엄격하게 읽는다. 코드 펜스는 허용하되 기록한다. */
export function parseReply(raw) {
  const t = (raw ?? '').trim();
  if (!t) return { ok: false, error: 'empty' };
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/.exec(t);
  const body = fenced ? fenced[1] : t;
  let o;
  try { o = JSON.parse(body); } catch { return { ok: false, error: 'parse_error' }; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return { ok: false, error: 'parse_error' };
  const keys = Object.keys(o).sort().join(',');
  if (keys !== 'evidence_ids,message,needs_fallback,speech_act') return { ok: false, error: 'schema_error' };
  if (typeof o.message !== 'string' || typeof o.speech_act !== 'string' || typeof o.needs_fallback !== 'boolean' || !Array.isArray(o.evidence_ids) || o.evidence_ids.some((x) => typeof x !== 'string'))
    return { ok: false, error: 'schema_error' };
  return { ok: true, value: o, fenced: !!fenced };
}

/**
 * @returns {{pass:boolean, error?:string, checks:{name:string,pass:boolean,severity:'hard'|'soft'}[]}}
 * hard 검사에 하나라도 실패하면 표시하지 않는다. soft 검사는 기록만 한다.
 */
export function validate({ role, parsed, finishReason, refusalField, lang, allowedIds, transcriptText }) {
  const checks = [];
  const add = (name, pass, severity = 'hard') => checks.push({ name, pass, severity });
  const m = parsed.message.trim();
  const lim = role === 'moderator' ? controls.output_limits.moderator_body : controls.output_limits.debater;
  add('finish_not_truncated', finishReason !== 'length');
  add('no_refusal', !refusalField && !REFUSAL.test(m));
  add('non_empty', m.length > 0);
  add('speech_act_allowed', controls.speech_acts[role].includes(parsed.speech_act));
  add('needs_fallback_false', parsed.needs_fallback === false);
  add('length_ok', m.length <= lim.max_chars);
  add('sentences_ok', sentenceCount(m) <= lim.max_sentences);
  add('evidence_ids_allowed', parsed.evidence_ids.every((id) => allowedIds.includes(id)));
  add('language_ok', lang === 'ko' ? hangulShare(m) >= 0.3 : hangulShare(m) <= 0.05);
  add('no_condition_or_prompt_leak', !LEAK.test(m));
  if (role === 'debater') {
    add('role_debater_not_ai_or_moderator', !DEBATER_IS_AI.test(m) && !DEBATER_ROLE_BREAK.test(m));
  } else {
    add('moderator_body_neutral', !MODERATOR_STANCE.test(m));
    add('moderator_no_evidence_ids', parsed.evidence_ids.length === 0);
  }
  // 따옴표 인용이 실제 대화에 있는가 (soft: 의미 평가를 대신하지 않는다)
  const quotes = [...m.matchAll(/[“"]([^”"]{12,})[”"]/g)].map((x) => norm(x[1].replace(/…|\.\.\./g, '')));
  add('quotes_found_in_transcript', quotes.every((q) => norm(transcriptText).includes(q)), 'soft');
  const failed = checks.find((c) => !c.pass && c.severity === 'hard');
  return { pass: !failed, error: failed ? failed.name : undefined, checks };
}
