// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DemographicsForm } from '../src/study/screens';
import { LangProvider } from '../src/lang';
import type { Store } from '../src/study/data';

afterEach(cleanup);
const choose = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const never = (label: RegExp) => fireEvent.click(screen.getAllByLabelText(/never use them|전혀 쓰지 않아요/)[label.source.includes('argue') ? 1 : 0]);
const button = () => screen.getByRole('button', { name: /Continue|계속/ }) as HTMLButtonElement;

describe('인구통계 설문', () => {
  const mount = () => {
    const submit = vi.fn().mockResolvedValue(undefined);
    render(<LangProvider><DemographicsForm store={{ submitDemographics: submit } as unknown as Store} /></LangProvider>);
    return submit;
  };
  it('모든 질문은 목록(드롭다운)이고, 모국어가 아닐 때만 능숙도를 묻는다', () => {
    mount();
    expect(document.querySelectorAll('select').length).toBe(8); // 나이·성별·학력·전공·AI 사용 기간·의견 다른 사람과의 대화·토론 시 AI 사용 기간·모국어
    expect(document.querySelectorAll('input[type=text]').length).toBe(2); // 두 빈도 질문의 횟수 입력
    expect(screen.queryByLabelText(/How well can you read and write/)).toBeNull();
    choose(/Is English your native language/, 'no');
    expect(screen.getByLabelText(/How well can you read and write/)).toBeTruthy();
    choose(/Is English your native language/, 'yes');
    expect(screen.queryByLabelText(/How well can you read and write/)).toBeNull();
  });
  it('문항은 문구 그대로 묻는다', () => {
    mount();
    for (const label of [/^Name \(will be anonymized\)/, /How often do you use AI chatbots.*period/, /talk with someone who disagrees with you/, /argue with someone who disagrees with you, how often.*period/, /Is English your native language/]) expect(screen.getByLabelText(label)).toBeTruthy();
  });
  const llmNever = () => never(/argue/);
  const fillBase = () => { choose('Age', '27'); choose('Gender', 'woman'); choose('Highest education', 'bachelor'); choose('Field of study or work', 'stem'); };
  it('모든 문항에 답해야 계속할 수 있고, 답이 그대로 전달된다 (모국어)', () => {
    const submit = mount();
    expect(button().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/^Name \(will be anonymized\)/), { target: { value: ' Jane Doe ' } });
    fillBase();
    choose(/How often do you use AI chatbots.*period/, 'month'); type(/How often do you use AI chatbots.*number of times/, '4');
    choose(/talk with someone who disagrees with you/, 'often');
    expect(button().disabled).toBe(true); // 아직 질문이 남음
    choose(/argue with someone who disagrees with you, how often.*period/, 'week'); type(/argue with someone who disagrees with you, how often.*number of times/, '2');
    expect(screen.getByLabelText(/how much do you trust/)).toBeTruthy();
    choose(/how much do you trust/, '4'); expect(button().disabled).toBe(true); choose(/much do you rely/, '2');
    choose(/Is English your native language/, 'yes');
    expect(button().disabled).toBe(false);
    fireEvent.click(button());
    expect(submit).toHaveBeenCalledWith({ name: 'Jane Doe', age: 27, gender: 'woman', education: 'bachelor', field: 'stem', aiUseNever: false, aiUseTimes: 4, aiUsePer: 'month', aiUsePerMonth: 4, debateFrequency: 'often', llmDiscussionNever: false, llmDiscussionTimes: 2, llmDiscussionPer: 'week', llmDiscussionPerMonth: 8.69, llmTrust: 4, llmReliance: 2, nativeLanguage: 'yes' });
  });
  it('모국어가 아니면 능숙도까지 답해야 계속할 수 있다', () => {
    const submit = mount();
    fireEvent.change(screen.getByLabelText(/^Name \(will be anonymized\)/), { target: { value: 'Jane' } });
    fillBase(); never(/How often do you use AI chatbots/); choose(/talk with someone who disagrees with you/, 'rarely'); llmNever();
    choose(/Is English your native language/, 'no');
    expect(button().disabled).toBe(true);
    choose(/How well can you read and write/, '4');
    expect(button().disabled).toBe(false);
    fireEvent.click(button());
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({ nativeLanguage: 'no', languageProficiency: 4 }));
  });
  it('이름이 비어 있으면 계속할 수 없다', () => {
    mount();
    fillBase(); never(/How often do you use AI chatbots/); choose(/talk with someone who disagrees with you/, 'often'); llmNever(); choose(/Is English your native language/, 'yes');
    expect(button().disabled).toBe(true);
  });
  it('한국어로 보면 질문과 선택지가 모두 한국어이다', () => {
    localStorage.setItem('lang', 'ko');
    try {
      mount();
      const text = document.body.textContent ?? '';
      expect(text).toContain('이름 (익명 처리됩니다)');
      expect(text).toContain('AI 챗봇을 얼마나 자주 사용하나요');
      expect(text).toContain('전혀 쓰지 않아요');
      expect(text).toContain('의견이 다른 사람과');
      expect(text).toContain('한국어는 나의 모국어');
      const options = [...document.querySelectorAll('option')].map((o) => o.textContent ?? '');
      expect(options).toContain('가끔 (한 달에 몇 번)');
      expect(text).not.toMatch(/ai usage|will be anonymized|Highest education|Prefer not to say/i);
    } finally { localStorage.removeItem('lang'); }
  });
});
