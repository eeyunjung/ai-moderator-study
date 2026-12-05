// 어드민 번역 보기 (한국어 → 영어).
// 브라우저(Chrome 138+)에 내장된 기기 안 번역기(Translator API)만 쓴다: 무료이고, 대화 내용이 외부 서버로 나가지 않는다.
// 지원하지 않는 브라우저에서는 토글이 꺼진 채로 이유를 보여 주고 원문을 그대로 둔다.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

type TranslatorT = { translate(t: string): Promise<string> };
type TranslatorStatic = { availability(o: { sourceLanguage: string; targetLanguage: string }): Promise<string>; create(o: { sourceLanguage: string; targetLanguage: string; monitor?: (m: EventTarget) => void }): Promise<TranslatorT> };
const api = () => (globalThis as unknown as { Translator?: TranslatorStatic }).Translator;
export const translatorSupported = () => !!api();

const hasHangul = (t: string) => /[가-힣]/.test(t);
let instance: Promise<TranslatorT> | null = null;
const cache = new Map<string, string>();

async function getTranslator(onProgress?: (p: number) => void) {
  const T = api(); if (!T) throw new Error('unsupported');
  const o = { sourceLanguage: 'ko', targetLanguage: 'en' };
  const a = await T.availability(o);
  if (a === 'unavailable') throw new Error('unavailable');
  instance ??= T.create({ ...o, monitor: (m) => m.addEventListener('downloadprogress', (e) => onProgress?.((e as Event & { loaded?: number }).loaded ?? 0)) });
  return instance;
}

export async function toEnglish(text: string): Promise<string> {
  if (!hasHangul(text)) return text;
  const hit = cache.get(text); if (hit !== undefined) return hit;
  const out = await (await getTranslator()).translate(text);
  cache.set(text, out); return out;
}

const Ctx = createContext(false);

/** 토글 + 번역 켜짐 상태 제공. 사용자가 켜는 클릭이 있어야 모델을 내려받을 수 있다. */
export function TranslateProvider({ children }: { children: ReactNode }) {
  const [on, setOn] = useState(false);
  const [status, setStatus] = useState('');
  const toggle = async (v: boolean) => {
    if (!v) { setOn(false); setStatus(''); return; }
    if (!translatorSupported()) { setStatus('이 브라우저는 내장 번역을 지원하지 않습니다. 최신 Chrome(138 이상, 데스크톱)에서 열어 주세요.'); return; }
    try { setStatus('번역 모델 준비 중… (처음 한 번은 내려받느라 시간이 걸릴 수 있습니다)'); await getTranslator((p) => setStatus(`번역 모델 내려받는 중 ${Math.round(p * 100)}%`)); setOn(true); setStatus('영어로 번역해서 보는 중 (기계번역, 기기 안에서 처리됨)'); }
    catch { setStatus('번역을 사용할 수 없습니다(이 언어쌍이 지원되지 않거나 모델을 받을 수 없음). 원문을 그대로 보여 줍니다.'); }
  };
  return (
    <Ctx.Provider value={on}>
      <div className="notice" role="note" style={{ margin: '8px 0' }}>
        <label><input type="checkbox" checked={on} onChange={(e) => void toggle(e.target.checked)} /> 영어로 번역해서 보기 (EN)</label>
        {status && <div className="muted" style={{ marginTop: 4 }}>{status}</div>}
      </div>
      {children}
    </Ctx.Provider>
  );
}

/** 번역이 켜져 있으면 영어로, 아니면 원문을 보여 준다. 번역 중에는 원문을 먼저 보여 준다. */
export function Tx({ text }: { text: string }) {
  const on = useContext(Ctx);
  const [out, setOut] = useState<string | null>(null);
  useEffect(() => {
    let alive = true; setOut(null);
    if (on) void toEnglish(text).then((t) => alive && setOut(t)).catch(() => alive && setOut(null));
    return () => { alive = false; };
  }, [on, text]);
  return <>{on && out !== null ? out : text}</>;
}
