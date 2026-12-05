// 가상 토론자의 응답 엔진 (서버·유료 AI 없이 브라우저에서 동작하는 규칙 기반 대화 정책)
// 정책은 docs/debater-policy.md 에 시스템 프롬프트 형태로도 적어 두었다. 이 파일이 그 정책의 실행본이다.
import dialogue from '../../content/dialogue.json';
import type { Lang, Msg, Side } from '../logic';
import { contentWords, isRepeat, sameWord, signals, trackState, type Word } from './dialogueState';
const opposite = (x: Side): Side => (x === 'true' ? 'false' : 'true');

type Text = { en: string; ko: string };
interface SideBank { opening: Text; args: Text[]; rebut: Record<string, Text>; probes: Text[]; hold: Text[] }
interface ClaimBank { groups: Record<string, string[]>; sides: Record<Side, SideBank> }
const banks = dialogue.claims as unknown as Record<string, ClaimBank>;
const G = dialogue.generic;

export interface Analysis {
  words: number;
  hasReason: boolean;
  isQuestion: boolean;
  agrees: boolean;
  mentionsSource: boolean;
  groups: { name: string; keyword: string }[];
}

const REASON = /(because|since\b|so that|for example|for instance|that's why|that is why|due to|reason|evidence|according|therefore|which means|때문|라서|니까|왜냐|예를 들|예를들|근거|이유|그래서|따라서)/i;
const QUESTION = /(\?|？|^(why|how|what|do you|did you|can you|could you|is it|are you|where|who)\b|(까요|나요|죠|어요|뭐예요|뭔가요)\s*$|(왜|어떻게|무슨|뭐가)\s)/i;

/** 참가자의 한 메시지를 읽는다. 키워드는 주장마다 정해 둔 말이다. */
export function analyze(text: string, claimId: string): Analysis {
  const t = text.trim();
  const lower = t.toLowerCase();
  const words = t ? t.split(/\s+/).length : 0;
  const groups = Object.entries(banks[claimId]?.groups ?? {}).flatMap(([name, kws]) => {
    const hit = kws.find((k) => lower.includes(k.toLowerCase()));
    return hit ? [{ name, keyword: hit }] : [];
  });
  return {
    words,
    hasReason: REASON.test(t) || words >= 14,
    isQuestion: QUESTION.test(t),
    agrees: signals(t).concedes,
    mentionsSource: G.sourceWords.some((w) => lower.includes(w)),
    groups,
  };
}

const pick = <T,>(xs: T[], n: number) => xs[n % xs.length];
const fill = (s: string, k: string, v: string) => s.replace(`{${k}}`, v);
/** 참가자의 말 앞부분을 인용해 맥락에 맞는 질문을 만든다. */
const snippet = (text: string, lang: Lang) => {
  const clean = text.replace(/[\n"“”]/g, ' ').replace(/\s+/g, ' ').trim();
  if (lang === 'ko') return clean.length > 24 ? clean.slice(0, 24) + '…' : clean;
  const w = clean.split(' ');
  return w.length > 7 ? w.slice(0, 7).join(' ') + '…' : clean;
};

export interface Reply { text: string; act: string }

/**
 * 다음 토론자 발화. side는 토론자의 입장(참가자의 처음 판단과 반대)이다.
 * msgs는 지금까지의 대화이고 마지막이 참가자의 메시지여야 한다.
 */
export function debaterReply(claimId: string, side: Side, lang: Lang, msgs: Msg[]): Reply {
  const bank = banks[claimId].sides[side];
  const mine = msgs.filter((m) => m.sender === 'debater');
  const used = new Set(mine.map((m) => m.act ?? ''));
  const last = [...msgs].reverse().find((m) => m.sender === 'participant');
  const a = analyze(last?.text ?? '', claimId);
  const lastAct = mine[mine.length - 1]?.act ?? '';
  const asked = mine.filter((m) => (m.act ?? '').startsWith('ask')).length;

  const ask = (): Reply => {
    const echo = a.words >= 3 && asked % 2 === 0;
    const text = echo ? fill(G.askEcho[lang], 'q', snippet(last?.text ?? '', lang)) : pick(G.askReason[lang], asked);
    return { text, act: `ask:${asked}` };
  };
  const nextArg = () => bank.args.findIndex((_, i) => !used.has(`arg:${i}`));

  const sig = signals(last?.text ?? '');
  const st = trackState(msgs, opposite(side));
  const sw = (x: Side) => (lang === 'ko' ? (x === 'true' ? '참' : '거짓') : x);
  const hasHit = !!a.groups.find((g) => !used.has(`rebut:${g.name}`));

  // 1) 첫 발언: 입장과 이유·근거를 함께 말한다. 참가자가 이유를 안 썼다면 이유를 묻는다.
  if (!used.has('open')) {
    const q = !a.hasReason ? ` ${pick(G.askReason[lang], 0)}` : '';
    return { text: bank.opening[lang] + q, act: 'open' };
  }

  // 2) 참가자가 내 쪽으로 입장을 옮겼다고 명시했다: 그 변화를 인정하고, 이후에는 밀어붙이지 않는다.
  if (st.current === side) {
    const n = mine.filter((m) => (m.act ?? '').startsWith('shift') || (m.act ?? '').startsWith('after')).length;
    if (!lastAct.startsWith('shift') && !lastAct.startsWith('after') && n === 0)
      return { text: fill(pick(G.shiftAck[lang], mine.length), 's', sw(side)), act: 'shift:0' };
    return { text: fill(pick(G.afterShift[lang], n), 's', sw(side)), act: `after:${n}` };
  }

  // 3) 입장이 모호하면 추측하지 않고 확인한다 (연속으로는 묻지 않는다).
  if (st.uncertain && !sig.reason && !used.has('clarify'))
    return { text: fill(G.clarify[lang], 's', sw(opposite(side))), act: 'clarify' };

  const nextProbe = () => bank.probes.findIndex((_, k) => !used.has(`probe:${k}`));
  const q = snippet(last?.text ?? '', lang);
  // 출처·증거를 요구하면: 이 대화에 승인된 출처가 없으므로 없다고 말하고 지어내지 않는다 (한 번만).
  if (sig.asksSource && !used.has('nosource')) return { text: G.noSource[lang], act: 'nosource' };

  // 4) 참가자가 질문했다면: 준비된 내용에 그 주제(키워드)에 대한 답이 있을 때만 답한다. 없으면 모른다고 하고 되묻는다.
  const unusedHit = a.groups.find((g) => !used.has(`rebut:${g.name}`));
  if (a.isQuestion) {
    if (unusedHit) return { text: fill(G.leadAsk[lang], 'k', unusedHit.keyword) + bank.rebut[unusedHit.name][lang], act: `rebut:${unusedHit.name}` };
    // 질문의 핵심 단어를 준비된 내용(근거·반론)과 맞춰 보고, 가장 많이 겹치는 문장으로 답한다.
    const qw = contentWords(last?.text ?? '');
    const hit = bestAnswer(bank, qw, lang);
    if (hit) {
      const again = used.has(hit.act);
      if (!again || hit.score >= 2) {
        const lead = fill(again ? G.leadAskAgain[lang] : G.leadAsk[lang], 'k', hit.word);
        return { text: lead + hit.text, act: again ? `again:${hit.act}` : hit.act };
      }
    }
    const n = mine.filter((m) => (m.act ?? '').startsWith('noanswer')).length;
    if (n < G.noAnswer[lang].length) {
      const k = topic(qw, lang);
      return { text: k ? fill(G.noAnswerKw[lang][n], 'k', k) : G.noAnswer[lang][n], act: `noanswer:${n}` };
    }
  }

  // 5) 일부 논점을 인정했다면 그 변화를 인정하고, 남은 쟁점에만 답한다. 내 입장은 유지한다.
  if (sig.concedes && !sig.shifts) {
    const lead = pick(G.leadConcede[lang], mine.length);
    const i = nextArg();
    if (i >= 0) return { text: lead + bank.args[i][lang], act: `arg:${i}` };
    const p = nextProbe();
    if (p >= 0) return { text: lead + bank.probes[p][lang], act: `probe:${p}` };
    return { text: G.leadThanks[lang] + pick(bank.hold, mine.length)[lang], act: `hold:${mine.length}` };
  }

  // 5-1) 같은 말을 되풀이하면 반복하지 않고, 아직 안 쓴 다른 근거나 쟁점을 좁히는 질문으로 답한다.
  const earlier = msgs.filter((m) => m.sender === 'participant' && m !== last).map((m) => m.text);
  if (last && isRepeat(last.text, earlier)) {
    const i = nextArg();
    if (i >= 0) return { text: fill(pick(G.repeatAck[lang], mine.length), 'q', q) + bank.args[i][lang], act: `arg:${i}` };
    if (!used.has('narrow')) return { text: G.repeatNarrow[lang], act: 'narrow' };
  }

  // 5-2) 모른다고 하면 압박하지 않고 생각해 볼 점을 하나 준다.
  if (sig.dontKnow && !sig.reason && !hasHit) {
    const i = nextArg();
    if (i >= 0) return { text: pick(G.dontKnow[lang], mine.length) + bank.args[i][lang], act: `arg:${i}` };
  }

  // 6) 농담이나 가벼운 말은 확신이 낮다는 뜻으로 읽지 않고, 가볍게 받은 뒤 주장으로 돌아간다.
  if (sig.joke && !a.hasReason && !hasHit && !lastAct.startsWith('joke')) {
    const i = nextArg();
    const tail = i >= 0 ? bank.args[i][lang] : pick(G.askReason[lang], asked);
    return { text: pick(G.joke[lang], mine.length) + tail, act: i >= 0 ? `arg:${i}` : `ask:${asked}` };
  }

  // 7) 주장과 관련된 말을 했다면 그 말에 맞는 반론을 한다.
  if (unusedHit) {
    const lead = fill(G.leadTopic[lang], 'k', unusedHit.keyword);
    return { text: lead + bank.rebut[unusedHit.name][lang], act: `rebut:${unusedHit.name}` };
  }

  // 8) 출처를 말했다면 출처를 묻는다 (한 번만). 출처를 지어내지 않는다.
  if (a.mentionsSource && !used.has('source')) return { text: G.source[lang], act: 'source' };

  // 8-1) 너무 짧거나 무슨 말인지 알 수 없으면 짧게 되묻는다 (주제로 억지로 끌어오지 않는다).
  if (a.words <= 2 && !sig.says && !sig.joke) {
    const n = mine.filter((m) => (m.act ?? '').startsWith('unclear')).length;
    if (n < G.unclear[lang].length) return { text: G.unclear[lang][n], act: `unclear:${n}` };
  }

  // 9) 근거가 부족하면 이유를 묻는다. 바로 전에도 물었다면 내 이유를 먼저 말해 보여 준다.
  if (!a.hasReason && !lastAct.startsWith('ask')) return ask();

  // 10) 내 근거를 하나씩 소진한다. 같은 말을 되풀이하지 않는다.
  const i = nextArg();
  if (i >= 0) return { text: (a.hasReason && a.words >= 4 ? fill(G.leadQuote[lang], 'q', q) : '') + bank.args[i][lang], act: `arg:${i}` };

  // 11) 근거를 다 말했다면 질문으로 쟁점을 좁히고, 새 근거가 없음을 한 번 밝힌 뒤 입장 확인으로 마무리한다.
  const p = nextProbe();
  if (p >= 0) return { text: bank.probes[p][lang], act: `probe:${p}` };
  if (!used.has('nomore')) return { text: G.noMore[lang], act: 'nomore' };
  const h = mine.filter((m) => (m.act ?? '').startsWith('hold')).length;
  return { text: pick(bank.hold, h)[lang], act: `hold:${h}` };
}

/** 답에서 되짚을 질문의 주제어: 동사형(…요)을 빼고 가장 긴 말. 한국어는 조사를 뗀 형태로 보여 준다. */
const topic = (ws: Word[], lang: Lang): string | undefined => {
  const nouns = ws.filter((w) => !/요$/.test(w.surface));
  const best = [...(nouns.length ? nouns : ws)].sort((x, y) => y.stem.length - x.stem.length)[0];
  return best ? (lang === 'ko' ? best.stem : best.surface) : undefined;
};

/** 질문의 내용어와 가장 많이 겹치는 근거·반론 문장을 찾는다. 겹치는 단어가 없으면 undefined. */
function bestAnswer(bank: SideBank, qw: Word[], lang: Lang): { act: string; text: string; score: number; word: string } | undefined {
  if (!qw.length) return undefined;
  const cands = [
    ...bank.args.map((t, i) => ({ act: `arg:${i}`, text: t[lang] })),
    ...Object.entries(bank.rebut).map(([k, t]) => ({ act: `rebut:${k}`, text: t[lang] })),
  ];
  let best: { act: string; text: string; score: number; word: string } | undefined;
  for (const c of cands) {
    const cw = contentWords(c.text);
    const matched = qw.filter((q) => cw.some((w) => sameWord(q, w)));
    if (!matched.length) continue;
    if (!best || matched.length > best.score) best = { ...c, score: matched.length, word: topic(matched, lang)! };
  }
  return best;
}

/** 토론자가 쓸 수 있는 모든 문장 (입장 일관성 점검용) */
export const allLines = (claimId: string, side: Side, lang: Lang): string[] => {
  const b = banks[claimId].sides[side];
  return [b.opening[lang], ...b.args.map((x) => x[lang]), ...Object.values(b.rebut).map((x) => x[lang]), ...b.probes.map((x) => x[lang]), ...b.hold.map((x) => x[lang])];
};

/** 토론자가 실제로 말한 입장·근거 문장 (중재자 요약용). 말하지 않은 문장은 포함하지 않는다. */
export function debaterPoints(claimId: string, side: Side, lang: Lang, msgs: Msg[]): string[] {
  const b = banks[claimId].sides[side];
  const out: string[] = [];
  for (const m of msgs) {
    if (m.sender !== 'debater' || !m.act) continue;
    const [kind, key] = m.act.split(':');
    const t = kind === 'open' ? b.opening : kind === 'arg' ? b.args[Number(key)] : kind === 'rebut' ? b.rebut[key] : undefined;
    if (t && !out.includes(t[lang])) out.push(t[lang]);
  }
  return out;
}
