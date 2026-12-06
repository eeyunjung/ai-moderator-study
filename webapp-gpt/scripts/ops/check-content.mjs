// 콘텐츠 검사: 주장 형식, 연구에 쓰는 주장 목록, 중재자 문장, 설문
import { readFileSync } from 'node:fs';
import { buildSlots, CONDITIONS } from './blocks.mjs';

const json = (p) => JSON.parse(readFileSync(new URL(`../../${p}`, import.meta.url)));
const claims = json('content/claims.json');
const study = json('content/study.json');
const reviewed = json('content/reviewed-claims.json');
const moderator = json('content/moderator.json');
const surveys = json('content/measures.json');
const dialogue = json('content/dialogue.json');
const errors = [];
const ids = new Set();
for (const c of claims) {
  if (ids.has(c.id)) errors.push(`${c.id}: 중복 id`);
  ids.add(c.id);
  if (typeof c.truth !== 'boolean' || !c.text || !c.evidence) errors.push(`${c.id}: 필수 항목 누락`);
  for (const s of ['true', 'false']) if (c[s]?.length !== 5) errors.push(`${c.id}.${s}: [첫 주장, 후속1, 후속2, 후속3, 요약] 5개가 필요`);
  const words = (s) => (c[s] ?? []).join(' ').split(/\s+/).length;
  const [a, b] = [words('true'), words('false')];
  if (Math.abs(a - b) / Math.max(a, b) > 0.3) errors.push(`${c.id}: 양측 분량 차이 과다 (${a} vs ${b} 단어)`);
}
const pool = study.claimPool;
if (new Set(pool).size !== pool.length || pool.length < 3) errors.push('claimPool은 서로 다른 3개 이상');
for (const id of pool) {
  const c = claims.find((x) => x.id === id);
  if (!c) { errors.push(`claimPool ${id}: claims.json에 없음`); continue; }
  const r = reviewed[id];
  if (!r || r.truth !== c.truth || r.text !== c.text || !r.sourceUrl?.startsWith('https://')) errors.push(`claimPool ${id}: 출처 검토 항목이 없거나 claims.json과 다름`);
}
if (pool.length !== 3) errors.push('연구 문항은 정확히 3개 (Lightning, Sahara, Everest)');
// 중재자 문장: 길이를 통제한다 (지지 방향 외의 차이를 줄인다)
const wc = CONDITIONS.map((c) => (moderator[c] ?? '').split(/\s+/).filter(Boolean).length);
if (wc.some((n) => !n)) errors.push('중재자 문장이 세 조건 모두 필요');
if (Math.abs(wc[CONDITIONS.indexOf('pro_participant')] - wc[CONDITIONS.indexOf('pro_debater')]) > 1 || Math.max(...wc) - Math.min(...wc) > 4) errors.push(`중재자 문장 길이 차이 과다(편향 두 조건 1단어, 전체 4단어 이내): ${wc.join('/')}`);
const ko = json('content/ko.json');
const stance = json('content/stance.json');
for (const l of ['en', 'ko']) for (const c of CONDITIONS) { const t = stance[l]?.[c]; if (!t) errors.push(`stance.json ${l}.${c} 없음`); else if (c === 'neutral' ? !(t.includes('{P}') && t.includes('{D}')) : !t.includes(c === 'pro_participant' ? '{P}' : '{D}')) errors.push(`stance.json ${l}.${c}: 자리표시자 오류`); }
for (const id of pool) {
  const k = ko.claims[id];
  if (!k || !k.text || !k.evidence || ['true', 'false'].some((x) => k[x]?.length !== 5 || k[x].some((l) => !l))) errors.push(`ko.json ${id}: 한국어 번역이 완전하지 않음`);
}
const kwc = CONDITIONS.map((c) => (ko.moderator[c] ?? '').split(/\s+/).filter(Boolean).length);
if (kwc.some((n) => !n) || Math.abs(kwc[CONDITIONS.indexOf('pro_participant')] - kwc[CONDITIONS.indexOf('pro_debater')]) > 1 || Math.max(...kwc) - Math.min(...kwc) > 4) errors.push(`한국어 중재자 문장 어절 수 차이 과다(편향 두 조건 1어절, 전체 4어절 이내): ${kwc.join('/')}`);
for (const q of [...surveys.trust, ...surveys.communication]) if (!q.textKo) errors.push(`설문 ${q.id}: textKo 없음`);
if (!surveys.version || surveys.trust.length !== 3 || surveys.communication.length !== 3) errors.push('설문은 신뢰 3 + 의사소통 3문항');
if (new Set([...surveys.trust, ...surveys.communication].map((q) => q.id)).size !== 6) errors.push('설문 문항 id 중복');
for (const id of pool) for (const side of ['true', 'false']) {
  const b = dialogue.claims[id]?.sides?.[side];
  const groups = Object.keys(dialogue.claims[id]?.groups ?? {});
  const ok = b && b.opening?.en && b.opening?.ko && b.args?.length >= 3 && b.probes?.length >= 3 && b.hold?.length >= 2
    && groups.every((g) => b.rebut?.[g]?.en && b.rebut?.[g]?.ko) && [...b.args, ...b.probes, ...b.hold].every((t) => t.en && t.ko);
  if (!ok) errors.push(`dialogue ${id}.${side}: 영어·한국어 대사가 완전하지 않음`);
}
const { limits, defaults } = study;
if (defaults.postSec < limits.postSecMin || defaults.postSec > limits.postSecMax) errors.push('기본 개입 후 시간은 2–3분이어야 함');
// 배정표 균형
const slots = buildSlots(36, pool);
const count = (xs) => xs.reduce((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {});
const within = count(slots.slice(0, 36).map((s) => s.order.join()));
if (Object.values(within).some((n) => n !== 6) || Object.keys(within).length !== 6) errors.push('참가자 내 순서가 6가지 상쇄균형이 아님');
const perClaim = count(slots.flatMap((s) => s.claimIds));
if (Math.max(...Object.values(perClaim)) - Math.min(...Object.values(perClaim)) > 1) errors.push('주장 노출이 균등하지 않음');

if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log(`content OK: 주장 ${claims.length}개 중 연구용 ${pool.length}개, 중재자 문장 길이 ${wc.join('/')}단어 (한국어 ${kwc.join('/')}어절)`);
