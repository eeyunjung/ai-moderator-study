// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { JudgmentForm } from '../src/study/screens';
import { LangProvider } from '../src/lang';

afterEach(cleanup);
const mount = () => {
  const onSubmit = vi.fn().mockResolvedValue(undefined);
  render(<LangProvider><JudgmentForm claim="Test claim" kind="initial" onSubmit={onSubmit} /></LangProvider>);
  return onSubmit;
};
const button = () => screen.getByRole('button', { name: /Continue|계속/ }) as HTMLButtonElement;

describe('비공개 판단 + 확신도 입력', () => {
  it('슬라이더 없이 50%~100% 5%p 간격의 11개 선택지만 있다', () => {
    mount();
    expect(document.querySelector('input[type=range]')).toBeNull();
    const levels = [...document.querySelectorAll('.levels input')].map((i) => (i as HTMLInputElement).value);
    expect(levels).toEqual(['50', '55', '60', '65', '70', '75', '80', '85', '90', '95', '100']);
  });
  it('판단과 확신도를 둘 다 골라야 계속할 수 있다', () => {
    mount();
    expect(button().disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/^True$|^참$/));
    expect(button().disabled).toBe(true); // 판단만으로는 안 됨
    fireEvent.click(screen.getByLabelText('75%'));
    expect(button().disabled).toBe(false);
  });
  it('확신도만 고르고 판단이 없으면 계속할 수 없다', () => {
    mount();
    fireEvent.click(screen.getByLabelText('90%'));
    expect(button().disabled).toBe(true);
  });
  it('확신도 50%여도 True 또는 False 중 하나를 골라야 한다', () => {
    const onSubmit = mount();
    fireEvent.click(screen.getByLabelText('50%'));
    expect(button().disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/^False$|^거짓$/));
    expect(button().disabled).toBe(false);
    fireEvent.click(button());
    expect(onSubmit).toHaveBeenCalledWith('false', 50);
  });
  it('질문 문구와 50%·100%의 의미 설명이 나온다', () => {
    mount();
    expect(screen.getByText('If you had to choose, is this claim true or false?')).toBeTruthy();
    expect(screen.getByText('What is the probability that your answer is correct?')).toBeTruthy();
    expect(document.body.textContent).toContain('50% = you think both answers are equally likely');
    expect(document.body.textContent).toContain('100% = you are completely sure');
  });
});
