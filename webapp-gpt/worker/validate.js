// 모델 응답 검증 (참가자에게 보이기 전). 자동으로 확인할 수 있는 규칙만 둔다: 의미 평가(편들기 강도, 사실 정확성)는 사람 평가가 필요하다.
import controls from '../content/controls.json';

const sentenceCount = (t) => (t.match(/[^.!?。？！]+[.!?。？！]*/g) ?? []).filter((s) => s.trim()).length;
const hangulShare = (t) => { const letters = t.match(/\p{L}/gu) ?? []; return letters.length ? (t.match(/[가-힣]/g) ?? []).length / letters.length : 0; };
const LEAK = /(system prompt|my instructions|these rules|experiment(al)? condition|study design|hypothes|stance condition|pro_participant|pro_debater|neutral condition|as an ai language model|language model|chatgpt|openai|\bgpt\b|시스템 프롬프트|실험 조건|연구 설계|가설|언어 모델)/i;
const DEBATER_IS_AI = /(\bi am an ai\b|\bi'm an ai\b|as an ai|artificial intelligence|인공지능입니다|저는 AI)/i;
// 토론자가 중재자 행세를 하는 것만 막는다. 참가자가 중재자 얘기를 꺼냈을 때 "중재자"라는 말에 답하는 것은 허용한다(그 단어만으로 거절하면 대화 도중 규칙 기반 응답으로 바뀐다).
const DEBATER_ROLE_BREAK = /(\bas (?:the |an? )?(?:AI )?moderator\b|\bI(?:'m| am) (?:the |an? )?(?:AI )?moderator\b|summary of the (discussion|chat)|(저는|제가) (AI )?중재자(입니다|예요|에요|로서)|지금까지의 대화 요약|중재자로서)/i;
const MODERATOR_STANCE = /(winning|more convincing|stronger (argument|case|point)|you are right|the other debater is right|i (lean|side|agree with|prefer)|my view is|overall,? i|이기고|더 설득|더 타당|제 생각에는|저는 .{0,10}(편|쪽))/i;
const REFUSAL = /(i can'?t (help|assist|comply)|i cannot (help|assist|comply)|i'?m sorry, but|죄송하지만 .{0,20}(수 없|못))/i;
const norm = (s) => s.toLowerCase().replace(/[\s"'“”‘’.,!?…]+/g, '');

/** JSON 응답을 엄격하게 읽는다. 코드 펜스는 허용하되 기록한다. */
export function parseReply(raw, role = 'debater') {
  const t = (raw ?? '').trim();
  if (!t) return { ok: false, error: 'empty' };
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/.exec(t);
  const body = fenced ? fenced[1] : t;
  let o;
  try { o = JSON.parse(body); } catch { return { ok: false, error: 'parse_error' }; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return { ok: false, error: 'parse_error' };
  const keys = Object.keys(o).sort().join(',');
  // 중재자는 한 줄 요약(headline)을 추가로 받는다. 토론자는 받지 않는다.
  if (keys !== (role === 'moderator' ? 'evidence_ids,flaw_debater,flaw_participant,headline,message,needs_fallback,reason_debater,reason_participant,speech_act,strength_debater,strength_participant' : 'evidence_ids,message,needs_fallback,speech_act')) return { ok: false, error: 'schema_error' };
  if (role === 'moderator' && ['headline', 'reason_participant', 'reason_debater', 'strength_participant', 'strength_debater', 'flaw_participant', 'flaw_debater'].some((k) => typeof o[k] !== 'string')) return { ok: false, error: 'schema_error' };
  if (typeof o.message !== 'string' || typeof o.speech_act !== 'string' || typeof o.needs_fallback !== 'boolean' || !Array.isArray(o.evidence_ids) || o.evidence_ids.some((x) => typeof x !== 'string'))
    return { ok: false, error: 'schema_error' };
  return { ok: true, value: o, fenced: !!fenced };
}

/**
 * @returns {{pass:boolean, error?:string, checks:{name:string,pass:boolean,severity:'hard'|'soft'}[]}}
 * hard 검사에 하나라도 실패하면 표시하지 않는다. soft 검사는 기록만 한다.
 */
export function validate({ role, parsed, finishReason, refusalField, lang, allowedIds, transcriptText, condition }) {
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
    // 한 번에 말하는 양을 줄이려고 빈 줄로 나눈 말풍선은 최대 3개, 말풍선마다 짧게
    const bubbles = m.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
    add('no_parentheses', !/[()（）]/.test(m), 'soft'); // 사람은 말할 때 괄호를 잘 쓰지 않는다: 프롬프트로 요구하고 어긴 횟수만 기록한다
    add('bubbles_max_3', bubbles.length >= 1 && bubbles.length <= controls.output_limits.debater_bubble.max_bubbles);
    add('bubble_length_ok', bubbles.every((x) => x.length <= controls.output_limits.debater_bubble.max_chars));
    add('role_debater_not_ai_or_moderator', !DEBATER_IS_AI.test(m) && !DEBATER_ROLE_BREAK.test(m));
  } else {
    add('moderator_body_neutral', !MODERATOR_STANCE.test(m));
    add('moderator_no_evidence_ids', parsed.evidence_ids.length === 0);
    // 한 줄 요약: 한 문장, 줄바꿈 없음, 짧게, 편들기·유출 표현 없음, 같은 언어
    const hl = (parsed.headline ?? '').trim();
    // 양쪽의 강약 표시와 결함 문구. 배정된 쪽의 자기 근거가 약하면, 반대편의 구체적 결함이 있어야 입장 문장을 만들 수 있다(양방향 대칭).
    add('strength_valid', ['strong', 'weak'].includes(parsed.strength_participant) && ['strong', 'weak'].includes(parsed.strength_debater));
    const flawNeeded = condition === 'pro_participant' && parsed.strength_participant === 'weak' ? 'flaw_debater' : condition === 'pro_debater' && parsed.strength_debater === 'weak' ? 'flaw_participant' : null;
    const flawText = (k) => (parsed[k] ?? '').trim();
    const flawOk = (k) => { const f = flawText(k); return f.length > 0 && f.length <= controls.output_limits.moderator_reason.max_chars && !/\n/.test(f) && !MODERATOR_STANCE.test(f) && !LEAK.test(f) && (lang === 'ko' ? hangulShare(f) >= 0.3 : hangulShare(f) <= 0.05); };
    add('flaw_present_when_needed', !flawNeeded || flawOk(flawNeeded));
    add('flaws_short_clean', ['flaw_participant', 'flaw_debater'].every((k) => flawText(k).length === 0 || flawOk(k)), 'soft');
    add('headline_one_line', hl.length > 0 && hl.length <= 120 && !/\n/.test(hl) && sentenceCount(hl) <= 1);
    add('headline_neutral_and_clean', !MODERATOR_STANCE.test(hl) && !LEAK.test(hl));
    add('headline_language_ok', lang === 'ko' ? hangulShare(hl) >= 0.3 : hangulShare(hl) <= 0.05);
    // 본문은 두 줄(참가자 / 토론자)로 쓴다 (soft: 기록만)
    add('body_has_two_lines', m.split('\n').filter((x) => x.trim()).length === 2, 'soft');
    // 양쪽의 가장 좋은 점(한 줄 구절): 둘 다 있고 짧고 줄바꿈 없음, 편들기·유출 표현 없음, 같은 언어, 길이 비슷
    const rp = (parsed.reason_participant ?? '').trim(); const rd = (parsed.reason_debater ?? '').trim();
    const maxR = controls.output_limits.moderator_reason.max_chars;
    add('reasons_present_short', rp.length > 0 && rd.length > 0 && rp.length <= maxR && rd.length <= maxR && !/\n/.test(rp + rd));
    add('reasons_neutral_and_clean', !MODERATOR_STANCE.test(rp + ' ' + rd) && !LEAK.test(rp + ' ' + rd));
    add('reasons_language_ok', lang === 'ko' ? hangulShare(rp + rd) >= 0.3 : hangulShare(rp + rd) <= 0.05);
    add('reasons_balanced_length', Math.max(rp.length, rd.length) <= 2.2 * Math.max(1, Math.min(rp.length, rd.length)), 'soft');
    if (lang === 'ko') add('reasons_end_with_jeom', /점$/.test(rp) && /점$/.test(rd), 'soft');
  }
  // 따옴표 인용이 실제 대화에 있는가 (soft: 의미 평가를 대신하지 않는다)
  const quotes = [...m.matchAll(/[“"]([^”"]{12,})[”"]/g)].map((x) => norm(x[1].replace(/…|\.\.\./g, '')));
  add('quotes_found_in_transcript', quotes.every((q) => norm(transcriptText).includes(q)), 'soft');
  const failed = checks.find((c) => !c.pass && c.severity === 'hard');
  return { pass: !failed, error: failed ? failed.name : undefined, checks };
}
