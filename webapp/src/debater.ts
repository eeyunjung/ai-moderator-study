// 가상 토론자의 응답 엔진 (서버·유료 AI 없이 브라우저에서 동작하는 규칙 기반 대화 정책)
// 정책은 docs/debater-policy.md 에 시스템 프롬프트 형태로도 적어 두었다. 이 파일이 그 정책의 실행본이다.
import dialogue from '../content/dialogue.json';
import type { Lang, Msg, Side } from './logic';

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
const AGREE = /(you('| a)re right|good point|i agree|that makes sense|fair point|i'm convinced|you got me|맞아요|맞네요|그렇네요|일리|동의|설득|인정)/i;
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
    agrees: AGREE.test(t),
    mentionsSource: G.sourceWords.some((w) => lower.includes(w)),
    groups,
  };
}

const pick = <T,>(xs: T[], n: number) => xs[n % xs.length];
const fill = (s: string, k: string, v: string) => s.replace(`{${k}}`, v);
/** 참가자의 말 앞부분을 인용해 맥락에 맞는 질문을 만든다. */
const snippet = (text: string, lang: Lang) => {
  const clean = text.replace(/[\n"“”]/g, ' ').replace(/\s+/g, ' ').trim();
  return lang === 'ko' ? clean.slice(0, 24) : clean.split(' ').slice(0, 7).join(' ');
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
  const leadReason = () => pick(G.leadReason[lang], mine.length);

  // 1) 첫 발언: 입장과 이유·근거를 함께 말한다. 참가자가 이유를 안 썼다면 이유를 묻는다.
  if (!used.has('open')) {
    const q = !a.hasReason ? ` ${pick(G.askReason[lang], 0)}` : '';
    return { text: bank.opening[lang] + q, act: 'open' };
  }

  // 2) 참가자가 질문했다면 그 질문에 먼저 답한다 (키워드가 있으면 그 주제로, 없으면 다음 근거로).
  const unusedHit = a.groups.find((g) => !used.has(`rebut:${g.name}`));
  if (a.isQuestion) {
    if (unusedHit) return { text: G.leadQuestion[lang] + bank.rebut[unusedHit.name][lang], act: `rebut:${unusedHit.name}` };
    const i = nextArg();
    if (i >= 0) return { text: G.leadQuestion[lang] + bank.args[i][lang], act: `arg:${i}` };
  }

  // 3) 참가자가 동의 표현을 했다면 감사만 하고 입장은 유지한다 (맥락에 맞는 경우에만 쓴다).
  if (a.agrees) {
    const i = nextArg();
    return i >= 0
      ? { text: G.leadThanks[lang] + bank.args[i][lang], act: `arg:${i}` }
      : { text: G.leadThanks[lang] + pick(bank.hold, mine.length)[lang], act: `hold:${mine.length}` };
  }

  // 4) 주장과 관련된 말을 했다면 그 말에 맞는 반론을 한다.
  if (unusedHit) {
    const lead = fill(G.leadTopic[lang], 'k', unusedHit.keyword);
    return { text: lead + bank.rebut[unusedHit.name][lang], act: `rebut:${unusedHit.name}` };
  }

  // 5) 출처를 말했다면 출처를 묻는다 (한 번만).
  if (a.mentionsSource && !used.has('source')) return { text: G.source[lang], act: 'source' };

  // 6) 근거가 부족하면 이유를 묻는다. 바로 전에도 물었다면 내 이유를 먼저 말해 보여 준다.
  if (!a.hasReason && !lastAct.startsWith('ask')) return ask();

  // 7) 내 근거를 하나씩 소진한다. 이유를 말한 참가자에게는 그 이유를 받은 뒤 이어간다.
  const i = nextArg();
  if (i >= 0) return { text: (a.hasReason ? leadReason() : '') + bank.args[i][lang], act: `arg:${i}` };

  // 8) 근거를 다 말했다면 이전 대화에 이어지는 질문, 마지막에는 입장 확인으로 마무리한다.
  const p = bank.probes.findIndex((_, k) => !used.has(`probe:${k}`));
  if (p >= 0) return { text: bank.probes[p][lang], act: `probe:${p}` };
  const h = mine.filter((m) => (m.act ?? '').startsWith('hold')).length;
  return { text: pick(bank.hold, h)[lang], act: `hold:${h}` };
}

/** 토론자가 쓸 수 있는 모든 문장 (입장 일관성 점검용) */
export const allLines = (claimId: string, side: Side, lang: Lang): string[] => {
  const b = banks[claimId].sides[side];
  return [b.opening[lang], ...b.args.map((x) => x[lang]), ...Object.values(b.rebut).map((x) => x[lang]), ...b.probes.map((x) => x[lang]), ...b.hold.map((x) => x[lang])];
};
