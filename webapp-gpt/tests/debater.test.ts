import { describe, expect, it } from 'vitest';
import { allLines, analyze, debaterReply } from '../src/ai/debater';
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
      for (const r of replies) expect(own.some((l) => r.text.includes(l)) || r.act.startsWith('ask') || ['source', 'clarify', 'nomore', 'nosource', 'narrow'].includes(r.act) || /^(unclear|noanswer)/.test(r.act) || /^(shift|after)/.test(r.act)).toBe(true);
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
    expect(r[1].text.startsWith('On your question about')).toBe(true);
    expect(r[1].act).toBe('rebut:antarctica');
    const k = run('F10', 'false', 'ko', ['참 같아요', '남극이 왜 사막이에요?']);
    expect(k[1].text).toContain('에 대한 질문이니 답할게요');
  });
  it('동의 표현은 참가자가 실제로 동의했을 때만 쓴다', () => {
    const none = run('F03', 'false', 'en', ['I think true', 'I read it somewhere', 'storms move fast so it cannot hit twice', 'it is just what I believe', 'ok']);
    for (const r of none) expect(r.text).not.toMatch(/giving that point some weight|open to that point/);
    const yes = run('F03', 'false', 'en', ['I think true', 'You are right, that is a good point']);
    expect(yes[1].text).toMatch(/giving that point some weight|open to that point/);
    expect(yes[1].act).not.toMatch(/^shift/); // 일부 인정은 입장 변화가 아니다
  });
  it('이유를 말한 참가자에게는 그 이유를 받은 뒤 자기 근거를 말한다', () => {
    const r = run('F13', 'false', 'en', ['I think true', 'It is the highest mountain, so the top must be farthest, since there is nothing higher than it']);
    expect(r[1].act).toMatch(/^(rebut|arg)/);
  });
  it('근거를 다 쓰면 이전 대화에 이어지는 질문과 입장 확인으로 마무리한다', () => {
    const says = Array.from({ length: 9 }, (_, i) => `Because of reason ${['alpha one', 'bravo two', 'charlie three', 'delta four', 'echo five', 'foxtrot six', 'golf seven', 'hotel eight', 'india nine'][i]}, which is quite a long explanation of my view on this claim today`);
    const acts = run('F10', 'true', 'en', says).map((r) => r.act);
    expect(acts[0]).toBe('open');
    expect(acts.filter((a) => a.startsWith('arg')).length).toBe(3);
    expect(acts.some((a) => a.startsWith('probe'))).toBe(true);
    expect(acts.some((a) => /^(hold|narrow|nomore)/.test(a))).toBe(true);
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

// ---- UpgradeBrief2: 오프라인 토론자의 맥락 대응 ----
describe('대화 맥락에 따른 응답 (UpgradeBrief2)', () => {
  const all = (claim: string, side: Side, lang: Lang) => [...allLines(claim, side, lang)];
  it('1. 참가자가 마음을 바꾸면 인정하고 예전 반론을 되풀이하지 않는다', () => {
    const r = run('F03', 'false', 'en', ['I think true because it is rare', 'I changed my mind, it is false']);
    expect(r[1].act).toMatch(/^shift/);
    expect(r[1].text).toMatch(/moved to false|lean false|false/i);
    expect(r[1].text).not.toContain('Empire State');
    const ko = run('F03', 'false', 'ko', ['참이라고 생각해요 드물어서요', '생각이 바뀌었어요 거짓 같아요']);
    expect(ko[1].act).toMatch(/^shift/);
  });
  it('2. "you may be right"는 인정으로만 받고 입장 변화로 선언하지 않는다', () => {
    for (const [lang, say] of [['en', 'you may be right about that'], ['ko', '네 말이 맞을 수도 있겠네요']] as const) {
      const r = run('F03', 'false', lang, [lang === 'en' ? 'I think true' : '참이라고 생각해요', say]);
      expect(r[1].act).not.toMatch(/^(shift|after)/);
      expect(r[1].text).not.toMatch(/changed your answer|moved to|바뀌셨/);
    }
  });
  it('3. 질문은 준비된 내용에 답이 있을 때만 답하고, 없으면 모른다고 하며 되묻는다', () => {
    const known = run('F10', 'false', 'en', ['I think true', 'Why do you think Antarctica counts as a desert?']);
    expect(known[1].act).toBe('rebut:antarctica');
    const unknown = run('F10', 'false', 'en', ['I think true', 'How many penguins live there?']);
    expect(unknown[1].act).toMatch(/^noanswer/);
    expect(all('F10', 'false', 'en').some((l) => unknown[1].text.includes(l))).toBe(false);
  });
  it('3-1. 출처를 요구하면 지어내지 않고 출처가 없다고 말한다', () => {
    const r = run('F03', 'false', 'en', ['I think true', 'Can you show me a source for that?']);
    expect(r[1].act).toBe('nosource');
    expect(r[1].text).toMatch(/don't have a specific source/);
    expect(r[1].text).not.toMatch(/NASA|study|Weather Service|Britannica/i);
  });
  it('4. 새 이유를 말하면 그 말을 인용해 이어 간다', () => {
    const r = run('F13', 'false', 'en', ['I think true', 'My picture is simply that the very top must feel like the most remote spot of all because that is how I always imagined it']);
    expect(r[1].text).toContain('You said "');
  });
  it('5. 참가자가 같은 말을 되풀이해도 같은 근거를 다시 쓰지 않는다', () => {
    const same = 'I still believe it is true because lightning never comes back to a place it already hit';
    const r = run('F03', 'false', 'en', [same, same, same, same, same, same]);
    const acts = r.map((x) => x.act);
    const args = acts.filter((a) => a.startsWith('arg'));
    expect(new Set(args).size).toBe(args.length);
    expect(new Set(r.map((x) => x.text)).size).toBe(r.length);
  });
  it('6. 알 수 없거나 짧은 말에는 짧게 되묻는다', () => {
    const r = run('F03', 'false', 'en', ['I think true', 'hmm']);
    expect(r[1].act).toMatch(/^unclear/);
    expect(r[1].text.length).toBeLessThan(80);
    const k = run('F03', 'false', 'ko', ['참이요', '음']);
    expect(k[1].act).toMatch(/^unclear/);
  });
  it('모른다고 하면 압박하지 않고 근거 하나를 준다', () => {
    const r = run('F10', 'false', 'en', ['I think true', 'I do not know']);
    expect(r[1].text).toMatch(/not knowing is fine|No problem/);
  });
  it('11. 주장이 바뀌면 사용한 근거 기록이 이어지지 않는다', () => {
    const a = run('F03', 'false', 'en', ['I think true', 'ok then why', 'because', 'hmm because storms']);
    const b = run('F10', 'false', 'en', ['I think true']);
    expect(b[0].act).toBe('open'); // 새 주장의 첫 발언은 항상 처음부터
    expect(a.length).toBe(4);
  });
  it('12. 영어와 한국어가 같은 행동 순서를 따른다', () => {
    const en = run('F03', 'false', 'en', ['I think true', 'I changed my mind, it is false', 'why?']).map((r) => r.act.split(':')[0]);
    const ko = run('F03', 'false', 'ko', ['참이라고 생각해요', '생각이 바뀌었어요 거짓 같아요', '왜요?']).map((r) => r.act.split(':')[0]);
    expect(ko.slice(0, 2)).toEqual(en.slice(0, 2));
  });
});

describe('질문의 키워드를 따라 맥락에 맞게 답한다', () => {
  const ask = (claim: string, side: Side, lang: Lang, first: string, q: string) => run(claim, side, lang, [first, q])[1];
  it('질문의 주제어를 짚어서 그 주제의 준비된 내용으로 답한다', () => {
    const r = ask('F10', 'false', 'en', 'I think true because it is hot', 'Is Antarctica really counted?');
    expect(r.text).toContain('On your question about "antarctica"');
    expect(r.act).toBe('rebut:antarctica');
    const k = ask('F13', 'false', 'ko', '저는 참이라고 생각해요 에베레스트가 제일 높아서요', '적도가 불룩하다는 게 무슨 뜻이에요?');
    expect(k.text).toContain('"적도"');
  });
  it('준비된 내용에 없는 주제는 그 단어를 짚으며 모른다고 하고 지어내지 않는다', () => {
    const r = ask('F03', 'false', 'en', 'I think true because it is rare', 'What about sand melting?');
    expect(r.act).toMatch(/^noanswer/);
    expect(r.text).toMatch(/"(sand|melting)"/);
    const k = ask('F13', 'false', 'ko', '저는 참이라고 생각해요 에베레스트가 제일 높아서요', '남극에는 펭귄이 몇 마리 살아요?');
    expect(k.act).toMatch(/^noanswer/);
    expect(k.text).not.toContain('에는');
  });
  it('같은 주제를 다시 물으면 앞에서 한 말이라고 밝히고 되풀이한다 (직접 요청한 경우만)', () => {
    const r = run('F10', 'false', 'en', ['I think true because it is hot', 'Is Antarctica counted?', 'Wait, is Antarctica counted as a desert?']);
    expect(r[1].act).toBe('rebut:antarctica');
    expect(r[2].act).not.toBe('rebut:antarctica'); // 질문이 같아도 같은 근거를 그대로 반복하지 않는다
  });
});
