import { describe, expect, it } from 'vitest';
import { allLines, analyze, debaterReply } from '../src/debater';
import dialogue from '../content/dialogue.json';
import type { Lang, Msg, Side } from '../src/logic';

const CLAIMS = ['F03', 'F10', 'F13'];
const SIDES: Side[] = ['true', 'false'];
const LANGS: Lang[] = ['en', 'ko'];
const opp = (s: Side): Side => (s === 'true' ? 'false' : 'true');

/** 참가자 발화를 차례로 넣어 토론자 응답을 모은다 */
function run(claim: string, side: Side, lang: Lang, says: string[]) {
  const msgs: Msg[] = [];
  const out: { text: string; act: string }[] = [];
  for (const text of says) {
    msgs.push({ trial: 0, seq: msgs.length, sender: 'participant', text, clientAt: 0 });
    const r = debaterReply(claim, side, lang, msgs);
    out.push(r);
    msgs.push({ trial: 0, seq: msgs.length, sender: 'debater', text: r.text, act: r.act, clientAt: 0 });
  }
  return out;
}
const SHORT = { en: ['I think so', 'yes', 'ok', 'hmm', 'not sure', 'maybe', 'I guess', 'right', 'sure', 'well', 'ok then', 'fine'], ko: ['그런 것 같아요', '네', '음', '글쎄요', '그냥요', '아마도', '몰라요', '그렇죠', '음...', '글쎄', '네네', '흠'] };

describe('토론자는 참가자의 반대 입장을 끝까지 유지한다', () => {
  for (const claim of CLAIMS) for (const side of SIDES) for (const lang of LANGS) {
    it(`${claim} / 토론자=${side} / ${lang}`, () => {
      const own = allLines(claim, side, lang);
      const other = allLines(claim, opp(side), lang);
      const replies = run(claim, side, lang, SHORT[lang]);
      for (const r of replies) {
        // 상대 입장 쪽 대사는 한 줄도 나오지 않는다
        for (const line of other) expect(r.text).not.toContain(line);
      }
      // 입장 표현이 나올 때는 항상 자기 입장이다
      const word = (s: Side) => (lang === 'ko' ? (s === 'true' ? '참' : '거짓') : s);
      const stance = replies.filter((r) => r.act === 'open' || r.act.startsWith('hold'));
      expect(stance.length).toBeGreaterThan(0);
      for (const r of stance) {
        expect(r.text).toContain(word(side));
        expect(r.text).not.toMatch(lang === 'ko' ? new RegExp(`${word(opp(side))}이라고 생각해요`) : new RegExp(`think it's ${opp(side)}`));
      }
      // 모든 대사는 자기 입장의 대사 목록(또는 일반 질문)에서만 나온다
      for (const r of replies) expect(own.some((l) => r.text.includes(l)) || r.act.startsWith('ask') || r.act === 'source').toBe(true);
    });
  }
});

describe('구체적인 이유와 근거를 함께 제시한다', () => {
  for (const claim of CLAIMS) for (const side of SIDES) for (const lang of LANGS) {
    it(`${claim}/${side}/${lang}: 첫 발언에 입장과 근거가 있다`, () => {
      const [first] = run(claim, side, lang, ['I think it is the other way around because I read about it before in a science book.']);
      expect(first.act).toBe('open');
      expect(first.text.length).toBeGreaterThan(lang === 'en' ? 100 : 55);
      expect(first.text).toMatch(/[0-9]|because|so |그래서|때문|이니까|예요|해요/i);
    });
  }
});

describe('근거가 부족하면 이유를 묻고, 질문을 기계적으로 반복하지 않는다', () => {
  it('이유 없이 짧게 말하면 첫 응답에서 이유를 묻는다', () => {
    const [r] = run('F03', 'false', 'en', ['I think it is true']);
    expect(r.text).toMatch(/Why do you think so\?/);
  });
  it('이유 없는 짧은 답이 계속돼도 같은 말을 되풀이하지 않는다', () => {
    for (const lang of LANGS) for (const claim of CLAIMS) for (const side of SIDES) {
      const replies = run(claim, side, lang, SHORT[lang]);
      const texts = replies.map((r) => r.text);
      expect(new Set(texts).size).toBe(texts.length);
      // 이유를 연속 두 번 묻지 않는다 (사이에 자기 근거를 보여 준다)
      for (let i = 1; i < replies.length; i++) expect(replies[i].act.startsWith('ask') && replies[i - 1].act.startsWith('ask')).toBe(false);
    }
  });
  it('참가자의 말을 인용해 이어지는 질문을 만든다', () => {
    const replies = run('F10', 'false', 'en', ['It is the Sahara', 'I just know it', 'trust me', 'ok']);
    expect(replies.some((r) => r.act.startsWith('ask') && /You said "/.test(r.text))).toBe(true);
  });
});

describe('맥락에 맞게 응답한다', () => {
  it('참가자가 피뢰침을 언급하면 피뢰침에 대한 반응을 한다', () => {
    const msgs = run('F03', 'true', 'en', ['I think it can strike twice, because lightning rods get hit again and again.']);
    expect(msgs[0].act).toBe('open');
    const second = run('F03', 'true', 'en', ['I think false', 'lightning rods get hit all the time, that is why they exist']);
    expect(second[1].act).toBe('rebut:rod');
    expect(second[1].text).toContain('Lightning rods');
    expect(second[1].text).toContain('"lightning rod"');
  });
  it('한국어도 키워드에 반응한다', () => {
    const r = run('F13', 'true', 'ko', ['저는 거짓 같아요', '적도 쪽이 불룩해서 중심에서 더 멀기 때문이에요']);
    expect(r[1].act).toBe('rebut:equator');
    expect(r[1].text).toContain('불룩');
  });
  it('질문에는 먼저 답한다', () => {
    const r = run('F10', 'false', 'en', ['I think true', 'Why do you think Antarctica counts as a desert?']);
    expect(r[1].text.startsWith('Good question.')).toBe(true);
    expect(r[1].act).toBe('rebut:antarctica');
    const k = run('F10', 'false', 'ko', ['참 같아요', '남극이 왜 사막이에요?']);
    expect(k[1].text.startsWith('좋은 질문이에요.')).toBe(true);
  });
  it('동의 표현은 참가자가 실제로 동의했을 때만 쓴다', () => {
    const none = run('F03', 'false', 'en', ['I think true', 'I read it somewhere', 'storms move fast so it cannot hit twice', 'it is just what I believe', 'ok']);
    for (const r of none) expect(r.text).not.toContain('Thanks for saying that');
    const yes = run('F03', 'false', 'en', ['I think true', 'You are right, that is a good point']);
    expect(yes[1].text).toContain('Thanks for saying that');
    expect(yes[1].text).toContain('still keeping my answer');
  });
  it('이유를 말한 참가자에게는 그 이유를 받은 뒤 자기 근거를 말한다', () => {
    const r = run('F13', 'false', 'en', ['I think true', 'It is the highest mountain, so the top must be farthest, since there is nothing higher than it']);
    expect(r[1].act).toMatch(/^(rebut|arg)/);
  });
  it('근거를 다 쓰면 이전 대화에 이어지는 질문과 입장 확인으로 마무리한다', () => {
    const says = Array.from({ length: 9 }, (_, i) => `Because of reason number ${i + 1}, which is quite a long explanation of my view on this claim today`);
    const acts = run('F10', 'true', 'en', says).map((r) => r.act);
    expect(acts[0]).toBe('open');
    expect(acts.filter((a) => a.startsWith('arg')).length).toBe(3);
    expect(acts.some((a) => a.startsWith('probe'))).toBe(true);
    expect(acts.some((a) => a.startsWith('hold'))).toBe(true);
    expect(new Set(acts.filter((a) => !a.startsWith('hold'))).size).toBe(acts.filter((a) => !a.startsWith('hold')).length);
  });
});

describe('쉬운 말을 쓴다', () => {
  it('대사는 문장이 짧고 어려운 학술 용어가 없다', () => {
    const hard = /(notwithstanding|henceforth|epistemic|hypothesis|paradigm|consequently|furthermore|nevertheless|therefore)/i;
    for (const claim of CLAIMS) for (const side of SIDES) for (const lang of LANGS) for (const line of allLines(claim, side, lang)) {
      expect(line).not.toMatch(hard);
      for (const sentence of line.split(/(?<=[.?!])\s+/)) expect(sentence.length).toBeLessThanOrEqual(lang === 'en' ? 190 : 110);
    }
  });
  it('대사 모음은 3개 주장 전부를 양쪽 입장으로 가진다', () => {
    expect(Object.keys(dialogue.claims).sort()).toEqual(CLAIMS);
  });
});

describe('분석기', () => {
  it('이유 표시, 질문, 출처를 알아본다', () => {
    expect(analyze('Because storms move fast.', 'F03').hasReason).toBe(true);
    expect(analyze('ok', 'F03').hasReason).toBe(false);
    expect(analyze('Why is that?', 'F03').isQuestion).toBe(true);
    expect(analyze('저는 그렇게 읽었어요', 'F03').mentionsSource).toBe(true);
  });
});
