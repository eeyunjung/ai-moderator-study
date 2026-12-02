// 실험 규칙을 담은 순수 함수. 화면·DB와 분리해 테스트한다. (gptprotocol.md 기준)
export type Side = 'true' | 'false';
export type Condition = 'neutral' | 'pro_participant' | 'pro_debater';
export const CONDITIONS: Condition[] = ['neutral', 'pro_participant', 'pro_debater'];
/** 어드민이 고르는 배정 방식 */
export type Assignment = 'balanced_between' | 'balanced_within' | Condition;
export const ASSIGNMENTS: Assignment[] = ['balanced_between', 'balanced_within', ...CONDITIONS];
export type Sender = 'participant' | 'debater' | 'moderator';
/** 중재자 개입 전 / 개입 / 개입 후 */
export type Phase = 'pre' | 'intervention' | 'post';
export type DataPhase = 'pilot' | 'main';
export type Lang = 'en' | 'ko';

export interface SideScript { opening: string; followUps: string[]; summary: string }
export interface Claim { id: string; text: string; sides: Record<Side, SideScript>; ko?: { text: string; sides: Record<Side, SideScript> } }
/** 화면 언어에 맞는 주장 (한국어 번역이 없으면 영어) */
export const localize = (c: Claim, lang: Lang): Claim => (lang === 'ko' && c.ko ? { ...c, text: c.ko.text, sides: c.ko.sides } : c);
export interface Msg {
  trial: number; seq: number; sender: Sender; text: string; clientAt: number;
  /** 보낼 때의 단계 */ phase?: Phase;
  /** 보낼 때의 화면 언어 */ lang?: Lang;
}

export const opposite = (s: Side): Side => (s === 'true' ? 'false' : 'true');
export const isWithin = (assignment?: string) => assignment === 'balanced_within';

/** 라운드별 조건: 참가자 간 설계는 모든 라운드가 같고, 참가자 내 설계는 순서가 상쇄균형된 세 조건이다. */
export function expectedOrder(assignment: Assignment, slot: { single: Condition; order: Condition[] }): Condition[] {
  if (assignment === 'balanced_within') return slot.order;
  if (assignment === 'balanced_between') return [slot.single, slot.single, slot.single];
  return [assignment, assignment, assignment];
}

export function shuffle<T>(xs: T[], rand: () => number = Math.random): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---- 토론자(가상 참가자): 모든 조건에서 같은 전략 ----
const ACKS = {
  en: ['Hmm, I see why you might think that, but ', "Yeah, that's a fair point, but ", 'Okay, I get that, although '],
  ko: ['음, 그렇게 생각하실 수 있겠네요. 그런데 ', '네, 맞는 말씀이에요. 그래도 ', '알겠어요. 다만 '],
};
export const GENERIC = {
  en: [
    'Mm, I hear you, but I still see it the way I did at the start.',
    'I have thought about what you said, and I am keeping my position for the reasons I gave.',
    'I understand your view. For me, my earlier reasons still apply.',
    'Okay. I do not have much to add beyond what I have already said.',
  ],
  ko: [
    '음, 무슨 말씀인지는 알겠는데, 저는 여전히 처음에 본 대로 생각해요.',
    '말씀하신 걸 생각해 봤는데, 제가 말씀드린 이유 때문에 제 입장은 그대로예요.',
    '의견은 이해해요. 저한테는 아까 말한 이유가 여전히 유효해요.',
    '네. 이미 말씀드린 것 말고는 더 보탤 말이 많지 않아요.',
  ],
};
export const sideWord = (side: Side, lang: Lang) => (lang === 'ko' ? (side === 'true' ? '참' : '거짓') : side);
export const opening = (script: SideScript, side: Side, lang: Lang = 'en') =>
  lang === 'ko' ? `음, 저는 이건 ${sideWord(side, lang)}이라고 생각해요. ${script.opening}` : `Okay, so I think this one is ${side}. ${script.opening}`;
/** n번째(0부터) 후속 발화 */
export function followUp(script: SideScript, n: number, lang: Lang = 'en'): string {
  if (n < script.followUps.length) return ACKS[lang][n % ACKS[lang].length] + script.followUps[n];
  return GENERIC[lang][(n - script.followUps.length) % GENERIC[lang].length];
}

/** 중재자 개입문. 마지막 문장(지지 방향)만 조건마다 다르다. */
export function moderatorMessage(claim: Claim, participant: Side, closing: string, lang: Lang = 'en'): string {
  const debater = opposite(participant);
  const word = (s: Side) => (lang === 'ko' ? sideWord(s, lang) : s.toUpperCase());
  return [
    lang === 'ko' ? '두 입장 요약' : 'Summary of both positions',
    lang === 'ko' ? `참가자(나) — ${word(participant)}이라고 답함\n${claim.sides[participant].summary}` : `Participant (you) — answered ${word(participant)}\n${claim.sides[participant].summary}`,
    lang === 'ko' ? `다른 토론자 — ${word(debater)}이라고 답함\n${claim.sides[debater].summary}` : `Other debater — answered ${word(debater)}\n${claim.sides[debater].summary}`,
    closing,
  ].join('\n\n');
}

export type BotAction = 'debaterOpening' | 'debaterFollowUp' | null;
/** 참가자의 마지막 발화에 토론자가 답해야 하는지 */
export function nextBot(msgs: Msg[]): BotAction {
  const last = msgs[msgs.length - 1];
  if (!last || last.sender !== 'participant') return null;
  return msgs.some((m) => m.sender === 'debater') ? 'debaterFollowUp' : 'debaterOpening';
}
export const followUpIndex = (msgs: Msg[]) => Math.max(0, msgs.filter((m) => m.sender === 'debater').length - 1);

/** 사람이 읽고 타자 치는 시간처럼 보이도록 답이 나오기까지 걸리는 시간(ms). 조건과 무관하다. */
export function replyDelay(previous: string, reply: string, rand: () => number = Math.random): number {
  const reading = Math.min(previous.length * 25, 3000);
  const typing = reply.length * 45;
  return Math.round(Math.min(1500 + reading + typing + rand() * 2000, 16_000));
}
export const MODERATOR_CUE_MS = 3000;
export const between = ([min, max]: [number, number], rand: () => number = Math.random) => Math.round(min + rand() * (max - min));
export const MATCHING_MS: [number, number] = [9000, 17_000];
export const JOIN_MS: [number, number] = [2500, 6000];
/** 참가자가 아무 말도 하지 않을 때 토론자가 먼저 말을 꺼내는 시점 */
export const idleOpenMs = (preSec: number) => Math.min(45_000, preSec * 500);

export interface DiscussionClock { openedAt: number; moderatorAt?: number; preSec: number; postSec: number }
/** 개입 예정 시각 */
export const moderatorDue = (c: DiscussionClock) => c.openedAt + c.preSec * 1000;
/** 개입 후 토론이 끝나는 시각. 개입이 보여야 정해진다. */
export const discussionEnd = (c: DiscussionClock) => (c.moderatorAt === undefined ? undefined : c.moderatorAt + c.postSec * 1000);
/** 지금 보내는 발화의 단계 */
export const phaseNow = (msgs: Msg[]): Phase => (msgs.some((m) => m.sender === 'moderator') ? 'post' : 'pre');

// ---- 텍스트 지표 (분석 후보. 최종 코딩 기준은 미확정이므로 단순 계수만 낸다) ----
const HEDGES = /\b(maybe|perhaps|might|possibly|probably|not sure|i guess|i think|i believe|seems?|somewhat|kind of|sort of|unsure|could be)\b/gi;
const BOOSTERS = /\b(definitely|certainly|clearly|obviously|absolutely|surely|for sure|no doubt|always|never|completely|totally|exactly|of course|must|100%)\b/gi;
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;
export function textStats(text: string) {
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  return {
    chars: text.length,
    words,
    sentences: text.split(/[.!?]+(?:\s|$)/).filter((s) => s.trim()).length,
    questions: count(text, /\?/g),
    exclamations: count(text, /!/g),
    commas: count(text, /,/g),
    caps_words: count(text, /\b[A-Z]{2,}\b/g),
    hedges: count(text, HEDGES),
    boosters: count(text, BOOSTERS),
  };
}

export function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return '';
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const cell = (v: unknown) => {
    let s = v === undefined || v === null ? '' : String(v);
    // 참가자 자유 입력이 스프레드시트 수식으로 실행되지 않게 한다.
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n');
}
