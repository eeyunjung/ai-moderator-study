// 공통 화면 부품
import { clock } from './clock';
import { useId, useState, type ReactNode } from 'react';
import { useLang } from '../lang';

export function Card({ children, wide, tone }: { children: ReactNode; wide?: boolean; tone?: 'private' | 'shared' }) {
  return <section className={`card ${wide ? 'wide' : ''} ${tone ?? ''}`}>{children}</section>;
}

const PATHS = {
  check: 'M5 12.5l4.5 4.5L19 7.5',
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21',
  speaker: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11',
  arrow: 'M4 12h15M13 6l6 6-6 6',
  open: 'M7 17L17 7M8.5 7H17v8.5',
};
export function Icon({ name }: { name: keyof typeof PATHS }) {
  return <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={PATHS[name]} /></svg>;
}

export function Bullets({ items }: { items: ReactNode[] }) {
  return <ul className="bullets">{items.map((t, i) => <li key={i}><span className="tick"><Icon name="check" /></span><div>{t}</div></li>)}</ul>;
}

/** 중복 클릭을 막고, 저장 실패를 화면에 알려 주는 버튼 */
export function Button({ onClick, disabled, children, secondary }: { onClick: () => unknown; disabled?: boolean; children: ReactNode; secondary?: boolean }) {
  const { L } = useLang();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  return (
    <>
      <button
        type="button"
        className={secondary ? 'secondary' : ''}
        disabled={disabled || busy}
        onClick={async () => {
          setBusy(true);
          setError(false);
          try { await onClick(); } catch (e) { console.error(e); setError(true); } finally { setBusy(false); }
        }}
      >
        {busy ? L('Saving…', '저장 중…') : children}
      </button>
      {error && <p className="error" role="alert">{L('Your response could not be saved. Check your connection and try again.', '저장하지 못했습니다. 연결을 확인하고 다시 시도해 주세요.')}</p>}
    </>
  );
}

export function Choices<T extends string>({ label, options, value, onChange }: { label: string; options: [T, string][]; value: T | null; onChange: (v: T) => void }) {
  const name = useId();
  return (
    <fieldset className="choices">
      <legend>{label}</legend>
      {options.map(([v, text]) => (
        <label key={v} className={value === v ? 'on' : ''}>
          <input type="radio" name={name} checked={value === v} onChange={() => { clock.touch(); onChange(v); }} />
          {text}
        </label>
      ))}
    </fieldset>
  );
}

export function Scale({ label, value, onChange, low, high }: { label: string; value?: number; onChange: (v: number) => void; low?: string; high?: string }) {
  const name = useId();
  const { L } = useLang();
  low ??= L('Strongly disagree', '전혀 동의하지 않는다');
  high ??= L('Strongly agree', '매우 동의한다');
  return (
    <fieldset className="scale">
      <legend>{label}</legend>
      <div className="points">
        {[1, 2, 3, 4, 5, 6, 7].map((n) => (
          <label key={n} className={value === n ? 'on' : ''}>
            <input type="radio" name={name} checked={value === n} onChange={() => { clock.touch(); onChange(n); }} />
            {n}
          </label>
        ))}
      </div>
      <div className="anchors"><span>1 = {low}</span><span>7 = {high}</span></div>
    </fieldset>
  );
}

/** 확신도: 자신의 답이 정답일 확률(%). 0–100을 5% 단위로 드래그해서 정한다. 한 번 조작해야 응답으로 인정된다. */
export const CONFIDENCE_MIN = 0;
export const CONFIDENCE_MAX = 100;
export function ConfidencePicker({ value, onChange }: { value?: number; onChange: (v: number) => void }) {
  const { L } = useLang();
  const id = useId();
  const touched = value !== undefined;
  const shown = value ?? 50;
  const read = (e: { currentTarget: HTMLInputElement }) => { const v = Number(e.currentTarget.value); if (v !== value) clock.touch(); onChange(v); };
  return (
    <fieldset className="confidence">
      <legend id={`${id}-l`}>{L('What is the probability that your answer is correct?', '자신의 답변이 정답일 확률은 몇 퍼센트라고 생각하시나요?')}</legend>
      <ul className="muted confidence-guide">
        <li>{L('100%: you are completely sure your answer is correct', '100%: 내 답변이 정답이라고 완전히 확신함')}</li>
        <li>{L('50%: you are half-and-half, a moderate level of confidence', '50%: 반신반의함, 보통 수준의 확신')}</li>
        <li>{L('0%: you are completely guessing', '0%: 완전히 추측함')}</li>
      </ul>
      <div className={`slider ${touched ? 'touched' : ''}`}>
        <output className="slider-value" htmlFor={id}>{touched ? `${shown}%` : L('Drag to choose', '드래그해서 선택')}</output>
        <input
          id={id} type="range" min={CONFIDENCE_MIN} max={CONFIDENCE_MAX} step={5} value={shown} aria-labelledby={`${id}-l`}
          aria-valuetext={touched ? `${shown}%` : undefined}
          style={{ ['--fill' as string]: `${((shown - CONFIDENCE_MIN) / (CONFIDENCE_MAX - CONFIDENCE_MIN)) * 100}%` }}
          onChange={read} onPointerUp={read} onKeyUp={read} onClick={read}
        />
        <div className="slider-ends"><span>{CONFIDENCE_MIN}%</span><span>{CONFIDENCE_MAX}%</span></div>
      </div>
    </fieldset>
  );
}

/** 비공개/공개 표시 */
export function Pill({ kind }: { kind: 'private' | 'public' }) {
  const { L } = useLang();
  return kind === 'private'
    ? <span className="visibility private">🔒 {L('Private: only the research team sees this', '비공개: 연구팀만 볼 수 있어요')}</span>
    : <span className="visibility public">👥 {L('Public: shared with the other debater', '공개: 다른 참가자에게 공개돼요')}</span>;
}
