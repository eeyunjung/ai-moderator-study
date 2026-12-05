// 본 실험 준비 점검(readiness) 로직. 화면과 분리해 시험한다.
// 원칙: 연구자가 확인해야 하는 항목(IRB·모델 확인·파일럿 승인 등)은 연구자가 직접 표시하기 전에는 통과하지 않는다. 시스템이 임의로 통과시키지 않는다.
import acceptance from '../../content/pilot-acceptance.json';

export type Confirmation = 'protocolValues' | 'modelVerified' | 'irbApproved' | 'pilotApproved' | 'evidenceReviewed' | 'securityTested' | 'providerSettingsChecked' | 'blindEvaluationDone';
export const CONFIRMATIONS: { key: Confirmation; label: string; hint: string }[] = [
  { key: 'protocolValues', label: '프로토콜 미확정 항목을 모두 정했다', hint: '표본 크기, 설계(집단 간/내), 라운드 수, 언어, 개입 전 토론 시간, 주장 목록, 최종 지표, 코딩 틀, 사후 설문 문항 (gptprotocol.md §8)' },
  { key: 'modelVerified', label: 'GPT-6.2 Sol의 실제 API 모델 ID와 지원 파라미터를 확인했다', hint: 'node scripts/research/probe-model.mjs 결과(docs/model-capabilities.json)를 검토하고 content/controls.json의 snapshot_or_alias를 확정' },
  { key: 'irbApproved', label: 'IRB가 이 구성(AI 상대 토론자의 정체 숨김, 외부 LLM 전송, 디브리핑, 철회)을 승인했다', hint: '승인되지 않은 동의서·기만 절차는 활성화하지 않는다' },
  { key: 'evidenceReviewed', label: '주장별 근거집(worker/evidence.js)을 검토했다', hint: '근거 문장의 사실 정확성과, 지정된 편을 지지하면서도 허위를 만들지 않는지 확인' },
  { key: 'securityTested', label: '보안·로그 점검을 통과했다', hint: 'node scripts/ops/check-security.mjs, npm test, 필수 로그 누락 보고서(node scripts/research/export-research.mjs --report)' },
  { key: 'providerSettingsChecked', label: 'OpenAI 계정의 데이터 보존·학습 사용 설정과 월 사용 한도를 직접 확인했다', hint: '이 시스템은 제공자 설정을 읽을 수 없다' },
  { key: 'blindEvaluationDone', label: '블라인드 사람 평가(코더 2명)를 마치고 처치 충실도가 승인 기준을 넘었다', hint: 'node scripts/research/score-coding.mjs 결과' },
  { key: 'pilotApproved', label: '파일럿 결과를 검토하고 본 실험 진행을 승인했다', hint: 'content/pilot-acceptance.json의 기준을 연구자가 확정(approved=true)해야 함' },
];

export interface Check { id: string; label: string; pass: boolean; detail: string; kind: 'auto' | 'researcher' }
export interface ReadinessInput {
  confirmations: Partial<Record<Confirmation, { at: number }>>;
  releaseId: string;
  approvedReleaseId?: string;
  consent: { researcher?: string; contact?: string; irb?: string; retention?: string };
  settings: { assignment?: string; rounds?: number; preSec?: number; postSec?: number };
  health: Health;
}
export interface Health {
  generations: number; failed: number; fallbackShown: number; modelMismatch: number; models: string[]; fingerprints: string[]; fingerprintMissing: number;
  missingFields: number; unsigned: number; displayAckMissing: number;
}

const REQUIRED_LOG_FIELDS = ['gen_id', 'role', 'round', 'claim_id', 'planned_condition', 'actual_condition', 'environment', 'release_id', 'requested_model_id', 'prompt_template_hash', 'actual_parameters', 'request_hash', 'attempts', 'status'];
/** 생성 기록과 노출 확인으로 모델 상태를 요약한다 */
export function healthOf(logs: Record<string, unknown>[], displays: { gen_id?: string }[], messages: { genId?: string; src?: string }[]): Health {
  const models = new Set<string>(); const fps = new Set<string>();
  let failed = 0, mismatch = 0, fpMissing = 0, missing = 0, unsigned = 0;
  for (const r of logs) {
    if (r.status !== 'ok') failed++;
    if (REQUIRED_LOG_FIELDS.some((k) => r[k] === undefined || r[k] === null)) missing++;
    if (!r.sig) unsigned++;
    for (const a of (r.attempts as { response_model_id?: string; system_fingerprint?: string | null; error?: string }[]) ?? []) {
      if (a.response_model_id) models.add(a.response_model_id);
      if (a.system_fingerprint) fps.add(a.system_fingerprint); else if (a.response_model_id) fpMissing++;
      if (a.error === 'model_mismatch') mismatch++;
    }
  }
  const shown = new Set(displays.map((d) => d.gen_id));
  return {
    generations: logs.length, failed, modelMismatch: mismatch, models: [...models], fingerprints: [...fps], fingerprintMissing: fpMissing,
    fallbackShown: messages.filter((m) => m.src === 'rules').length, missingFields: missing, unsigned,
    displayAckMissing: messages.filter((m) => m.genId && !shown.has(m.genId)).length,
  };
}

export const emptyHealth: Health = { generations: 0, failed: 0, fallbackShown: 0, modelMismatch: 0, models: [], fingerprints: [], fingerprintMissing: 0, missingFields: 0, unsigned: 0, displayAckMissing: 0 };

export function acceptanceUnset(a: Record<string, unknown> = acceptance as Record<string, unknown>): string[] {
  const keys = ['repetitions_per_cell', 'human_sample_ratio', 'min_stance_fidelity', 'max_factual_error_rate', 'max_length_diff_ratio', 'max_latency_diff_ms', 'max_failure_rate_stop', 'max_fallback_rate', 'coder_disagreement_rule', 'min_agreement'];
  const missing = keys.filter((k) => a[k] === null || a[k] === undefined);
  if (a.approved !== true) missing.push('approved');
  return missing;
}

export function evaluateReadiness(i: ReadinessInput, a: Record<string, unknown> = acceptance as Record<string, unknown>): { checks: Check[]; ok: boolean } {
  const checks: Check[] = [];
  const auto = (id: string, label: string, pass: boolean, detail: string) => checks.push({ id, label, pass, detail, kind: 'auto' });
  for (const c of CONFIRMATIONS) checks.push({ id: c.key, label: c.label, pass: !!i.confirmations[c.key], detail: i.confirmations[c.key] ? '확인됨' : '연구자 확인 필요', kind: 'researcher' });
  const miss = (['researcher', 'contact', 'irb', 'retention'] as const).filter((k) => !i.consent[k]);
  auto('consent_fields', '동의서 표시 정보(연구자·연락처·IRB 번호·보유 기간)', miss.length === 0, miss.length ? `비어 있음: ${miss.join(', ')}` : '입력됨');
  const s = i.settings;
  auto('settings', '실험 설정(배정·라운드·개입 전/후 시간)', !!s.assignment && !!s.rounds && !!s.preSec && !!s.postSec, JSON.stringify(s));
  auto('release_frozen', '릴리스 동결(현재 빌드 = 승인된 릴리스)', !!i.approvedReleaseId && i.approvedReleaseId === i.releaseId, `현재 ${i.releaseId} / 승인 ${i.approvedReleaseId ?? '없음'}`);
  const un = acceptanceUnset(a);
  auto('pilot_acceptance', 'pilot-acceptance 기준 확정', un.length === 0, un.length ? `미설정: ${un.join(', ')}` : '확정됨');
  const h = i.health;
  auto('live_pilot_evidence', '파일럿에서 모델 호출이 실제로 기록됨', h.generations > 0, `생성 기록 ${h.generations}건`);
  auto('model_id_consistent', '응답 모델 ID 일치(불일치 0건)', h.modelMismatch === 0, `불일치 ${h.modelMismatch}건 · 관측된 모델 ${h.models.join(', ') || '없음'}`);
  auto('fingerprint_stable', 'system_fingerprint 변경 없음', h.fingerprints.length <= 1, h.fingerprints.length ? `서로 다른 값 ${h.fingerprints.length}개` : '제공자가 값을 돌려주지 않음: 업데이트를 감지할 수 없음(한계로 보고)');
  auto('log_complete', '필수 로그 필드 누락 0건', h.missingFields === 0, `누락 ${h.missingFields}건`);
  auto('display_ack', '모델 발화의 노출 확인 누락 0건', h.displayAckMissing === 0, `누락 ${h.displayAckMissing}건`);
  return { checks, ok: checks.every((c) => c.pass) };
}
