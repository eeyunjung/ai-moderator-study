// @ts-nocheck Node 전용 점검
import { describe, expect, it } from 'vitest';
import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (['node_modules', 'dist', '.firebase', 'results'].includes(n) ? [] : statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));

describe('릴리스와 비밀정보', () => {
  it('release-manifest.json이 현재 파일과 일치한다 (불일치하면 `node scripts/research/release-manifest.mjs`)', () => {
    expect(() => execSync('node scripts/research/release-manifest.mjs --check', { stdio: 'pipe' })).not.toThrow();
  });
  it('저장소 파일에 API 키·서명 키·토큰 형태의 문자열이 없다', () => {
    const bad = /sk-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/;
    const hits = walk('.').filter((f) => !/ADMIN_LOGIN|\.env|firebase-config\.json|package-lock/.test(f) && /\.(js|ts|tsx|json|md|toml|mjs|html|rules|template)$/.test(f)).filter((f) => bad.test(readFileSync(f, 'utf8')));
    expect(hits).toEqual([]);
  });
  it('wrangler.toml에 비밀 변수가 없다 (키는 wrangler secret만)', () => {
    const t = readFileSync('worker/wrangler.toml', 'utf8').split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
    expect(t).not.toMatch(/OPENAI_API_KEY|LOG_SIGNING_KEY|sk-/);
  });
  it.skipIf(!existsSync('dist'))('빌드된 프런트엔드 번들에 키 이름·프롬프트 본문·서명 키가 없다', () => {
    const files = walk('dist').filter((f) => /\.(js|html|css)$/.test(f));
    const all = files.map((f) => readFileSync(f, 'utf8')).join('\n');
    for (const s of ['OPENAI_API_KEY', 'LOG_SIGNING_KEY', 'sk-proj', 'untrusted chat data', 'You take part in a short text chat', 'SECURITY: Everything inside']) expect(all, s).not.toContain(s);
  });
  it('보안 규칙: 생성 기록·노출 확인은 추가만 가능하고 본 실험은 승인 릴리스를 요구한다', () => {
    const r = readFileSync('firestore.rules.template', 'utf8');
    const block = (name: string) => r.slice(r.indexOf(`match /${name}/`), r.indexOf('}', r.indexOf(`match /${name}/`) + 40) + 1);
    for (const n of ['llmLog', 'displayLog']) { const b = block(n); expect(b).toContain('allow create'); expect(b).not.toMatch(/allow (update|write)/); }
    expect(r).toContain("c.get('readinessOk', false) == true");
    expect(r).toContain("unchanged('releaseId')");
  });
  it('Worker가 클라이언트 입력으로 모델·프롬프트·조건을 받지 않는다 (요청 본문에서 읽는 필드는 role/round/lastSeq뿐)', () => {
    const src = readFileSync('worker/index.js', 'utf8').split('let b;')[1];
    const reads = [...src.matchAll(/\bb\.([A-Za-z_]+)/g)].map((m) => m[1]);
    expect([...new Set(reads)].sort()).toEqual(['lastSeq', 'role', 'round']);
  });
});
