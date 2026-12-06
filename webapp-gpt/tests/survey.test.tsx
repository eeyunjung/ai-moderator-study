// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SurveyFlow } from '../src/study/screens';
import type { Store } from '../src/study/data';

// 이 토론(trial 0)의 중재자 발언만 요약으로 보여 주는지 확인하려고 getDocs를 가짜로 바꾼다
vi.mock('firebase/firestore', async (orig) => ({
  ...(await orig<typeof import('firebase/firestore')>()),
  getDocs: vi.fn().mockResolvedValue({ docs: [
    { data: () => ({ trial: 0, seq: 3, sender: 'moderator', text: '제 생각엔 두 쪽 모두 일리가 있어요.' }) },
    { data: () => ({ trial: 0, seq: 2, sender: 'moderator', text: '한 줄 요약: 두 사람은 의견이 달라요.' }) },
    { data: () => ({ trial: 0, seq: 1, sender: 'debater', text: '토론자 말' }) },
    { data: () => ({ trial: 1, seq: 0, sender: 'moderator', text: '다른 라운드 중재자' }) },
  ] }),
}));
const store = { messagesRef: () => ({}) } as unknown as Store;
import { LangProvider } from '../src/lang';

afterEach(cleanup);
const rateAll = (value: number) => {
  for (const group of document.querySelectorAll('fieldset.scale')) fireEvent.click(group.querySelectorAll('input')[value - 1]);
};

describe('사후 설문', () => {
  it('신뢰 문항 위에 이 토론에서 AI 중재자가 한 말만 순서대로 보여 준다', async () => {
    localStorage.setItem('lang', 'ko');
    try {
      render(<LangProvider><SurveyFlow store={store} round={0} onSubmit={vi.fn()} /></LangProvider>);
      await screen.findByText('이 토론에서 AI 중재자가 한 말');
      const text = document.querySelector('.recap')?.textContent ?? '';
      expect(text.indexOf('두 사람은 의견이 달라요')).toBeLessThan(text.indexOf('두 쪽 모두 일리가'));
      expect(text).not.toContain('토론자 말');
      expect(text).not.toContain('다른 라운드');
    } finally { localStorage.removeItem('lang'); }
  });
  it('신뢰 3문항과 의사소통 3문항의 답이 섞이지 않고 따로 저장된다', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<LangProvider><SurveyFlow store={store} round={0} onSubmit={onSubmit} /></LangProvider>);
    expect(document.querySelectorAll('fieldset.scale').length).toBe(3);
    rateAll(6);
    fireEvent.click(screen.getByRole('button', { name: /Continue|계속/ }));
    expect(document.querySelectorAll('fieldset.scale').length).toBe(3);
    rateAll(2);
    fireEvent.click(screen.getByRole('button', { name: /Continue|계속/ }));
    expect(document.body.textContent).not.toMatch(/About the AI moderator|AI 중재자에 대해/); // 중재자 입장 점검 문항은 없다
    const answers = onSubmit.mock.calls[0][0];
    expect(answers.trust).toEqual({ trust1: 6, trust2: 6, trust3: 6 });
    expect(answers.communication).toEqual({ comm1: 2, comm2: 2, comm3: 2 });
    expect(answers.manipulationCheck).toBeUndefined();
  });
});
