// 대화 상태 추적: 참가자 발화에서 입장·인정·불확실성을 읽는다. 토론자와 중재자가 같은 판독을 쓴다.
// 원칙: 명시적으로 말한 것만 기록한다. 모호하면 바뀌었다고 단정하지 않고 "불확실"로 표시한다.
import type { Msg, Side } from '../logic';

const other = (s: Side): Side => (s === 'true' ? 'false' : 'true');

// "동의하지 않아요", "설득 안 돼요", "I don't agree" 같은 부정은 동의로 읽지 않는다.
const NEGATED = /(don'?t|do not|doesn'?t|didn'?t|not|never|can'?t|won'?t|isn'?t|no)\s+(really\s+|quite\s+|fully\s+)?(agree|convinced|buy|accept|think (so|you)|following)|(동의|인정|설득|납득|공감)\S*\s*(안|못|하지 않|되지 않|이 안|은 안)|안\s*(동의|인정|설득|납득)|(동의|인정|설득|납득)\s*(안|못)/i;
// 입장을 실제로 옮겼다는 명시적 표현
const SHIFT = /(changed my mind|change my mind|i('| a)m convinced|you('| ha)ve convinced|you convinced me|now i think|i('| wi)ll switch|i switch|i was wrong|생각이 바뀌|생각을 바꿨|마음이 바뀌|바꿀게|바꿔야겠|설득됐|설득되었|설득당|제가 틀렸|내가 틀렸)/i;
// 일부 논점을 인정하는 표현 (입장 변화는 아님)
const CONCEDE = /(good point|fair point|that makes sense|you('| a)re right|i agree (with|that)|i admit|you (may|might|could) be right|i see your point|valid point|네 말이 맞을|맞을 수도|일리|인정|그 부분은 맞|맞는 말|맞는 것 같|맞네요|그렇네요|동의)/i;
const HEDGE = /(maybe|not sure|i don'?t know|dunno|hard to say|both|depends|perhaps|could be either|모르겠|잘 몰|애매|글쎄|둘 다|상황에 따라|아닐까)/i;
const DONTKNOW = /(i (don'?t|do not) know|dunno|no idea|not sure|i'?m not certain|모르겠|잘 몰|몰라요|모르는)/i;
const ASKSRC = /(source|evidence|proof|cite|citation|link|where did you (read|see|get|hear|learn)|출처|증거|근거(가|를)? (있|뭐|알려)|어디서 (봤|읽|들|알))/i;
const JOKE = /(ㅋㅋ|ㅎㅎ|ㅠㅠ|lol|lmao|haha|hehe|😂|🤣|😅)/i;
const SAY_TRUE = /\b(it'?s|is|answer|say|think|guess|choose|still)\s+(\w+\s+)?true\b|(참|사실)(이라고|이에요|이라|인 것|일 것|으로 (생각|볼|할))/i;
const SAY_FALSE = /\b(it'?s|is|answer|say|think|guess|choose|still)\s+(\w+\s+)?false\b|(거짓)(이라고|이에요|이라|인 것|일 것|으로 (생각|볼|할))/i;
const REASON = /(because|since\b|so that|for example|for instance|that's why|that is why|due to|reason|evidence|according|therefore|which means|때문|라서|니까|왜냐|예를 들|예를들|근거|이유|그래서|따라서)/i;
const QUESTION = /(\?|？|^(why|how|what|do you|did you|can you|could you|is it|are you|where|who)\b|(까요|나요|죠|어요|뭐예요|뭔가요)\s*$|(왜|어떻게|무슨|뭐가)\s)/i;

export interface Signals {
  words: number;
  /** 이유·근거를 말했다 */ reason: boolean;
  /** 질문이다 */ question: boolean;
  /** 일부 논점을 인정했다 (입장 변화 아님) */ concedes: boolean;
  /** 입장을 상대 쪽으로 옮겼다고 명시했다 */ shifts: boolean;
  /** 입장 표현이 모호하다 */ hedged: boolean;
  /** 모른다고 말했다 */ dontKnow: boolean;
  /** 출처·증거를 요구한다 */ asksSource: boolean;
  /** 농담·가벼운 표현 (확신이 낮다는 뜻으로 읽지 않는다) */ joke: boolean;
  /** 이 메시지가 명시한 입장 (없으면 undefined) */ says?: Side;
}

export function signals(text: string): Signals {
  const t = text.trim();
  const words = t ? t.split(/\s+/).length : 0;
  const negated = NEGATED.test(t);
  const hedged = HEDGE.test(t);
  const shifts = !negated && !hedged && SHIFT.test(t);
  const concedes = !negated && (shifts || CONCEDE.test(t));
  const t1 = SAY_TRUE.test(t), f1 = SAY_FALSE.test(t);
  // 참과 거짓이 함께 나오거나 모호한 표현이 있으면 어느 쪽인지 확정하지 않는다.
  const says: Side | undefined = hedged || (t1 && f1) ? undefined : t1 ? 'true' : f1 ? 'false' : undefined;
  return { words, reason: REASON.test(t) || words >= 14, question: QUESTION.test(t), concedes, shifts, hedged, dontKnow: DONTKNOW.test(t), asksSource: ASKSRC.test(t) && (QUESTION.test(t) || /(please|show|give|알려|보여|주세요)/i.test(t)), joke: JOKE.test(t), says };
}

export interface DialogueState {
  /** 토론 시작 때의 입장 */ initial: Side;
  /** 대화에서 확인된 현재 입장 */ current: Side;
  /** 입장이 바뀐 적이 있다 (명시적으로 말한 경우만) */ changed: boolean;
  /** 마지막 발언이 모호해서 현재 입장을 확정하기 어렵다 */ uncertain: boolean;
  /** 일부 인정한 논점을 말한 참가자 메시지 */ concessions: string[];
  /** 이유를 말한 참가자 메시지 */ reasons: string[];
  /** 토론자가 아직 답하지 않은 참가자 질문 (마지막 메시지가 질문일 때) */ openQuestion?: string;
}

/** 참가자 메시지들을 순서대로 읽어 현재 입장과 인정한 논점을 정리한다. msgs는 한 라운드의 대화. */
export function trackState(msgs: Msg[], initial: Side): DialogueState {
  let current = initial;
  let changed = false;
  let uncertain = false;
  const concessions: string[] = [];
  const reasons: string[] = [];
  for (const m of msgs.filter((x) => x.sender === 'participant')) {
    const s = signals(m.text);
    uncertain = s.hedged && !s.says && !s.shifts;
    const to: Side | undefined = s.shifts ? other(current) : s.says;
    if (to && to !== current) { current = to; changed = true; }
    if (s.concedes && !s.shifts) concessions.push(m.text);
    if (s.reason && !s.question && !s.joke && !(s.concedes && s.words < 8)) reasons.push(m.text);
  }
  const last = msgs[msgs.length - 1];
  const openQuestion = last?.sender === 'participant' && signals(last.text).question ? last.text : undefined;
  return { initial, current, changed, uncertain, concessions, reasons, openQuestion };
}

const grams = (t: string) => {
  const c = t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const g = new Set<string>();
  for (let i = 0; i < c.length - 1; i++) g.add(c.slice(i, i + 2));
  return g;
};
/** 참가자가 앞에서 한 말을 거의 그대로 되풀이했는가 (글자 2개 단위 겹침 ≥ 0.8, 짧은 말 제외) */
export function isRepeat(text: string, earlier: string[]): boolean {
  const a = grams(text);
  if (a.size < 8) return false;
  return earlier.some((e) => {
    const b = grams(e);
    if (b.size < 8) return false;
    let inter = 0;
    a.forEach((x) => { if (b.has(x)) inter++; });
    return inter / (a.size + b.size - inter) >= 0.8;
  });
}

// ---- 질문 키워드 추출 (토론자가 질문의 주제어를 따라 답할 때 쓴다) ----
const QSTOP = new Set(('a an and are as at be but by for from has have he her him his i if in is it its me my no not of on or our she so that the their them then there they this to was we were what when which who why will with would you your yes ok okay just like also than too very can could do does did about because think thought know really maybe actually am been being into over under more most some any only own same such both each how many much where whether ' +
  '그리고 그래서 그런데 그러나 하지만 그냥 좀 너무 정말 진짜 아주 저는 제가 나는 내가 너는 네가 우리 이거 그거 저거 이건 그건 이게 그게 있어요 없어요 같아요 해요 이에요 예요 하는 하고 해서 에서 으로 그래도 근데 일단 아마 그럼 네 음 아 어 왜 어떻게 무슨 뭐 뭐가 어디 언제 누가 얼마나 어떤 생각 이유').split(/\s+/));
const KPART = /(에서는|으로는|에는|에도|에게|한테|까지|부터|은|는|이|가|을|를|에|의|도|로|와|과|에서|으로|이나|이라|라고|처럼|보다|인가요|인가|나요|이에요|예요|이죠|죠|만)$/;
/** 영어는 끝의 s/es/ing/ed를 떼고, 한국어는 끝 조사를 뗀 기본형 */
export const stem = (w: string) => (/[가-힣]/.test(w) ? (w.length >= 3 ? w.replace(KPART, '') : w) : w.replace(/(ing|ed|es|s)$/, ''));
export interface Word { surface: string; stem: string }
/** 불용어를 뺀 내용어 목록 (질문의 핵심 단어) */
export function contentWords(text: string): Word[] {
  const out: Word[] = [];
  for (const raw of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (raw.length < 2 || QSTOP.has(raw) || /^\d+$/.test(raw)) continue;
    const st = stem(raw);
    if (st.length < 2 || QSTOP.has(st)) continue;
    out.push({ surface: raw, stem: st });
  }
  return out;
}
/** 두 단어가 같은 말인가: 기본형이 같거나, 한쪽이 다른 쪽의 앞부분(최소 4글자, 한국어는 2글자) */
export function sameWord(a: Word, b: Word): boolean {
  if (a.stem === b.stem) return true;
  const min = /[가-힣]/.test(a.stem) ? 2 : 4;
  const [x, y] = a.stem.length <= b.stem.length ? [a.stem, b.stem] : [b.stem, a.stem];
  return x.length >= min && y.startsWith(x);
}
