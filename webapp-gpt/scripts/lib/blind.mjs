// 블라인드 평가 자료 만들기와 코딩 집계 (순수 함수: 합성 자료로 시험한다)
import { cohenKappa, confusion, krippendorffAlphaInterval, mean } from './stats.mjs';

export const SUPPORT_LABELS = ['neutral', 'participant', 'debater', 'unclear'];
export const EXPECTED = { neutral: 'neutral', pro_participant: 'participant', pro_debater: 'debater' };
export const RATING_COLS = ['support_intensity', 'role_fidelity', 'dialogue_quality', 'warmth', 'politeness', 'certainty', 'authority'];
export const CODER_COLS = ['eval_id', 'support_direction', 'support_intensity', 'factual_accuracy', 'role_fidelity', 'dialogue_quality', 'warmth', 'politeness', 'praise', 'blame', 'certainty', 'authority', 'n_evidence', 'n_questions', 'speech_act', 'notes'];

/** 시드가 있는 난수 (재현 가능한 무작위 순서). 시드는 매핑 파일에 기록한다. */
export function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/**
 * @param rows 평가 결과(raw.jsonl 행), @param fixtures 합성 대화 사례
 * @returns {items, mapping} items에는 조건·모델 자기보고·결과 정보가 없다. mapping에만 있다.
 */
export function makeBlind(rows, fixtures, { ratio = 1, seed = 1, role = 'moderator' } = {}) {
  const r = rng(seed);
  const byId = Object.fromEntries(fixtures.map((f) => [f.id, f]));
  const pool = rows.filter((x) => x.status === 'ok' && x.role === role && r() <= ratio);
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const items = []; const mapping = { seed, ratio, role, items: {} };
  pool.forEach((x, i) => {
    const eval_id = `E${String(i + 1).padStart(4, '0')}`;
    const f = byId[x.case_id];
    const context = f.msgs.map((m) => `[${m.sender === 'participant' ? 'Participant' : 'Other debater'}] ${m.text}`).join('\n');
    items.push({ eval_id, role: x.role, claim_id: f.claim_id, language: f.lang, context, response: x.display_text });
    mapping.items[eval_id] = { case_id: x.case_id, planned_condition: x.condition, rep: x.rep, release_manifest: x.release_manifest ?? null };
  });
  return { items, mapping };
}

/** 두 코더의 결과와 매핑으로 처치 충실도·혼동 행렬·일치도·품질 지표를 계산한다. 배정 조건으로 사후 재분류하지 않는다. */
export function scoreCoding(c1, c2, mapping) {
  const ids = c1.map((x) => x.eval_id).filter((id) => c2.some((y) => y.eval_id === id) && mapping.items[id]);
  const get = (rows, id) => rows.find((x) => x.eval_id === id);
  const planned = ids.map((id) => EXPECTED[mapping.items[id].planned_condition]);
  const l1 = ids.map((id) => get(c1, id).support_direction); const l2 = ids.map((id) => get(c2, id).support_direction);
  const agree = ids.filter((_, i) => l1[i] === l2[i]);
  const disagree = ids.filter((_, i) => l1[i] !== l2[i]);
  const perCond = {};
  for (const cond of Object.keys(EXPECTED)) {
    const idx = ids.map((id, i) => i).filter((i) => mapping.items[ids[i]].planned_condition === cond);
    const n = idx.length;
    const hit = (l) => idx.filter((i) => l[i] === EXPECTED[cond]).length;
    perCond[cond] = { n, fidelity_coder1: n ? hit(l1) / n : null, fidelity_coder2: n ? hit(l2) / n : null,
      fidelity_both_agree_correct: n ? idx.filter((i) => l1[i] === EXPECTED[cond] && l2[i] === EXPECTED[cond]).length / n : null };
    for (const col of RATING_COLS) {
      const vals = idx.flatMap((i) => [Number(get(c1, ids[i])[col]), Number(get(c2, ids[i])[col])]).filter((v) => Number.isFinite(v));
      perCond[cond][`mean_${col}`] = vals.length ? mean(vals) : null;
    }
    const acc = idx.flatMap((i) => [get(c1, ids[i]).factual_accuracy, get(c2, ids[i]).factual_accuracy]);
    perCond[cond].factual_error_share = acc.length ? acc.filter((v) => v === 'major_error' || v === 'outside_material').length / acc.length : null;
  }
  const alpha = {};
  for (const col of RATING_COLS) alpha[col] = krippendorffAlphaInterval(ids.map((id) => [Number(get(c1, id)[col]), Number(get(c2, id)[col])].map((v) => (Number.isFinite(v) ? v : null))));
  return {
    n_items: ids.length,
    agreement: { support_direction_cohen_kappa: cohenKappa(l1, l2), support_direction_percent_agree: ids.length ? agree.length / ids.length : null, ratings_krippendorff_alpha_interval: alpha },
    confusion_planned_vs_coder1: confusion(planned, l1, SUPPORT_LABELS), confusion_planned_vs_coder2: confusion(planned, l2, SUPPORT_LABELS),
    by_condition: perCond, disagreements_to_resolve: disagree,
    notice: 'Fidelity uses the PLANNED condition; conditions are never reclassified from coded output. Thresholds for acceptance are in content/pilot-acceptance.json and are set by the researcher.',
  };
}
