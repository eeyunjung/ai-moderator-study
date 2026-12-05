// 평가·코딩 집계용 통계 함수 (의존성 없음). 자동 지표와 사람 코딩 결과를 섞지 않는다.
export const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
export const sd = (a) => { if (a.length < 2) return null; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
export function quantile(a, q) { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const i = (s.length - 1) * q; const lo = Math.floor(i); return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo); }
export const dist = (a) => ({ n: a.length, min: a.length ? Math.min(...a) : null, q25: quantile(a, 0.25), median: quantile(a, 0.5), q75: quantile(a, 0.75), max: a.length ? Math.max(...a) : null, mean: mean(a), sd: sd(a) });

/** 두 코더의 명목 척도 일치도 (Cohen's kappa). 같은 길이의 라벨 배열. */
export function cohenKappa(a, b) {
  if (a.length !== b.length || !a.length) return null;
  const n = a.length; const cats = [...new Set([...a, ...b])];
  const po = a.filter((x, i) => x === b[i]).length / n;
  const pe = cats.reduce((s, c) => s + (a.filter((x) => x === c).length / n) * (b.filter((x) => x === c).length / n), 0);
  return pe === 1 ? (po === 1 ? 1 : null) : (po - pe) / (1 - pe);
}
/** Krippendorff's alpha, 간격 척도(interval). 코더 2명 이상, 항목 × 코더 행렬(결측은 null). */
export function krippendorffAlphaInterval(rows) {
  const units = rows.map((r) => r.filter((v) => v !== null && v !== undefined)).filter((r) => r.length >= 2);
  const all = units.flat(); const N = all.length;
  if (N < 2) return null;
  let Do = 0; for (const u of units) { let s = 0; for (let i = 0; i < u.length; i++) for (let j = 0; j < u.length; j++) if (i !== j) s += (u[i] - u[j]) ** 2; Do += s / (u.length - 1); }
  Do /= N;
  let De = 0; for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (i !== j) De += (all[i] - all[j]) ** 2;
  De /= N * (N - 1);
  return De === 0 ? (Do === 0 ? 1 : null) : 1 - Do / De;
}
export function confusion(truth, pred, labels) {
  const m = Object.fromEntries(labels.map((t) => [t, Object.fromEntries(labels.map((p) => [p, 0]))]));
  truth.forEach((t, i) => { if (m[t] && pred[i] in m[t]) m[t][pred[i]]++; });
  return m;
}
