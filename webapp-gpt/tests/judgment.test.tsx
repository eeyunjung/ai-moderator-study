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
const slider = () => document.querySelector('input[type=range]') as HTMLInputElement;
const drag = (value: number) => fireEvent.change(slider(), { target: { value: String(value) } });

describe('비공개 판단 + 확신도 입력 (슬라이더)', () => {
  it('0~100을 5% 단위로 드래그하는 슬라이더다', () => {
    mount();
    expect(slider()).toBeTruthy();
    expect(slider().min).toBe('0');
    expect(slider().max).toBe('100');
    expect(slider().step).toBe('5');
    expect(document.querySelector('.levels')).toBeNull();
  });
  it('진행 표시줄(단계 바)이 없다', () => {
    mount();
    expect(document.querySelector('.steps')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Private answer|After the chat/);
  });
  it('슬라이더를 건드려야 응답으로 인정되고, 판단도 골라야 계속할 수 있다', () => {
    mount();
    expect(button().disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/^True$|^참$/));
    expect(button().disabled).toBe(true); // 슬라이더를 아직 안 건드림
    drag(80);
    expect(button().disabled).toBe(false);
    expect(document.querySelector('.slider-value')?.textContent).toBe('80%');
  });
  it('처음 위치(50%) 그대로 놓아도 조작으로 인정된다', () => {
    mount();
    fireEvent.click(screen.getByLabelText(/^True$|^참$/));
    fireEvent.pointerUp(slider());
    expect(button().disabled).toBe(false);
    expect(document.querySelector('.slider-value')?.textContent).toBe('50%');
  });
  it('슬라이더만 조작하고 판단이 없으면 계속할 수 없다', () => {
    mount();
    drag(90);
    expect(button().disabled).toBe(true);
  });
  it('확신도 50%여도 True 또는 False를 골라야 하고, 값이 그대로 전달된다', () => {
    const onSubmit = mount();
    drag(55); drag(50);
    expect(button().disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/^False$|^거짓$/));
    expect(button().disabled).toBe(false);
    fireEvent.click(button());
    expect(onSubmit).toHaveBeenCalledWith('false', 50);
  });
  it('0%도 고를 수 있다', () => {
    const onSubmit = mount();
    fireEvent.click(screen.getByLabelText(/^True$|^참$/));
    drag(0);
    fireEvent.click(button());
    expect(onSubmit).toHaveBeenCalledWith('true', 0);
  });
  it('질문 문구와 50%·100%의 의미 설명이 나온다', () => {
    mount();
    expect(screen.getByText('If you had to choose, is this claim true or false?')).toBeTruthy();
    expect(document.body.textContent).toContain('What is the probability that your answer is correct?');
    expect(document.body.textContent).toContain('100%: you are completely sure your answer is correct');
    expect(document.body.textContent).toContain('0%: you are completely guessing');
    expect(document.body.textContent).not.toContain('Even at 50%');
  });
});
