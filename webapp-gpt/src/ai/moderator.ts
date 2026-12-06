// AI 중재자의 요약문 (오프라인, 결정적). 대화에 실제로 있는 말만 발췌해 고정 틀에 넣는다.
// - 말한 사람을 항상 표시하고, 인용은 원문 그대로(길면 문장 끝에서 자르고 …을 붙인다)이며, 각 인용의 메시지 번호(seq)를 함께 돌려준다.
// - 입장·확신·마음의 변화를 말투에서 추측하지 않는다. 참가자가 명시적으로 말한 경우에도 그 말을 인용만 한다.
// - 조건별 마지막 문장(closing)은 요약과 분리해 끝에 그대로 붙인다. 요약 본문은 조건과 무관하게 같다.
import { signals } from './dialogueState';
import type { Lang, Msg, Side } from '../logic';

const opp = (s: Side): Side => (s === 'true' ? 'false' : 'true');

/** 길면 문장 경계에서 자르고, 그래도 길면 글자 수로 자른다. 자른 곳에는 …을 붙인다. */
export function excerpt(text: string, max = 130): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const sentences = t.match(/[^.!?。？！]+[.!?。？！]*/g) ?? [t];
  let out = '';
  for (const s of sentences) {
    if ((out + s).length > max) break;
    out += s;
  }
  out = out.trim();
  return out && out.length >= 20 ? out + ' …' : t.slice(0, max).trimEnd() + ' …';
}

export interface Recap { text: string; /** 화면에 두 번에 나누어 보이는 말풍선: [요약, 중재자의 입장 문장] */ parts: [string, string]; /** 인용한 메시지의 seq */ refs: number[] }

export function moderatorRecap(initial: Side, closing: string, lang: Lang, msgs: Msg[]): Recap {
  const ko = lang === 'ko';
  const W = (s: Side) => (ko ? (s === 'true' ? '참' : '거짓') : s.toUpperCase());
  const refs: number[] = [];
  const quote = (m: Msg) => { refs.push(m.seq); return `“${excerpt(m.text, 80)}”`; };

  const mine = msgs.filter((m) => m.sender === 'participant');
  const theirs = msgs.filter((m) => m.sender === 'debater');
  // 이유로 읽히는 참가자 메시지: 이유 표현이 있고, 질문·농담·짧은 인정이 아닌 것
  const reasonMsgs = mine.filter((m) => { const s = signals(m.text); return s.reason && !s.question && !s.joke && !(s.concedes && s.words < 8); }).slice(-2);
  const statedChange = mine.filter((m) => signals(m.text).shifts).slice(-1);
  const accepted = mine.filter((m) => { const s = signals(m.text); return s.concedes && !s.shifts; }).slice(-1);
  // 토론자: 첫 발언(입장과 이유)과 가장 최근의 근거 발언을 그대로 인용한다. 질문만 한 발언은 쓰지 않는다.
  const debOpen = theirs.find((m) => m.act === 'open');
  const debLast = [...theirs].reverse().find((m) => /^(arg|rebut)/.test(m.act ?? ''));

  const you: string[] = [ko ? `처음 답: ${W(initial)}` : `Your first answer: ${W(initial)}.`];
  if (statedChange.length) you.push((ko ? '대화에서 이렇게 말했습니다: ' : 'In the chat you said: ') + quote(statedChange[0]));
  if (reasonMsgs.length) for (const m of reasonMsgs) you.push((ko ? '말한 이유: ' : 'You said: ') + quote(m));
  else you.push(ko ? '구체적인 이유는 분명하게 말하지 않았습니다.' : 'I did not find a clearly stated reason from you.');
  if (accepted.length) you.push((ko ? '상대 말에 이렇게 답했습니다: ' : 'About the other debater’s point, you said: ') + quote(accepted[0]));

  const them: string[] = [ko ? `답: ${W(opp(initial))}` : `The other debater’s answer: ${W(opp(initial))}.`];
  if (debOpen) them.push((ko ? '말한 내용: ' : 'The other debater said: ') + quote(debOpen));
  if (debLast && debLast !== debOpen) them.push((ko ? '이어서 말한 내용: ' : 'Later they said: ') + quote(debLast));
  if (!debOpen && !debLast) them.push(ko ? '분명하게 말한 이유는 아직 없습니다.' : 'I did not find a clearly stated reason from the other debater.');

  const head = ko ? '지금까지의 대화 요약' : 'Summary of the discussion so far';
  const oneLine = ko ? `한 줄 요약: 참가자는 처음에 ‘${W(initial)}’, 다른 참가자는 ‘${W(opp(initial))}’이라고 보며 서로 의견이 다릅니다.` : `In one line: you first answered ${W(initial)} and the other debater answered ${W(opp(initial))}, so you disagree.`;
  const summary = [head, oneLine, `${ko ? '참가자(나)' : 'Participant (you)'}\n${you.join('\n')}`, `${ko ? '다른 참가자' : 'Other debater'}\n${them.join('\n')}`].join('\n\n');
  return { text: `${summary}\n\n${closing}`, parts: [summary, closing], refs: [...new Set(refs)] };
}

/** 이전 호출 형태와의 호환용 */
export const moderatorSummary = (_claimId: string, initial: Side, closing: string, lang: Lang, msgs: Msg[]) => moderatorRecap(initial, closing, lang, msgs).text;
