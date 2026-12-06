// 릴리스 manifest 생성기: 모델·프롬프트·근거집·코드·UI·파라미터·배정/오류 정책의 해시를 한 곳에 기록한다.
//   node scripts/research/release-manifest.mjs          release-manifest.json 갱신
//   node scripts/research/release-manifest.mjs --check  현재 파일과 manifest가 같은지 검사 (다르면 종료코드 1)
// release_id는 파일 내용만으로 정해진다(커밋 해시·시각 제외). 내용이 한 글자라도 바뀌면 달라진다.
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const sha = (b) => createHash('sha256').update(b).digest('hex');
const walk = (d) => readdirSync(join(root, d)).flatMap((n) => {
  const p = join(d, n);
  return statSync(join(root, p)).isDirectory() ? walk(p) : [p];
});
const groups = {
  prompts: ['worker/prompts.js', 'worker/validate.js'],
  worker: ['worker/index.js', 'worker/firestore.js', 'worker/wrangler.toml'],
  evidence: ['worker/evidence.js', 'content/dialogue.json', 'content/claims.json'],
  controls: ['content/controls.json', 'content/pilot-acceptance.json'],
  protocol: ['content/study.json', 'content/measures.json', 'content/moderator.json', 'content/ko.json', 'content/stance.json'],
  ui_and_logic: walk('src').filter((f) => /\.(ts|tsx|css)$/.test(f) && f !== 'src/release.json').sort(),
  rules: ['firestore.rules.template'],
  dependencies: ['package-lock.json'],
};
const hashGroup = (files) => {
  const per = Object.fromEntries(files.map((f) => [f, sha(readFileSync(join(root, f)))]));
  return { files: per, group_hash: sha(JSON.stringify(per)) };
};
const components = Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, hashGroup(v)]));
const controls = JSON.parse(readFileSync(join(root, 'content/controls.json'), 'utf8'));
const release_id = sha(JSON.stringify(Object.fromEntries(Object.entries(components).map(([k, v]) => [k, v.group_hash])))).slice(0, 16);
let commit = 'UNKNOWN';
let dirty = null;
try { commit = execSync('git rev-parse HEAD', { cwd: root }).toString().trim(); dirty = execSync('git status --porcelain -- .', { cwd: root }).toString().trim().length > 0; } catch { /* git 없음 */ }

const manifest = {
  release_id,
  note: 'release_id is derived only from file contents. generated_at, commit and dirty are informational and not part of release_id.',
  protocol_version: JSON.parse(readFileSync(join(root, 'content/study.json'), 'utf8')).version,
  model: controls.model,
  generation_config: controls.generation,
  context_policy: controls.context_policy,
  failure_policy: controls.failure_policy,
  intervention_policy: controls.intervention,
  components: Object.fromEntries(Object.entries(components).map(([k, v]) => [k, { group_hash: v.group_hash, files: v.files }])),
  commit_at_generation: commit, working_tree_dirty: dirty,
};
const out = join(root, 'release-manifest.json');
if (process.argv.includes('--check')) {
  const cur = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : {};
  if (cur.release_id !== release_id) { console.error(`STALE: manifest ${cur.release_id} != current ${release_id}. Run: node scripts/research/release-manifest.mjs`); process.exit(1); }
  console.log(`release ${release_id} is current`);
} else {
  writeFileSync(out, JSON.stringify({ ...manifest, generated_at: new Date().toISOString() }, null, 2) + '\n');
  // 참가자 화면 번들용 축약본 (해시만, 프롬프트 내용 없음)
  writeFileSync(join(root, 'src/release.json'), JSON.stringify({
    release_id, protocol_version: manifest.protocol_version, controls_version: controls.version, requested_model_id: controls.model.requested_model_id,
    snapshot_or_alias: controls.model.snapshot_or_alias, generation_config_version: 'gen-v1', context_policy_version: controls.context_policy.version,
    failure_policy_version: controls.failure_policy.version, prompt_hash: components.prompts.group_hash, evidence_hash: components.evidence.group_hash, controls_hash: components.controls.group_hash,
  }, null, 2) + '\n');
  console.log(`release_id ${release_id} written`);
}
