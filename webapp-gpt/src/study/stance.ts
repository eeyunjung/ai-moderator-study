import type { Side } from '../logic';
/** 참가자의 입장 = 초기 응답. 토론자는 반대 입장을 맡는다. */
export const stanceOf = (trial: { initial: { answer: Side } }): Side => trial.initial.answer;
