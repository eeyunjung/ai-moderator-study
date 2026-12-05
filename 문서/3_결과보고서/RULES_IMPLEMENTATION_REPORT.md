# rules.md 반영 결과 보고서 (GPT-6.2 Sol 실험 시스템)

작성일 2026-12-05 · 대상: `webapp-gpt/` (GPT 버전). 오프라인 버전 `webapp/`은 건드리지 않았습니다.
표기: **검증됨** = 실제로 실행해 확인 / **목(mock)** = 가짜 모델·가짜 Firestore로만 확인 / **미검증** = 실행하지 않았거나 연구자 확인 필요.

> **한 줄 요약:** 서버가 실험을 통제하는 구조와 로그·검증·릴리스 동결·평가 도구를 구현하고 테스트했습니다(195개 통과). 그러나 **실제 GPT-6.2 Sol 호출, Worker 배포, 사람 평가, 파일럿은 하지 않았습니다.** 운영 사이트와 운영 Worker는 이전 그대로입니다. **최종 판정: `READY_FOR_PILOT` 직전(배포 후 가능), `READY_FOR_MAIN_STUDY` 아님.**

---

## 1. 기존 시스템의 문제점과 해결 사항

| # | rules.md 요구 | 기존 상태(실제 코드 확인) | 이번 조치 | 상태 |
|---|---|---|---|---|
| 1 | 서버가 조건·입장·기록을 결정, 클라이언트 값 불신 | Worker가 클라이언트가 보낸 주장·입장·대화·상태를 그대로 프롬프트에 사용 (`condition`은 안 보냈지만 입장/기록은 신뢰) | 클라이언트는 `{role, round, lastSeq}`만 전송. 나머지는 Worker가 참가자 본인의 Firestore 기록에서 직접 읽음 | 목 + 실제 Firestore 읽기 **검증됨** |
| 2 | 조건 간 프롬프트 동일, 스탠스만 다름 | 이미 모델은 조건을 모름(본문 동일, 조건별 마무리 문장만 다름) — 단 증명·테스트 없음 | 요청 해시 동일성 테스트(합성 75건), 프롬프트 diff 자동 생성 문서 | **목** 검증됨 |
| 3 | 개입 시점·횟수를 서버가 결정 | 브라우저가 판단 | Worker가 once / 개입 전 시간 / 최소 참가자 발화 수를 재검사(425/409) | **목** 검증됨 |
| 4 | 출력 검증 후에만 표시 | 응답 텍스트를 길이(1500자)만 보고 표시 | 엄격한 JSON 스키마 + 14개 hard 검사(길이·언어·근거 ID·유출·역할 이탈·잘림·거부·모델 ID 등), 재시도 1회, 규칙 기반 fallback | **목** 검증됨 |
| 5 | 추적 가능한 로그 | 메시지에 `src`만 저장 | 요청·모든 시도·원 응답·파라미터·모델/지문·토큰·지연·검증 결과·표시 텍스트·노출 확인을 `llmLog`/`displayLog`에 저장(추가만 가능) | 규칙 **검증됨**(테스트 Firebase), 내용 **목** |
| 6 | 릴리스 동결·모델 ID 불일치 차단 | 없음 | `release-manifest.json`(해시), 보안 규칙·Worker가 승인 릴리스 + readiness 없으면 main 차단, 모델 ID 불일치 거절 | 규칙 **검증됨**, Worker **목** |
| 7 | readiness | 없음 | 어드민 "본 실험 준비 점검" (연구자 확인 8항 + 자동 점검 10항). 승인 기준 수치는 임의로 정하지 않고 비워 둠 | 로직 테스트 **검증됨**, 화면 **미검증**(빌드만) |
| 8 | 반복 평가·블라인드 평가 | 없음 | 합성 대화 151건, 3조건 반복 평가, 블라인드 export, 2코더 집계(kappa·alpha·혼동 행렬) | 합성 자료로 **목** 검증됨 |
| 9 | 내보내기 + 누락 보고서 | CSV만 | JSONL/CSV(restricted/analysis 분리, 가명화), 필수 필드 누락·무결성 보고서, 서명 검증 | **목** 검증됨 |
| 10 | 프롬프트 주입 방어 | 대화가 system/user에 섞임 | `<transcript>` 구획 + 구분자 무력화 + 가드 문구 + 유출 검사 | 구조 **검증됨**, 모델 실제 저항성 **미검증** |
| 11 | 모델·파라미터 지원 범위 확인 | 미확인 | 미지원으로 보이는 `temperature/top_p/seed/response_format`은 **보내지 않음**. 확인용 `probe-model.mjs` 제공 | 스크립트 **미실행** |

## 2. 최종 시스템 아키텍처 및 변수 통제 방식

```
브라우저 ──{role,round,lastSeq}+Firebase 토큰──> Worker ──> OpenAI(gpt-6.2-sol)
   │                                              │ 1 토큰 → 본인 Firestore 기록 읽기
   │<─────── {ok, text, record(서명)} ────────────│ 2 조건·주장·입장·언어·기록(최근 30턴) 결정
   └─ 메시지·llmLog·displayLog를 Firestore에 기록   │ 3 개입 시점/횟수·릴리스 승인 재확인
                                                   │ 4 프롬프트 구성 → 호출(≤2회) → JSON 파싱·검증 → 첫 유효 응답 채택
                                                   └ 5 표시문 = 본문 (+ 중재자면 조건별 고정 마무리 문장)
```

**변수 통제 핵심 결정 (연구자 승인 필요):** 모델은 조건을 **전혀 받지 않습니다.** 세 조건은 동일한 중립 요약 뒤에 서버가 붙이는 **고정 마무리 문장 1개**만 다릅니다. 장점은 입력 동일성이 증명되고 스탠스에 따른 길이·어조·근거량 차이가 모델에서 생기지 않는다는 것, 단점은 조작 강도가 약하고(문장 1개) 지각 여부를 아직 모른다는 것입니다. rules.md가 "최소 스탠스 지시를 프롬프트에"를 상정했다면 이 설계는 그와 다릅니다(`docs/condition-equivalence.md`).

| 통제 항목 | 방식 |
|---|---|
| 모델·파라미터 | 서버 환경변수/`controls.json` 고정. 보내는 것: model, max_completion_tokens(역할별 고정), messages, (설정 시) reasoning_effort. 나머지는 미지원 가능성으로 **미전송** → 결정성 주장 안 함 |
| 입력 이력 | 현재 라운드 최근 30턴, 턴당 1200자, 요약 금지, 포함된 seq를 기록 |
| 근거집 | `worker/evidence.js`: 주장·입장별 문장에 ID 부여(검토 상태 `pending`), 허용 ID 외 사용 시 거절 |
| 실패 정책 | 모든 조건·역할 동일: 20초 시도 타임아웃, 최대 2회, 이후 규칙 기반 fallback(플래그), 무제한 재생성·최선 선택 없음 |
| 릴리스 | 파일 해시 → `release_id`, 세션·요청마다 기록, main은 승인 ID일 때만 |
| 데이터 분리 | pilot/main 구분 + restricted(원문)/analysis(가명화)/blind(별도) |

## 3. 변경된 파일과 주요 코드

**신규 (webapp-gpt/)**
- `worker/index.js`(전면 재작성), `request.js`, `prompts.js`, `validate.js`, `evidence.js`, `firestore.js` — 서버 권위 생성
- `content/controls.json`(고정 통제), `content/pilot-acceptance.json`(전부 null: 연구자가 확정)
- `scripts/research/release-manifest.mjs`, `probe-model.mjs`, `eval-repeat.mjs`, `blind-export.mjs`, `score-coding.mjs`, `export-research.mjs`, `scripts/research/lib/{stats,csv,blind,research-export}.mjs`
- `src/admin/readiness.ts`, `ReadinessPanel.tsx`, `src/release.json`, `release-manifest.json`, `eval/fixtures.json`
- `docs/1_시스템구조.md`, `docs/*.md`(8개 + 자동 생성 diff)
- 테스트: `worker-control`, `readiness`, `blind-coding`, `research-export`, `release-security`, `condition-diff`, `eval-runner`

**수정**: `src/llm.ts`(요청 단순화), `Discussion.tsx`(서버 응답·로그·노출 확인·fallback), `data.ts`(기록 필드, 개입 지연, 로그 저장), `logic.ts`(Msg 필드), `Admin.tsx`(점검 패널, main 전환 차단), `firestore.rules.template`(append-only, main 릴리스 조건), `check-security.mjs`, `package.json`(build가 manifest 생성), `worker/README.md`, `.gitignore`.

**핵심 코드 위치**
- 클라이언트가 읽는 필드는 role/round/lastSeq뿐: `worker/index.js`(`tests/release-security.test.ts`가 강제)
- 조건별 마무리 문장 부착: `worker/index.js`(`display = [head, body, closing]`)
- 보안 규칙: `firestore.rules.template`의 `releaseOk()`, `llmLog`, `displayLog`

## 4. 실제 테스트 결과 및 검증 근거

| 검증 | 명령 | 결과 |
|---|---|---|
| 전체 단위·통합 | `npx vitest run` (webapp-gpt) | **196 통과 / 2 의도적 건너뜀(평가 실행기, 문서 생성) / 실패 0** |
| 타입·빌드 | `npm run build` | 통과 |
| 릴리스 최신성 | `node scripts/research/release-manifest.mjs --check` | `6a9179e89b0d760a` 일치 |
| Worker 번들 | `npx wrangler deploy --dry-run` | 번들 성공(배포 안 함) |
| 반복 평가 파이프라인 | `node scripts/research/eval-repeat.mjs --mock --reps 2 --limit 40` | 정상 동작(가짜 모델: 품질 검증 아님) |
| 보안 규칙(실제 Firebase) | 별도 **테스트 프로젝트** `ai-mod-gpt-test-a7ef32`에 규칙 배포 후 `check-security.mjs` | pilot: 전부 통과(llmLog/displayLog 추가만 가능·id 불일치 거절·releaseId 불변). main: 승인되지 않은 릴리스 거절, 승인+readiness면 허용, readiness 꺼짐이면 거절 |
| Worker의 Firestore REST 읽기(실제) | 테스트 프로젝트에 합성 참가자 생성 후 `worker/firestore.js` 호출 | 기록 디코딩·라운드별 정렬·유니코드 정상, 타인 기록은 읽기 불가 |

테스트가 다루는 항목(요약): 세 조건 요청 동일, 토론자에 조건 미전달, 클라이언트의 모델/프롬프트/조건 변조 무시, 주입 문구 구획, 인증(무토큰·타인 uid·단계·Origin), 개입 once/시점, 동일 요청 중복, 잘못된 JSON·근거 ID·잘림·거부·길이·유출·5xx·4xx·타임아웃·모델 불일치·조건 간 동일 재시도, 긴 이력 절단 기록, main 릴리스 차단, 로그 완전성·서명·변조 탐지, 가명화본에 이름/원문 없음, 저장소·번들 비밀정보 검사, 코더 일치도 계산.
제가 만든 테스트 프로젝트 합성 참가자는 모두 삭제했고 설정도 닫아 두었습니다. **운영(`ai-mod-gpt-29227f`)에는 아무 것도 배포·변경하지 않았습니다.**

## 5. CHI 심사에서 방어할 수 있는 항목과 그 근거

| 심사 질문 | 방어 가능한 내용 | 근거 |
|---|---|---|
| 스탠스 효과로 볼 수 있나? | 모델 입력이 세 조건에서 바이트 동일, 차이는 고정 문장 1개 | `condition-diff.generated.md`, 테스트 75건 |
| 개입 시점은 누가 정하나? | 서버가 once·시점·최소 발화를 강제하고 지연을 기록 | Worker 테스트, `interventionDelayMs` |
| 정확한 모델은? | 요청 ID `gpt-6.2-sol`, 응답 ID가 다르면 거절·기록 | 코드. **스냅샷 여부는 미확인으로 명시** |
| 비결정성·모델 변경 | 결정성 주장 안 함, 요청 해시·모델 ID·지문 기록, 반복 평가로 잔여 변동 보고 | `eval-repeat.mjs`, 한계 §1 |
| 실제 노출 자극 복원 | 프롬프트·원 응답·검증·표시문·노출 확인을 gen_id로 연결, 변조 탐지 | `export-research.mjs`, 테스트 |
| 실패·제외 | 공통 정책, 모든 시도 보존, 라운드 플래그, ITT 기본 | `2_데이터와_장애대응.md` |
| 외부 전송 데이터 | 전송/미전송 항목 문서화 | `experiment-baseline.md` §4 |
| 재현성·일반화 | 릴리스 해시, 합성 평가 세트, 한계 명시 | `3_평가와_논문방어.md` |

심사자에게 영문 Methods/Limitations 초안과 질문별 증거 표(`3_평가와_논문방어.md`, V/M/U 표기)를 그대로 사용할 수 있습니다. 확인되지 않은 값은 UNVERIFIED/PENDING으로 표시했습니다.

## 6. 아직 해결하지 못한 한계 및 연구자가 직접 해야 하는 사항

**한계 (정직하게)**
1. 실제 GPT-6.2 Sol 출력은 **한 번도 평가하지 않았습니다**(전부 목). 스냅샷/별칭, 지원 파라미터, 지문 반환 여부, 응답 품질, 지연, 유효 응답률은 미지.
2. 조작 지각이 미검증이고, 현재 승인 설문에는 **조작 확인·AI 정체 인식 문항이 없습니다**(trust 3 + communication 3). 추가는 연구자 승인 사항입니다.
3. 토론자의 논거 문장은 검토되지 않은 초안이고, 거짓 주장을 편드는 논거라 "사실 정확성 vs 지정 입장" 충돌이 구조적으로 존재합니다.
4. 타이머·턴 진행·메시지 기록은 여전히 브라우저에서 합니다. 서버는 중재자 시점만 재검사하고, 다른 텍스트 기록은 **막지는 못하고 탐지**만 합니다.
5. 모델 ID 불일치/지문 변경 시 **모집을 자동 중지하지 못합니다**(Worker에 Firestore 쓰기 권한이 없음). 어드민 점검/보고서로 감지합니다. 지문이 없으면 업데이트를 감지할 수 없습니다.
6. 요청 속도 제한은 Worker 인스턴스별 메모리 방식이라 비용 상한이 아닙니다 → OpenAI 월 한도 설정 필요.
7. 프로토콜 문서 충돌: `gptprotocol.md`는 신념·판단 변화를 범위에서 제외하지만 구현은 이를 주 결과로 측정합니다(후속 개정 기준). 확정 필요.
8. 토론 중 입장 변경·양측 동의 시 처리 규칙은 미확정(현재: 지정 입장 유지하며 명시적 변경은 인정).
9. 어드민 준비 점검 화면과 Worker 실제 배포 경로는 브라우저·배포 환경에서 실행해 보지 않았습니다.
10. 서명 키(`LOG_SIGNING_KEY`) 미설정 시 기록 서명이 null입니다.

**연구자가 해야 할 것 (최소 목록, 순서대로)**
1. 미확정 프로토콜 값 결정(표본 크기·설계·라운드·언어·시간·지표·코딩·설문), IRB가 이 구성(AI 정체 숨김·외부 LLM 전송)을 승인했는지 확인, 어드민에 연구자·연락처·IRB 번호·보유기간 입력.
2. `OPENAI_API_KEY=… node scripts/research/probe-model.mjs --yes` 실행 → 결과로 `content/controls.json` 확정(새 릴리스).
3. OpenAI 계정의 데이터 보존 설정·월 사용 한도 확인, GitHub 저장소 비공개.
4. 비밀 설정: `npx wrangler secret put OPENAI_API_KEY`, `npx wrangler secret put LOG_SIGNING_KEY` (명령에 키를 쓰지 말 것). Worker 배포 → 호스팅 배포(`npm run deploy`). 그 전에는 지금 운영 중인 이전 버전이 계속 동작합니다.
5. 근거집(`worker/evidence.js`) 검토, `content/pilot-acceptance.json` 기준 확정.
6. 실제 평가: `node scripts/research/eval-repeat.mjs --dry-run --reps 3` → `--live --yes --reps 3 --limit 20 --max-calls 200` → `blind-export.mjs` → 코더 2명 → `score-coding.mjs`.
7. 참가자 파일럿(조작 지각·AI 정체·사용성은 면담 또는 승인된 문항으로).
8. 어드민 "본 실험 준비 점검"에서 연구자 항목 체크 → "이 빌드를 본 실험용으로 동결·승인" → "본 실험 허용" → 데이터 구분 main 저장.
9. 제외 기준을 사전 정의.

**절차 명령 모음**
- 파일럿 평가: 위 6번. 로그 내보내기: `EXPORT_SALT=… node scripts/research/export-research.mjs --report`
- 릴리스: `node scripts/research/release-manifest.mjs`(빌드 때 자동), 확인 `--check`
- 보안 점검: `node scripts/ops/check-security.mjs`(모집이 열려 있어야 하며 점검용 참가자 1명 생성)

## 최종 판정: `BLOCKED` for main study / `READY_FOR_PILOT`은 배포와 모델 확인(2번, 4번) 이후

사람 평가·IRB 확인·모델 스냅샷 확인·실제 호출 검증이 남아 있어 본 실험 준비 완료로 판정하지 않습니다. 이 구현은 코드·테스트·로그로 입증 가능한 범위까지이며, 구현하지 않았거나 검증하지 않은 항목은 위에 명시했습니다.
