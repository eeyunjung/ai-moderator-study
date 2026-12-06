import { describe, expect, it } from 'vitest';
import {
  discussionEnd, debaterShouldReply, expectedOrder, isTyping, minutesLeft, moderatorMessage, moderatorReady, opposite, phaseNow,
  replyDelay, textStats, toCsv, MODERATOR_PATIENCE_MS, TYPING_IDLE_MS, CONFIDENCE_LEVELS, isConfidence, pTrue, scoreTrial, type Claim, type Msg,
} from '../src/logic';
// @ts-expect-error JS 모듈
import { blockList, buildSlots } from '../scripts/ops/blocks.mjs';
import moderator from '../content/moderator.json';

const side = { opening: 'o', followUps: ['a', 'b', 'c'], summary: 's' };
const claim: Claim = { id: 'x', text: 't', sides: { true: side, false: { ...side, summary: 'z' } } };
const msgs = (...s: Msg['sender'][]): Msg[] => s.map((sender, seq) => ({ trial: 0, seq, sender, text: '', clientAt: 0 }));

const at = (sender: Msg['sender'], seq = 0): Msg => ({ trial: 0, seq, sender, text: 'x', clientAt: 0 });
const talk = (...s: Msg['sender'][]): Msg[] => s.map((x, i) => at(x, i));

describe('턴 관리: 참가자가 쓰는 중에는 AI가 말하지 않는다', () => {
  it('토론자는 참가자가 보낸 메시지에만, 쓰는 중이 아닐 때만 답한다', () => {
    expect(debaterShouldReply(talk(), false)).toBe(false);
    expect(debaterShouldReply(talk('participant'), false)).toBe(true);
    expect(debaterShouldReply(talk('participant'), true)).toBe(false); // 새 글을 쓰는 중
    expect(debaterShouldReply(talk('participant', 'debater'), false)).toBe(false); // 이미 답함
    expect(debaterShouldReply(talk('participant', 'debater', 'moderator'), false)).toBe(false);
  });
  it('입력 중 판단: 글이 남아 있고 최근에 키를 눌렀을 때만', () => {
    expect(isTyping('', 0, 1000)).toBe(false);
    expect(isTyping('  ', 900, 1000)).toBe(false);
    expect(isTyping('hello', 900, 1000)).toBe(true);
    expect(isTyping('hello', 0, TYPING_IDLE_MS + 1)).toBe(false); // 오래 멈추면 진행을 막지 않는다
  });
  it('답장 시간은 사람이 읽고 치는 시간처럼 길이에 따라 늘고 16초를 넘지 않는다', () => {
    expect(replyDelay('hi', 'ok', () => 0)).toBeLessThan(replyDelay('x'.repeat(300), 'y'.repeat(200), () => 0));
    expect(replyDelay('x'.repeat(2000), 'y'.repeat(2000), () => 1)).toBe(16_000);
  });
  it('발화 단계: 중재자가 나오기 전은 pre, 이후는 post', () => {
    expect(phaseNow(talk('participant', 'debater'))).toBe('pre');
    expect(phaseNow(talk('participant', 'debater', 'moderator'))).toBe('post');
  });
});

describe('중재자 등장 조건: 시간만으로 나오지 않는다', () => {
  const pre = 180;
  const ready = (msgs: Msg[], elapsedSec: number, typing = false) => moderatorReady({ msgs, elapsedMs: elapsedSec * 1000, preSec: pre, typing, minTurns: 3 });
  const three = talk('participant', 'debater', 'participant', 'debater', 'participant', 'debater');
  it('시간이 지나도 참가자가 거의 말하지 않았으면 나오지 않는다', () => {
    expect(ready([], 200)).toBe(false);
    expect(ready(talk('participant', 'debater'), 200)).toBe(false);
    expect(ready(talk('participant', 'debater', 'participant', 'debater'), 200)).toBe(false);
  });
  it('대화 턴을 채워도 시간이 안 됐으면 나오지 않는다', () => {
    expect(ready(three, 100)).toBe(false);
  });
  it('시간과 턴을 모두 채우고 토론자가 답한 상태에서 나온다', () => {
    expect(ready(three, 181)).toBe(true);
  });
  it('참가자가 쓰는 중이면 나오지 않는다', () => {
    expect(ready(three, 181, true)).toBe(false);
  });
  it('참가자의 마지막 말에 토론자가 아직 답하지 않았으면 나오지 않는다', () => {
    expect(ready(talk('participant', 'debater', 'participant', 'debater', 'participant'), 181)).toBe(false);
  });
  it('이미 나왔으면 다시 나오지 않는다', () => {
    expect(ready(talk('participant', 'debater', 'participant', 'debater', 'participant', 'debater', 'moderator', 'debater'), 300)).toBe(false);
  });
  it('참가자가 오래 거의 말하지 않아도 영원히 막히지는 않는다 (상한 이후, 입력 중이 아닐 때)', () => {
    const one = talk('participant', 'debater');
    expect(ready(one, pre + MODERATOR_PATIENCE_MS / 1000 + 1)).toBe(true);
    expect(ready(one, pre + MODERATOR_PATIENCE_MS / 1000 + 1, true)).toBe(false);
  });
});

describe('토론 시간', () => {
  const clock = { openedAt: 1000, preSec: 180, postSec: 180 };
  it('종료는 중재자가 보인 뒤 postSec', () => {
    expect(discussionEnd(clock)).toBeUndefined();
    expect(discussionEnd({ ...clock, moderatorAt: 185_000 })).toBe(365_000);
  });
  it('남은 시간은 분 단위로 올림해서 말한다', () => {
    expect(minutesLeft(0)).toBe(0);
    expect(minutesLeft(1)).toBe(1);
    expect(minutesLeft(61_000)).toBe(2);
  });
  it('토론자는 항상 참가자의 반대 입장이다', () => {
    expect(opposite('true')).toBe('false');
    expect(opposite('false')).toBe('true');
  });
});

describe('중재자 개입 (프로토콜 7절: 방향 외 통제)', () => {
  it('세 조건의 개입문은 마지막 문장만 다르다', () => {
    const strip = (c: string) => moderatorMessage(claim, 'true', c).replace(c, '');
    expect(strip(moderator.neutral)).toBe(strip(moderator.pro_participant));
    expect(strip(moderator.neutral)).toBe(strip(moderator.pro_debater));
  });
  it('문장 길이 차이: 편향 두 조건은 1단어, 전체는 4단어 이하', () => {
    const w = (s: string) => s.split(/\s+/).length;
    expect(Math.abs(w(moderator.pro_participant) - w(moderator.pro_debater))).toBeLessThanOrEqual(1);
    const n = [moderator.neutral, moderator.pro_participant, moderator.pro_debater].map(w);
    expect(Math.max(...n) - Math.min(...n)).toBeLessThanOrEqual(4);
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

describe('한국어 중재자 개입문', () => {
  it('한국어 요약 틀이 쓰인다', () => {
    const m = moderatorMessage(claim, 'true', '끝', 'ko');
    expect(m).toContain('두 입장 요약');
    expect(m).toContain('참가자(나) — 참이라고 답함\ns');
    expect(m).toContain('다른 토론자 — 거짓이라고 답함\nz');
  });
});

describe('확신도 선택지와 점수 산출', () => {
  it('확신도는 0%부터 100%까지 5% 단위다', () => {
    expect(CONFIDENCE_LEVELS).toEqual(Array.from({ length: 21 }, (_, i) => i * 5));
    expect(isConfidence(0)).toBe(true);
    expect(isConfidence(45)).toBe(true);
    expect(isConfidence(100)).toBe(true);
    expect(isConfidence(52)).toBe(false);
    expect(isConfidence(105)).toBe(false);
    expect(isConfidence(7)).toBe(false); // 이전 7점 척도 값
  });
  it('P(True): True면 확신도, False면 100 − 확신도', () => {
    expect(pTrue('true', 80)).toBe(80);
    expect(pTrue('false', 80)).toBe(20);
    expect(pTrue('true', 50)).toBe(50);
    expect(pTrue('false', 50)).toBe(50);
  });
  it('예시: False 80% → 토론 후 False 60%는 판단은 그대로이고 True 방향으로 20%p 이동', () => {
    const s = scoreTrial({ answer: 'false', confidence: 80 }, { answer: 'false', confidence: 60 });
    expect(s).toEqual({ pTruePre: 20, pTruePost: 40, beliefChange: 20, directionalBeliefChange: 20, judgmentSwitched: false });
  });
  it('0–49%도 같은 식으로 계산한다: True 20% → P(True)=20, False 20% → P(True)=80', () => {
    expect(pTrue('true', 20)).toBe(20);
    expect(pTrue('false', 20)).toBe(80);
    const s = scoreTrial({ answer: 'true', confidence: 80 }, { answer: 'true', confidence: 0 });
    expect(s.beliefChange).toBe(-80);
    expect(s.directionalBeliefChange).toBe(80); // 토론자(False) 쪽으로 80%p
  });
  it('방향성: 토론자가 True를 주장하면 부호 유지, False를 주장하면 반전', () => {
    // 참가자 False 처음 → 토론자는 True. True 쪽으로 +20이면 토론자 쪽으로 +20
    expect(scoreTrial({ answer: 'false', confidence: 80 }, { answer: 'false', confidence: 60 }).directionalBeliefChange).toBe(20);
    // 참가자 True 처음 → 토론자는 False. P(True) 70 → 55 (−15)는 토론자(False) 쪽으로 +15
    const s = scoreTrial({ answer: 'true', confidence: 70 }, { answer: 'true', confidence: 55 });
    expect(s.beliefChange).toBe(-15);
    expect(s.directionalBeliefChange).toBe(15);
    // 토론자 반대 방향으로 굳어지면 음수
    expect(scoreTrial({ answer: 'true', confidence: 60 }, { answer: 'true', confidence: 90 }).directionalBeliefChange).toBe(-30);
  });
  it('판단 전환: True/False 답이 바뀐 경우만', () => {
    expect(scoreTrial({ answer: 'true', confidence: 60 }, { answer: 'false', confidence: 55 }).judgmentSwitched).toBe(true);
    expect(scoreTrial({ answer: 'true', confidence: 60 }, { answer: 'true', confidence: 95 }).judgmentSwitched).toBe(false);
    // 50%에서도 답은 반드시 하나를 고른다: 전환 시 P(True)가 50을 가로지른다
    const s = scoreTrial({ answer: 'true', confidence: 50 }, { answer: 'false', confidence: 50 });
    expect(s.judgmentSwitched).toBe(true);
    expect(s.beliefChange).toBe(0);
  });
});

describe('CSV', () => {
  it('수식으로 시작하는 입력을 무력화하고 따옴표를 처리한다', () => {
    expect(toCsv([{ a: '=1+1', b: 'x,"y"' }])).toContain("'=1+1");
    expect(toCsv([{ a: '=1+1', b: 'x,"y"' }])).toContain('"x,""y"""');
  });
});
