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
    for (const label of ['name (will be anonymized)', 'ai usage for opinion reasoning', 'ai usage for discussion']) expect(screen.getByLabelText(label)).toBeTruthy();
  });
  it('모든 문항에 답해야 계속할 수 있고, 답이 그대로 전달된다', () => {
    const submit = mount();
    expect(button().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('name (will be anonymized)'), { target: { value: ' Jane Doe ' } });
    choose('Age', '27'); choose('Gender', 'woman'); choose('Highest education', 'bachelor'); choose('Field of study or work', 'stem');
    choose('ai usage for opinion reasoning', 'sometimes');
    expect(button().disabled).toBe(true); // 아직 한 문항 남음
    choose('ai usage for discussion', 'often'); fireEvent.click(document.querySelectorAll('fieldset.scale input')[3]);
    expect(button().disabled).toBe(false);
    fireEvent.click(button());
    expect(submit).toHaveBeenCalledWith({ name: 'Jane Doe', age: 27, gender: 'woman', education: 'bachelor', field: 'stem', aiOpinionReasoning: 'sometimes', aiDiscussion: 'often', languageComfort: 4 });
  });
  it('이름이 비어 있으면 계속할 수 없다', () => {
    mount();
    choose('Age', '27'); choose('Gender', 'woman'); choose('Highest education', 'bachelor'); choose('Field of study or work', 'stem');
    choose('ai usage for opinion reasoning', 'often'); choose('ai usage for discussion', 'often'); fireEvent.click(document.querySelectorAll('fieldset.scale input')[3]);
    expect(button().disabled).toBe(true);
  });
});
