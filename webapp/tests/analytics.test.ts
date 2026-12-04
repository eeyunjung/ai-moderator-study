import { describe, expect, it } from 'vitest';
import { conversationStats, keywordGroups, screenStats, topWords } from '../src/admin/analytics';
import type { StoredMsg } from '../src/admin/export';

describe('상세 기록 계산', () => {
  it('자주 나온 단어는 불용어를 빼고 센다 (영어·한국어)', () => {
    const w = topWords(['Lightning rods are hit again and again', 'lightning rods matter', '번개는 피뢰침에 자주 쳐요', '피뢰침은 번개를 받아요']);
    expect(w[0].word).toBe('lightning');
    expect(w.some((x) => x.word === 'the')).toBe(false);
    expect(w.some((x) => x.word === '피뢰침')).toBe(true);
  });
  it('주장별 주제어 묶음을 센다', () => {
    expect(keywordGroups('F03', ['lightning rod and a tall tower'])).toMatchObject({ rod: expect.any(Number), tall: expect.any(Number) });
  });
  it('대화 길이·시간·입력 행동을 계산한다', () => {
    const m = (seq: number, sender: StoredMsg['sender'], text: string, clientAt: number, extra: Partial<StoredMsg> = {}): StoredMsg => ({ trial: 0, seq, sender, text, clientAt, ...extra });
    const msgs = [
      m(0, 'participant', 'I think true because rare', 10_000, { typing: { composeMs: 4000, keys: 20, deletes: 2, pastes: 0, latencyMs: 3000 } }),
      m(1, 'debater', 'I think false', 14_000, { act: 'open', src: 'rules' }),
    ];
    const c = conversationStats('F03', msgs, { openedAt: 5000, moderatorAt: 20_000, endAt: 35_000 });
    expect(c.conv_msgs_total).toBe(2);
    expect(c.conv_duration_s).toBe(30);
    expect(c.conv_pre_s).toBe(15);
    expect(c.conv_post_s).toBe(15);
    expect(c.first_participant_msg_s).toBe(5);
    expect(c.participant_deletes).toBe(2);
    expect(c.debater_reply_delay_s_mean).toBe(4);
    expect(c.ai_msgs_rules).toBe(1);
  });
  it('화면별 머문 시간을 합산한다', () => {
    const snap = (key: string, dwellMs: number) => ({ key, shownAt: dwellMs, leftAt: 0, dwellMs, hiddenMs: 1000, blurs: 1, touches: 2, firstTouchMs: 1500 });
    const st = screenStats({ screenLog: { "rounds-0-new_1": snap('a', 4000), "rounds-0-new_2": snap('b', 6000), "rounds-0-final_3": snap('c', 9000) } as never }, 'rounds-0-new');
    expect(st.dwell_s).toBe(10);
    expect(st.visits).toBe(2);
  });
});
