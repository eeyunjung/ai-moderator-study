// 화면 언어(영어/한국어). 선택은 브라우저에 저장되고, 대화 메시지에는 보낸 시점의 언어가 기록된다.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Lang } from './logic';

const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: 'en', setLang: () => {} });
const initial = (): Lang => {
  const saved = localStorage.getItem('lang');
  return saved === 'ko' || saved === 'en' ? saved : navigator.language?.toLowerCase().startsWith('ko') ? 'ko' : 'en';
};

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, set] = useState<Lang>(initial);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  return <Ctx.Provider value={{ lang, setLang: (l) => { localStorage.setItem('lang', l); set(l); } }}>{children}</Ctx.Provider>;
}

export function useLang() {
  const { lang, setLang } = useContext(Ctx);
  /** L('English', '한국어') */
  const L = <T,>(en: T, ko: T): T => (lang === 'ko' ? ko : en);
  return { lang, setLang, L };
}

export function LangToggle() {
  const { lang, setLang } = useLang();
  return (
    <div className="lang" role="group" aria-label="Language / 언어">
      {(['en', 'ko'] as const).map((l) => (
        <button key={l} type="button" className={lang === l ? 'on' : ''} aria-pressed={lang === l} onClick={() => setLang(l)}>{l === 'en' ? 'English' : '한국어'}</button>
      ))}
    </div>
  );
}
