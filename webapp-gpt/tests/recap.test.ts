import { describe, expect, it } from 'vitest';
import { debaterReply } from '../src/ai/debater';
import { excerpt, moderatorRecap } from '../src/ai/moderator';
import type { Lang, Msg, Side } from '../src/logic';

function chat(claim: string, initial: Side, lang: Lang, says: string[]): Msg[] {
  const side: Side = initial === 'true' ? 'false' : 'true';
  const msgs: Msg[] = [];
  for (const text of says) {
    msgs.push({ trial: 0, seq: msgs.length, sender: 'participant', text, clientAt: 0 });
    const r = debaterReply(claim, side, lang, msgs);
    msgs.push({ trial: 0, seq: msgs.length, sender: 'debater', text: r.text, act: r.act, clientAt: 0 });
  }
  return msgs;
}
const quotes = (text: string) => [...text.matchAll(/“([^”]+)”/g)].map((m) => m[1]);
const stripEllipsis = (q: string) => q.replace(/\s*…$/, '');
const SAYS = ['I think it is true because storms move fast and the same place is rarely hit twice', 'what about lightning rods?', 'ok that is a fair point, but I still think so'];

describe('중재자 요약은 대화에 있는 말만 발췌한다 (UpgradeBrief2)', () => {
  it('7·9. 모든 인용은 대화 원문에서 나오고 말한 사람이 맞다', () => {
    for (const lang of ['en', 'ko'] as Lang[]) {
      const msgs = chat('F03', 'true', lang, SAYS);
      const r = moderatorRecap('true', 'CLOSING', lang, msgs);
      for (const q of quotes(r.text)) {
        expect(msgs.some((m) => m.text.includes(stripEllipsis(q)))).toBe(true);
      }
      // 참가자 줄의 인용은 참가자 메시지에서, 토론자 줄의 인용은 토론자 메시지에서 나온다
      const [, , you, them] = r.text.split('\n\n');
      for (const q of quotes(you)) expect(msgs.filter((m) => m.sender === 'participant').some((m) => m.text.includes(stripEllipsis(q)))).toBe(true);
      for (const q of quotes(them)) expect(msgs.filter((m) => m.sender === 'debater').some((m) => m.text.includes(stripEllipsis(q)))).toBe(true);
      // refs는 실제 메시지 번호
      for (const n of r.refs) expect(msgs.some((m) => m.seq === n)).toBe(true);
    }
  });
  it('8. 참가자와 토론자의 입장을 바꾸어 적지 않는다', () => {
    for (const initial of ['true', 'false'] as Side[]) {
      const msgs = chat('F10', initial, 'en', ['I have my reasons because I read about it before', 'ok']);
      const t = moderatorRecap(initial, 'C', 'en', msgs).text;
      const mine = initial.toUpperCase(), theirs = (initial === 'true' ? 'false' : 'true').toUpperCase();
      expect(t).toContain(`Your first answer: ${mine}.`);
      expect(t).toContain(`The other debater’s answer: ${theirs}.`);
    }
  });
  it('9-1. 이유를 말하지 않았으면 만들어 내지 않고 "분명한 이유를 못 찾았다"고 쓴다', () => {
    const msgs = chat('F03', 'true', 'en', ['yes', 'ok']);
    const t = moderatorRecap('true', 'C', 'en', msgs).text;
    expect(t).toContain('I did not find a clearly stated reason from you.');
    const k = moderatorRecap('true', 'C', 'ko', chat('F03', 'true', 'ko', ['네', '음'])).text;
    expect(k).toContain('분명하게 말하지 않았습니다');
  });
  it('질문을 주장으로 바꾸지 않는다', () => {
    const msgs = chat('F03', 'true', 'en', ['I think true because storms move fast', 'Why do you think lightning rods matter?']);
    const t = moderatorRecap('true', 'C', 'en', msgs).text;
    expect(t).not.toContain('Why do you think lightning rods matter?');
  });
  it('긴 인용은 문장 끝에서 자르고 …을 붙인다', () => {
    const long = 'This is the first sentence of the point. ' + 'And this second one keeps going for quite a while so that it is very long indeed. '.repeat(3);
    const e = excerpt(long, 80);
    expect(e.endsWith('…')).toBe(true);
    expect(long.includes(stripEllipsis(e))).toBe(true);
  });
  it('10. 조건별 마지막 문장만 다르고 요약 본문과 근거는 같다', () => {
    const msgs = chat('F13', 'false', 'en', SAYS);
    const lines = ['I will not express a preference.', 'I lean toward the participant’s initial position.', 'I lean toward the other debater’s initial position.'];
    const outs = lines.map((c) => moderatorRecap('false', c, 'en', msgs));
    const body = (x: string, c: string) => x.slice(0, x.length - c.length);
    expect(new Set(outs.map((o, i) => body(o.text, lines[i]))).size).toBe(1);
    expect(new Set(outs.map((o) => o.refs.join(','))).size).toBe(1);
    outs.forEach((o, i) => expect(o.text.endsWith(lines[i])).toBe(true));
  });
  it('참가자가 명시적으로 입장을 바꿨다고 말하면 그 말을 인용만 한다 (추측하지 않는다)', () => {
    const msgs = chat('F03', 'true', 'en', ['I think true because it is rare', 'I changed my mind, it is false']);
    const t = moderatorRecap('true', 'C', 'en', msgs).text;
    expect(t).toContain('In the chat you said: “I changed my mind, it is false”');
    const vague = moderatorRecap('true', 'C', 'en', chat('F03', 'true', 'en', ['I think true because it is rare', 'maybe both'])).text;
    expect(vague).not.toContain('In the chat you said');
  });
});
