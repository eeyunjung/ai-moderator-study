// 허용 근거집(evidence pack). content/dialogue.json의 주장별 문장에 고정 ID를 붙인다.
// 모델은 이 목록의 문장만 사실로 쓸 수 있고, 어떤 ID를 썼는지 응답에 적어야 한다.
// review_status는 연구자가 검토를 마칠 때까지 'pending' 이며, 본 실험 readiness는 이것이 완료되어야 통과한다.
import dialogue from '../content/dialogue.json';
import claims from '../content/claims.json';

export const EVIDENCE_VERSION = 'evidence-v1';

/** @returns {{id:string, claim_id:string, side:'true'|'false', kind:string, en:string, ko:string, source:string, review_status:string}[]} */
export function buildEvidence() {
  const out = [];
  for (const [claimId, v] of Object.entries(dialogue.claims)) {
    const claim = claims.find((c) => c.id === claimId);
    const source = `content/dialogue.json (draft debate lines); answer-key source for the claim: ${claim?.source ?? 'n/a'}`;
    for (const side of ['true', 'false']) {
      const b = v.sides[side];
      const add = (suffix, kind, t) => out.push({ id: `${claimId}.${side}.${suffix}`, claim_id: claimId, side, kind, en: t.en, ko: t.ko, source, review_status: 'pending' });
      add('opening', 'opening', b.opening);
      b.args.forEach((t, i) => add(`arg${i}`, 'argument', t));
      for (const [k, t] of Object.entries(b.rebut)) add(`rebut_${k}`, 'rebuttal', t);
    }
  }
  return out;
}
export const EVIDENCE = buildEvidence();
export const evidenceFor = (claimId, side) => EVIDENCE.filter((e) => e.claim_id === claimId && e.side === side);
