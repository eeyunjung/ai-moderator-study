// 어드민 화면 전체를 "일시적으로" 영어로 보는 토글 (한국어 → 영어).
// 브라우저(Chrome 138+)에 내장된 기기 안 번역기(Translator API)만 쓴다: 무료이고, 데이터가 외부 서버로 나가지 않는다.
// 화면의 글자만 바꾸고(DB·내보내기 파일은 그대로), 끄면 원문으로 돌아온다. 새로고침해도 원문으로 시작한다.
import { useEffect, useRef, useState } from 'react';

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
  if ((await T.availability(o)) === 'unavailable') throw new Error('unavailable');
  instance ??= T.create({ ...o, monitor: (m) => m.addEventListener('downloadprogress', (e) => onProgress?.((e as Event & { loaded?: number }).loaded ?? 0)) });
  return instance;
}

export async function toEnglish(text: string): Promise<string> {
  if (!hasHangul(text)) return text;
  const hit = cache.get(text); if (hit !== undefined) return hit;
  const out = await (await getTranslator()).translate(text);
  cache.set(text, out); return out;
}

const SKIP = 'script,style,textarea,input,[data-no-translate]';

/** 화면의 한국어 글자(텍스트 노드)를 영어로 바꾸고, 원문을 기억해 둔다. 리액트가 다시 그리면 새 글자를 다시 번역한다. */
function useDomTranslation(on: boolean) {
  const orig = useRef(new Map<Text, string>());   // 노드 → 원문
  const shown = useRef(new Map<Text, string>());  // 노드 → 우리가 넣은 번역문
  useEffect(() => {
    if (!on) return;
    let alive = true; let timer: ReturnType<typeof setTimeout> | undefined;
    const run = () => {
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const nodes: Text[] = [];
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        const t = n as Text; const v = t.nodeValue ?? '';
        if (!hasHangul(v) || shown.current.get(t) === v || t.parentElement?.closest(SKIP)) continue;
        nodes.push(t);
      }
      for (const t of nodes) {
        const v = t.nodeValue ?? ''; const core = v.trim();
        void toEnglish(core).then((en) => {
          if (!alive || t.nodeValue !== v) return;
          const next = v.replace(core, en);
          orig.current.set(t, v); shown.current.set(t, next); t.nodeValue = next;
        }).catch(() => undefined);
      }
    };
    run();
    const mo = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(run, 150); });
    mo.observe(document.body, { childList: true, characterData: true, subtree: true });
    const o = orig.current; const sh = shown.current;
    return () => {
      alive = false; clearTimeout(timer); mo.disconnect();
      for (const [t, v] of o) if (t.nodeValue === sh.get(t)) t.nodeValue = v; // 원문으로 복원
      o.clear(); sh.clear();
    };
  }, [on]);
}

/** 어드민 상단 토글 */
export function TranslateToggle() {
  const [on, setOn] = useState(false);
  const [status, setStatus] = useState('');
  useDomTranslation(on);
  const toggle = async (v: boolean) => {
    if (!v) { setOn(false); setStatus(''); return; }
    if (!translatorSupported()) { setStatus('이 브라우저는 내장 번역을 지원하지 않습니다 (최신 Chrome 138+ 데스크톱 필요)'); return; }
    try {
      setStatus('번역 모델 준비 중…');
      await getTranslator((p) => setStatus(`번역 모델 내려받는 중 ${Math.round(p * 100)}%`));
      setOn(true); setStatus('Translating to English (machine translation, on this device)');
    } catch { setStatus('번역을 사용할 수 없습니다 (지원되지 않는 언어쌍이거나 모델을 받을 수 없음)'); }
  };
  return (
    <span data-no-translate className="tx-toggle">
      <button type="button" role="switch" aria-checked={on} className={`switch ${on ? 'on' : ''}`} onClick={() => void toggle(!on)}>
        <i className="knob" /><span>Translate all in English</span>
      </button>
      {status && <small>{status}</small>}
    </span>
  );
}
