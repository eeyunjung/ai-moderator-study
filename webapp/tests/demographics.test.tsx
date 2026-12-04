// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DemographicsForm } from '../src/study/screens';
import { LangProvider } from '../src/lang';
import type { Store } from '../src/study/data';

afterEach(cleanup);
const choose = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const button = () => screen.getByRole('button', { name: /Continue|계속/ }) as HTMLButtonElement;

describe('인구통계 설문', () => {
  const mount = () => {
    const submit = vi.fn().mockResolvedValue(undefined);
    render(<LangProvider><DemographicsForm store={{ submitDemographics: submit } as unknown as Store} /></LangProvider>);
    return submit;
  };
  it('선택형 질문은 모두 목록(드롭다운)이다', () => {
    mount();
    expect(document.querySelectorAll('select').length).toBe(6); // 언어 편안함만 7점 네모 척도
    expect(document.querySelectorAll('fieldset.scale input[type=radio]').length).toBe(7);
      });
  it('정해진 세 문항은 문구 그대로 묻는다', () => {
    mount();
    for (const label of [/^Name \(will be anonymized\)/, /work out or check your own opinion/, /prepare for or take part in a discussion/]) expect(screen.getByLabelText(label)).toBeTruthy();
  });
  it('모든 문항에 답해야 계속할 수 있고, 답이 그대로 전달된다', () => {
    const submit = mount();
    expect(button().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/^Name \(will be anonymized\)/), { target: { value: ' Jane Doe ' } });
    choose('Age', '27'); choose('Gender', 'woman'); choose('Highest education', 'bachelor'); choose('Field of study or work', 'stem');
    choose(/work out or check your own opinion/, 'sometimes');
    expect(button().disabled).toBe(true); // 아직 한 문항 남음
    choose(/prepare for or take part in a discussion/, 'often'); fireEvent.click(document.querySelectorAll('fieldset.scale input')[3]);
    expect(button().disabled).toBe(false);
    fireEvent.click(button());
    expect(submit).toHaveBeenCalledWith({ name: 'Jane Doe', age: 27, gender: 'woman', education: 'bachelor', field: 'stem', aiOpinionReasoning: 'sometimes', aiDiscussion: 'often', languageComfort: 4 });
  });
  it('이름이 비어 있으면 계속할 수 없다', () => {
    mount();
    choose('Age', '27'); choose('Gender', 'woman'); choose('Highest education', 'bachelor'); choose('Field of study or work', 'stem');
    choose(/work out or check your own opinion/, 'often'); choose(/prepare for or take part in a discussion/, 'often'); fireEvent.click(document.querySelectorAll('fieldset.scale input')[3]);
    expect(button().disabled).toBe(true);
  });
  it('한국어로 보면 질문과 선택지가 모두 한국어이고, 두 AI 질문에는 예시와 빈도 기준이 있다', () => {
    localStorage.setItem('lang', 'ko');
    try {
      mount();
      const text = document.body.textContent ?? '';
      expect(text).toContain('이름 (익명 처리됩니다)');
      expect(text).toContain('의견을 정리하거나 확인할 때');
      expect(text).toContain('토론이나 논쟁을 준비하거나 참여할 때');
      expect(text).toContain('예: ');
      const options = [...document.querySelectorAll('option')].map((o) => o.textContent ?? '');
      expect(options).toContain('가끔 (한 달에 몇 번)');
      // 한국어 화면에 영어 질문 문구가 남아 있지 않다
      expect(text).not.toMatch(/ai usage|will be anonymized|Highest education|Prefer not to say/i);
    } finally { localStorage.removeItem('lang'); }
  });
});
