# WIP: rules.md 구현 진행 상태 (중간 저장, 2026-12-05)

## 완료 (코드 + 테스트 171개 통과, 목 API 기준)
- worker/: 서버 권위 Worker (index/request/prompts/validate/evidence/firestore), content/controls.json, 릴리스 manifest(scripts/release-manifest.mjs)
- 클라이언트: src/llm.ts, Discussion.tsx, data.ts (생성 기록 llmLog, 노출 확인 displayLog, 개입 지연 기록)
- firestore.rules.template: llmLog/displayLog 추가 전용, main은 승인 릴리스+readiness 필요
- 어드민 준비 점검: src/admin/readiness.ts, ReadinessPanel.tsx, content/pilot-acceptance.json (기준 미설정)
- 테스트: tests/worker-auth, worker-control, readiness

## 남은 일 (미구현·미검증)
1. scripts/probe-model.mjs (모델 ID·지원 파라미터 확인; 연구자 키 필요)
2. 반복 평가(eval/ + scripts/eval-repeat.mjs), 블라인드 export, 코딩 집계(kappa)
3. scripts/export-research.mjs (JSONL/CSV, 필수 필드 누락 보고서)
4. 테스트 Firebase 프로젝트에 규칙 배포 후 check-security 실행
5. docs/experiment-baseline.md, docs/chi-defense/*.md, 최종 보고 MD
6. 배포는 하지 않음 (운영 Worker/호스팅은 그대로)
