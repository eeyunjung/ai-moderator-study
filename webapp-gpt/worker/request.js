// 요청 구성(프롬프트·입력 이력·파라미터)을 서버와 평가 스크립트가 똑같이 쓰도록 분리한 순수 함수.
import controls from '../content/controls.json';
import { trackState } from '../src/ai/dialogueState';
import { evidenceFor } from './evidence';
import { debaterSystem, moderatorSystem, userTurn } from './prompts';

const opp = (s) => (s === 'true' ? 'false' : 'true');

/** @param {{role:'debater'|'moderator', claim:{id:string,text:string,textKo?:string}, initial:'true'|'false', msgs:{seq:number,sender:string,text:string,act?:string}[], lang:'en'|'ko', model:string, reasoningEffort?:string}} i */
export function buildRequest({ role, claim, initial, msgs, lang, model, reasoningEffort, allowed }) {
  const debaterSide = opp(initial);
  const ctx = controls.context_policy;
  // 입력 이력: 현재 라운드의 최근 N턴만(고정 규칙), 각 발언은 길이 제한. 비공개 판단·다른 세션 기록·조건 정보는 포함하지 않는다.
  const included = msgs.slice(-ctx.max_turns).map((x) => ({ seq: x.seq, sender: x.sender, text: String(x.text).slice(0, ctx.max_chars_per_turn), act: x.act }));
  const truncated = msgs.length > ctx.max_turns;
  const state = trackState(included.map((x) => ({ ...x, trial: 0, clientAt: 0 })), initial);
  const claimText = lang === 'ko' ? claim.textKo ?? claim.text : claim.text;
  const evidence = role === 'debater' ? evidenceFor(claim.id, debaterSide) : [];
  const system = role === 'debater'
    ? debaterSystem({ claimText, side: debaterSide, evidence, state, first: !msgs.some((x) => x.sender === 'debater'), lang })
    : moderatorSystem({ claimText, state, debaterSide, lang, allowed });
  const user = userTurn(role, included);
  const params = { model, max_completion_tokens: controls.generation.max_completion_tokens[role], ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}) };
  return { system, user, params, included, truncated, evidence, transcriptText: included.map((x) => x.text).join('\n'), ctx, state };
}
