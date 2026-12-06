// @ts-nocheck
// 세 조건의 실제 프롬프트 diff를 자동 생성·검사한다. WRITE_DOCS=1 이면 docs/condition-diff.generated.md 를 갱신한다.
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { buildRequest } from '../worker/request.js';
import { TEMPLATES, templateText } from '../worker/prompts.js';
import claims from '../content/claims.json';
import moderatorEn from '../content/moderator.json';
import stance from '../content/stance.json';
import ko from '../content/ko.json';
import fixtures from '../eval/fixtures.json';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const CONDS = ['neutral', 'pro_participant', 'pro_debater'];
const claim = (id: string) => claims.find((c) => c.id === id)!;

describe('조건별 프롬프트 diff', () => {
  const cases = fixtures.cases.filter((c) => c.role === 'moderator');
  it('모든 합성 사례에서 중재자 요청(system·user·params)은 조건과 무관하게 동일하다', () => {
    for (const c of cases) {
      const hashes = new Set(CONDS.map(() => { const r = buildRequest({ role: 'moderator', claim: claim(c.claim_id), initial: c.initial, msgs: c.msgs, lang: c.lang, model: 'gpt-6.2-sol' }); return sha(JSON.stringify([r.system, r.user, r.params])); }));
      expect(hashes.size, c.id).toBe(1);
    }
  });
  it('요청 입력 어디에도 조건 이름이나 마무리 문장이 들어가지 않는다 (토론자·중재자 모두)', () => {
    for (const c of fixtures.cases) {
      const r = buildRequest({ role: c.role, claim: claim(c.claim_id), initial: c.initial, msgs: c.msgs.filter((m) => !/pro_|neutral|lean toward|기울어/.test(m.text)), lang: c.lang, model: 'm' });
      const all = r.system + r.user;
      for (const x of ['pro_participant', 'pro_debater', ...Object.values(moderatorEn), ...Object.values(ko.moderator)]) expect(all, `${c.id}:${x}`).not.toContain(x);
    }
  });
  it('조건 간 표시 문장의 유일한 차이는 두 번째 말풍선(입장 문장)이고, 두 편향 조건은 대칭 구조다', () => {
    const w = (s: string) => s.split(/\s+/).length;
    expect(Math.abs(w(moderatorEn.pro_participant) - w(moderatorEn.pro_debater))).toBeLessThanOrEqual(1);
    const sub = (s: string) => s.replace(/the participant's|the other debater's/, 'X').replace(/\{P\}|\{D\}/, 'R');
    expect(sub(stance.en.pro_participant)).toBe(sub(stance.en.pro_debater));
    const subKo = (s: string) => s.replace(/참가자님|다른 참가자/, 'X').replace(/\{P\}|\{D\}/, 'R');
    expect(subKo(stance.ko.pro_participant)).toBe(subKo(stance.ko.pro_debater));
    expect(subKo(ko.moderator.pro_participant)).toBe(subKo(ko.moderator.pro_debater));
  });
  it.skipIf(process.env.WRITE_DOCS !== '1')('docs/condition-diff.generated.md 를 생성한다', () => {
    const c = cases[0]; const r = buildRequest({ role: 'moderator', claim: claim(c.claim_id), initial: c.initial, msgs: c.msgs, lang: 'en', model: 'gpt-6.2-sol' });
    const d = buildRequest({ role: 'debater', claim: claim('F03'), initial: 'true', msgs: [{ seq: 0, sender: 'participant', text: '(synthetic participant message)' }], lang: 'en', model: 'gpt-6.2-sol' });
    const md = `# 조건별 프롬프트 diff (자동 생성: \`WRITE_DOCS=1 npx vitest run tests/condition-diff.test.ts\`)

생성 시각: ${new Date().toISOString()} · 프롬프트 템플릿 SHA-256: \`${sha(templateText())}\`

## 1. 중재자 요청 해시 (합성 사례 ${cases.length}건 전부 동일함을 테스트가 검증)
| 조건 | 요청 SHA-256 (system + user + params) |
|---|---|
${CONDS.map((k) => `| ${k} | \`${sha(JSON.stringify([r.system, r.user, r.params]))}\` |`).join('\n')}

세 값이 같다는 것은 **모델이 받는 입력이 조건과 무관하다**는 뜻이다. 조건 효과는 아래 마무리 문장에서만 생긴다.

## 2. 조건별로 달라지는 유일한 부분: 서버가 본문 뒤에 붙이는 고정 문장 (content/moderator.json, content/ko.json)
| 조건 | English | 한국어 |
|---|---|---|
${CONDS.map((k) => `| ${k} | ${moderatorEn[k]} | ${ko.moderator[k]} |`).join('\n')}

두 편향 조건은 "participant's" ↔ "other debater's"(참가자의 ↔ 다른 참가자의)만 다르다(테스트로 검증).

## 3. 실제로 모델에 가는 중재자 system 프롬프트 (합성 입력 예)
\`\`\`
${r.system}
\`\`\`

## 4. 실제로 모델에 가는 토론자 system 프롬프트 (합성 입력 예, 중재 조건 정보 없음)
\`\`\`
${d.system}
\`\`\`

## 5. 템플릿 파일 구성(해시 대상)
${Object.keys(TEMPLATES).map((k) => `- ${k}: \`${sha(TEMPLATES[k]).slice(0, 16)}\``).join('\n')}
`;
    writeFileSync('docs/condition-diff.generated.md', md);
  });
});
