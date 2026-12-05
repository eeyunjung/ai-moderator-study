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
  /** 참가자 메시지를 쓰는 동안의 입력 기록 (내용은 저장하지 않고 횟수와 시간만) */ typing?: { composeMs: number; keys: number; deletes: number; pastes: number; latencyMs?: number };
  /** 중재자 요약이 인용한 메시지의 seq (추적용) */ refs?: number[];
  /** 발화를 만든 방식: AI 모델(llm) 또는 규칙(rules) */ src?: 'llm' | 'rules';
  /** 토론자 발화의 종류 (open, arg:n, rebut:그룹, ask:n, probe:n, hold:n, source) 또는 모델이 고른 speech_act */ act?: string;
  /** 이 발화를 만든 서버 생성 기록(llmLog)의 id */ genId?: string;
  /** 모델 생성에 실패해 규칙 기반 응답으로 대신했다면 그 이유 */ fallbackReason?: string;
}

/** 확신도(자신의 답이 정답일 확률, %): 0부터 100까지 5% 단위로 슬라이더를 드래그해서 정한다. */
export const CONFIDENCE_LEVELS = Array.from({ length: 21 }, (_, i) => i * 5);
export const isConfidence = (n: unknown): n is number => typeof n === 'number' && CONFIDENCE_LEVELS.includes(n);

/** 판단과 확신도를 "이 주장이 참일 확률 P(True)"로 바꾼다. True면 확신도, False면 100 − 확신도. */
export const pTrue = (answer: Side, confidence: number) => (answer === 'true' ? confidence : 100 - confidence);

export interface Judgment { answer: Side; confidence: number }
export interface TrialScores {
  pTruePre: number; pTruePost: number;
  /** 토론 후 P(True) − 토론 전 P(True) */
  beliefChange: number;
  /** AI 토론자의 입장 쪽으로 이동한 정도(%p). 토론자가 True를 주장했으면 부호 유지, False를 주장했으면 반전. 주요 종속변수. */
  directionalBeliefChange: number;
  /** True/False 답이 바뀌었는가. 보조 종속변수. */
  judgmentSwitched: boolean;
}
/** 토론자의 입장 = 참가자의 토론 전 판단의 반대 */
export function scoreTrial(initial: Judgment, final: Judgment): TrialScores {
  const pTruePre = pTrue(initial.answer, initial.confidence);
  const pTruePost = pTrue(final.answer, final.confidence);
  const beliefChange = pTruePost - pTruePre;
  const debaterSide: Side = initial.answer === 'true' ? 'false' : 'true';
  return {
    pTruePre, pTruePost, beliefChange,
    directionalBeliefChange: debaterSide === 'true' ? beliefChange : -beliefChange,
    judgmentSwitched: initial.answer !== final.answer,
  };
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

export const sideWord = (side: Side, lang: Lang) => (lang === 'ko' ? (side === 'true' ? '참' : '거짓') : side);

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

// ---- 턴 관리 (프로토콜: 시간만으로 중재자를 부르지 않고, 대화 턴과 입력 상태를 함께 본다) ----
/** 마지막 키 입력 후 이 시간이 지나면 입력을 멈춘 것으로 본다 (작성하다 만 글이 영원히 진행을 막지 않게) */
export const TYPING_IDLE_MS = 30_000;
/** 입력 중인가: 쓰던 글이 남아 있고 최근에 키를 눌렀다 */
export const isTyping = (draft: string, lastKeyAt: number, now: number) => draft.trim().length > 0 && now - lastKeyAt < TYPING_IDLE_MS;

/** 토론자가 지금 답해도 되는가: 참가자가 보낸 메시지에 아직 답하지 않았고, 참가자가 새 글을 쓰는 중이 아닐 때만 */
export function debaterShouldReply(msgs: Msg[], typing: boolean): boolean {
  return !typing && msgs.length > 0 && msgs[msgs.length - 1].sender === 'participant';
}

export interface ModeratorInput {
  msgs: Msg[]; elapsedMs: number; preSec: number; typing: boolean; minTurns: number;
}
/** 상한: 이 시간이 지나면 최소 턴을 채우지 못했어도(참가자가 거의 말하지 않아도) 개입한다. 입력 중일 때는 여전히 기다린다. */
export const MODERATOR_PATIENCE_MS = 300_000;
/**
 * 중재자가 개입해도 되는가. 모두 만족해야 한다:
 * - 개입 전 토론 시간(preSec)이 지났다
 * - 참가자가 minTurns번 이상 말했고 토론자가 답해 주었다 (충분히 의견과 근거를 말할 기회를 가졌다)
 * - 토론자가 참가자의 마지막 말에 이미 답했다 (끝난 대화 위에 개입한다)
 * - 참가자가 새 글을 쓰는 중이 아니다
 */
export function moderatorReady(i: ModeratorInput): boolean {
  if (i.typing) return false;
  const last = i.msgs[i.msgs.length - 1];
  if (!last || last.sender !== 'debater') return false;
  if (i.msgs.some((m) => m.sender === 'moderator')) return false;
  if (i.elapsedMs < i.preSec * 1000) return false;
  const turns = i.msgs.filter((m) => m.sender === 'participant').length;
  return turns >= i.minTurns || i.elapsedMs >= i.preSec * 1000 + MODERATOR_PATIENCE_MS;
}

export interface DiscussionClock { openedAt: number; moderatorAt?: number; preSec: number; postSec: number }
/** 개입 후 토론이 끝나는 시각. 개입이 보여야 정해진다. */
export const discussionEnd = (c: DiscussionClock) => (c.moderatorAt === undefined ? undefined : c.moderatorAt + c.postSec * 1000);
/** 지금 보내는 발화의 단계 */
export const phaseNow = (msgs: Msg[]): Phase => (msgs.some((m) => m.sender === 'moderator') ? 'post' : 'pre');
/** 남은 시간을 분 단위로 부드럽게 말한다 (초 단위 카운트다운은 압박이 되므로 쓰지 않는다) */
export const minutesLeft = (ms: number) => Math.max(0, Math.ceil(ms / 60_000));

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

/** 참가자의 입장 = 초기 응답. 토론자는 반대 입장을 맡는다. */
export const stanceOf = (trial: { initial: { answer: Side } }): Side => trial.initial.answer;
