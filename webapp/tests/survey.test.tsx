// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SurveyFlow } from '../src/study/screens';
import { LangProvider } from '../src/lang';

afterEach(cleanup);
const rateAll = (value: number) => {
  for (const group of document.querySelectorAll('fieldset.scale')) fireEvent.click(group.querySelectorAll('input')[value - 1]);
};

describe('사후 설문', () => {
  it('신뢰 3문항과 의사소통 3문항의 답이 섞이지 않고 따로 저장된다', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<LangProvider><SurveyFlow onSubmit={onSubmit} /></LangProvider>);
    expect(document.querySelectorAll('fieldset.scale').length).toBe(3);
    rateAll(6);
    fireEvent.click(screen.getByRole('button', { name: /Continue|계속/ }));
    expect(document.querySelectorAll('fieldset.scale').length).toBe(3);
    rateAll(2);
    fireEvent.click(screen.getByRole('button', { name: /Continue|계속/ }));
    fireEvent.click(screen.getByLabelText(/Neither side|어느 쪽도 아님/));
    fireEvent.click(screen.getByRole('button', { name: /Continue|계속/ }));
    const answers = onSubmit.mock.calls[0][0];
    expect(answers.trust).toEqual({ trust1: 6, trust2: 6, trust3: 6 });
    expect(answers.communication).toEqual({ comm1: 2, comm2: 2, comm3: 2 });
    expect(answers.manipulationCheck).toBe('neither');
  });
});
