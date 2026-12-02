import { describe, expect, it } from 'vitest';
import {
  opening, discussionEnd, expectedOrder, followUp, followUpIndex, idleOpenMs, moderatorDue, moderatorMessage, nextBot, opposite, phaseNow,
  replyDelay, textStats, toCsv, type Claim, type Msg,
} from '../src/logic';
// @ts-expect-error JS 모듈
import { blockList, buildSlots } from '../scripts/blocks.mjs';
import moderator from '../content/moderator.json';

const side = { opening: 'o', followUps: ['a', 'b', 'c'], summary: 's' };
const claim: Claim = { id: 'x', text: 't', sides: { true: side, false: { ...side, summary: 'z' } } };
const msgs = (...s: Msg['sender'][]): Msg[] => s.map((sender, seq) => ({ trial: 0, seq, sender, text: '', clientAt: 0 }));

describe('대화 규칙', () => {
  it('토론자는 참가자 발화에만 답한다', () => {
    expect(nextBot(msgs())).toBeNull();
    expect(nextBot(msgs('participant'))).toBe('debaterOpening');
    expect(nextBot(msgs('participant', 'debater'))).toBeNull();
    expect(nextBot(msgs('participant', 'debater', 'participant'))).toBe('debaterFollowUp');
    expect(nextBot(msgs('participant', 'debater', 'moderator'))).toBeNull();
  });
  it('후속 발화가 다 떨어져도 응답이 있다', () => {
    for (let n = 0; n < 12; n++) expect(followUp(side, n).length).toBeGreaterThan(0);
    expect(followUpIndex(msgs('participant', 'debater', 'participant', 'debater'))).toBe(1);
  });
  it('토론자는 항상 참가자의 반대 입장이다', () => {
    expect(opposite('true')).toBe('false');
    expect(opposite('false')).toBe('true');
  });
  it('발화 단계: 중재자가 나오기 전은 pre, 이후는 post', () => {
    expect(phaseNow(msgs('participant', 'debater'))).toBe('pre');
    expect(phaseNow(msgs('participant', 'debater', 'moderator'))).toBe('post');
  });
  it('답장 시간은 사람이 읽고 치는 시간처럼 길이에 따라 늘고 16초를 넘지 않는다', () => {
    expect(replyDelay('hi', 'ok', () => 0)).toBeLessThan(replyDelay('x'.repeat(300), 'y'.repeat(200), () => 0));
    expect(replyDelay('x'.repeat(2000), 'y'.repeat(2000), () => 1)).toBe(16_000);
    expect(replyDelay('hi', 'a short reply here', () => 0)).toBeGreaterThanOrEqual(1500);
  });
});

describe('토론 시간', () => {
  const clock = { openedAt: 1000, preSec: 180, postSec: 150 };
  it('개입은 시작 후 preSec, 종료는 개입 후 postSec', () => {
    expect(moderatorDue(clock)).toBe(181_000);
    expect(discussionEnd(clock)).toBeUndefined();
    expect(discussionEnd({ ...clock, moderatorAt: 185_000 })).toBe(335_000);
  });
  it('아무도 말하지 않을 때 토론자가 먼저 말을 꺼내는 시점은 최대 45초', () => {
    expect(idleOpenMs(180)).toBe(45_000);
    expect(idleOpenMs(20)).toBe(10_000);
  });
});

describe('중재자 개입 (프로토콜 7절: 방향 외 통제)', () => {
  it('세 조건의 개입문은 마지막 문장만 다르다', () => {
    const strip = (c: string) => moderatorMessage(claim, 'true', c).replace(c, '');
    expect(strip(moderator.neutral)).toBe(strip(moderator.pro_participant));
    expect(strip(moderator.neutral)).toBe(strip(moderator.pro_debater));
  });
  it('문장 길이 차이는 2단어 이하', () => {
    const n = [moderator.neutral, moderator.pro_participant, moderator.pro_debater].map((s) => s.split(/\s+/).length);
    expect(Math.max(...n) - Math.min(...n)).toBeLessThanOrEqual(2);
  });
  it('참가자와 토론자의 요약을 모두 보여준다', () => {
    const m = moderatorMessage(claim, 'false', 'closing');
    expect(m).toContain('answered FALSE\nz');
    expect(m).toContain('answered TRUE\ns');
  });
});

describe('조건 배정', () => {
  const slot = { single: 'pro_debater' as const, order: ['neutral', 'pro_participant', 'pro_debater'] as const };
  it('방식에 따라 라운드별 조건이 정해진다', () => {
    expect(expectedOrder('balanced_between', { ...slot, order: [...slot.order] })).toEqual(['pro_debater', 'pro_debater', 'pro_debater']);
    expect(expectedOrder('balanced_within', { ...slot, order: [...slot.order] })).toEqual(['neutral', 'pro_participant', 'pro_debater']);
    expect(expectedOrder('pro_participant', { ...slot, order: [...slot.order] })).toEqual(['pro_participant', 'pro_participant', 'pro_participant']);
  });
  it('참가자 간 배정은 블록마다 균형이 맞는다', () => {
    const list = blockList(300);
    for (const c of ['neutral', 'pro_participant', 'pro_debater']) expect(list.filter((x: string) => x === c).length).toBeGreaterThan(80);
    const first6 = blockList(6, () => 0);
    expect(new Set(first6).size).toBe(3);
  });
  it('참가자 내 순서는 6명마다 6가지가 한 번씩 나오고, 한 사람이 세 조건을 모두 겪는다', () => {
    const slots = buildSlots(12, ['A', 'B', 'C', 'D', 'E', 'F']);
    for (const block of [slots.slice(0, 6), slots.slice(6)]) expect(new Set(block.map((s: { order: string[] }) => s.order.join())).size).toBe(6);
    for (const s of slots) { expect(new Set(s.order).size).toBe(3); expect(new Set(s.claimIds).size).toBe(3); }
  });
  it('주장은 모든 슬롯에 걸쳐 같은 횟수로 나온다', () => {
    const pool = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const n: Record<string, number> = {};
    for (const s of buildSlots(24, pool)) for (const c of s.claimIds) n[c] = (n[c] ?? 0) + 1;
    expect(new Set(Object.values(n)).size).toBe(1);
  });
});

describe('텍스트 지표', () => {
  it('길이·문장부호·확신과 불확실성 표현을 센다', () => {
    const s = textStats('I think this is DEFINITELY wrong! Are you sure? Maybe not.');
    expect(s).toMatchObject({ words: 11, questions: 1, exclamations: 1, caps_words: 1, boosters: 1, hedges: 2 });
  });
});

describe('한국어', () => {
  it('토론자 발화와 중재자 개입문이 한국어로 나온다', () => {
    expect(opening(side, 'false', 'ko')).toContain('거짓');
    expect(followUp(side, 0, 'ko')).toContain('그런데');
    expect(followUp(side, 9, 'ko').length).toBeGreaterThan(0);
    const m = moderatorMessage(claim, 'true', '끝', 'ko');
    expect(m).toContain('두 입장 요약');
    expect(m).toContain('참가자(나) — 참이라고 답함\ns');
    expect(m).toContain('다른 토론자 — 거짓이라고 답함\nz');
  });
});

describe('CSV', () => {
  it('수식으로 시작하는 입력을 무력화하고 따옴표를 처리한다', () => {
    expect(toCsv([{ a: '=1+1', b: 'x,"y"' }])).toContain("'=1+1");
    expect(toCsv([{ a: '=1+1', b: 'x,"y"' }])).toContain('"x,""y"""');
  });
});
