# 폴더 구조 (webapp-gpt)

```
worker/        GPT 호출 서버(프롬프트·검증·인증·개입 규칙): prompts.js, validate.js, index.js …
content/       고정 설정과 문구: controls.json(모델·재시도), moderator.json·ko.json(조건별 문장), pilot-acceptance.json …
src/
  ai/          규칙 기반 대체 응답과 대화 상태 판독 (debater, moderator, dialogueState, llm)
  study/       참가자 화면      admin/ 어드민 화면 (readiness 포함)
scripts/
  ops/         운영: admin, seed, blocks, check-content, check-security
  research/    연구: release-manifest, probe-model, eval-repeat, blind-export, score-coding, export-research (+ lib/)
tests/         자동 테스트           eval/ 합성 평가 대화(fixtures.json)와 결과
docs/          1_시스템구조 · 2_데이터와_장애대응 · 3_평가와_논문방어 · 4_오프라인_토론자정책(참고) · condition-diff.generated
```
(Firebase 설정 파일, package.json, release-manifest.json 등은 도구가 루트에서 찾으므로 그대로 둡니다.)

---

# AI 중재자 실험 웹앱

프로토콜(`../gptprotocol.md`)과 구현의 대응은 `../DESIGN.md`, 인수인계는 `../HANDOFF.md`를 보세요.

## 주소 (두 개)

- 참가자: https://ai-mod-gpt-29227f.web.app (모든 참가자에게 같은 주소)
- 연구자: https://ai-mod-gpt-29227f.web.app/admin (비밀번호는 `ADMIN_LOGIN.txt`, git에는 없음)
- Firebase 프로젝트 `ai-mod-gpt-29227f` (무료 Spark, 결제 계정 없음)

조건은 링크가 아니라 **어드민 설정**으로 고릅니다.

## 언어

- 참가자 화면 최상단에 **English / 한국어** 토글이 있습니다. 처음에는 브라우저 언어를 따르고, 선택은 브라우저에 저장됩니다. 대화·설문 화면, 토론자 발화, 중재자 개입문, 정답 해설이 모두 바뀝니다. 한국어 번역은 `content/ko.json`과 `content/literature-surveys.json`의 `textKo`에 있습니다(**번역은 Claude 초안이라 검수 필요**). 각 메시지에 보낸 시점의 언어가 기록되고(`language` 열), 참가자 기록에는 처음 연 언어가 남습니다.

## 어드민에서 하는 일

1. **실험 설정:** 조건 배정 방식(참가자 간 균등 / 참가자 내 상쇄균형 / 세 조건 중 하나로 고정), 라운드 수(문항은 3개 고정), 개입 전·후 토론 시간(초, 기본 180/180), 데이터 구분(pilot/main, 참가자에게는 보이지 않음), 모집 열기·닫기 → “설정 저장”.
2. **진행 현황:** 조건별 균형표.
3. **모든 데이터:** 참가자 목록, “대화 보기”(개입 전·후 표시).
4. **조건 비교:** 조건별 방향성 신념 변화량과 참가자 내 대응 비교(주요: 토론자 편 − 참가자 편, 기준: 중립).
5. **내보내기:** 라운드별(원본 응답·점수·조건)·대화 로그·참가자(인구통계)·조건 비교 CSV, 전체 백업 JSON.

설정은 새로 들어오는 참가자부터 적용되고, 이미 배정된 참가자는 처음 설정을 유지합니다. 개입 후 시간은 프로토콜대로 120–180초를 지키세요. 시험용 접속이 필요하면 데이터 구분을 pilot으로 바꾼 뒤 하고, 끝나면 main으로 되돌리세요.

## 데이터 구분 (pilot / main)

참가자 기록에는 접속 당시 어드민의 **데이터 구분**이 붙습니다. 참가자 화면에는 파일럿 표시나 건너뛰기 기능이 없습니다. 현재 설정은 **main**이고, 이전 파일럿 데이터는 모두 삭제했습니다. 시험 접속을 해야 한다면 어드민에서 pilot으로 바꾼 뒤 하고, 끝나면 main으로 되돌리고 CSV를 받을 때 구분해서 보세요. `node scripts/ops/admin.mjs wipe --yes`는 참가자 데이터를 전부 지웁니다(되돌릴 수 없음).

## 모집 전 확인 목록

- [ ] IRB 승인 (가상 토론자를 참가자로 소개함)
- [ ] `content/claims.json`: 거짓 주장 18개의 문장은 `scientificquestions.pdf` 원문이고, **참 주장·논거·요약은 초안**입니다. 연구에는 `content/study.json`의 3개(Lightning / Sahara / Everest, 모두 거짓, 출처 검토 완료)만 고정해서 씁니다. 순서만 참가자마다 무작위입니다.
- [ ] 동의서·디브리핑 문구(`src/study/screens.tsx`), 참가 연령(19세 이상), 어드민의 연구자·연락처·IRB 번호
- [ ] 표본 크기, 언어(영어/한국어), 설문 문항 확정(현재 신뢰 3 + 의사소통 3), 한국어 번역 검수
- [ ] 분석 계획 문서(`gptprotocol.md`)를 신념 변화(방향성 신념 변화량이 주요 종속변수) 기준으로 갱신
- [ ] 개입 후 시간 120–180초, 데이터 구분 main

## 콘텐츠 수정

`content/claims.json`의 `true`/`false`는 각 입장의 `[첫 주장, 후속1, 후속2, 후속3, 요약]`입니다. 중재자 문장은 `content/moderator.json`(세 문장 길이 차이 2단어 이내).

```bash
npm run build   # 콘텐츠·균형 검사, 타입 검사, 번들
npm run seed    # Firestore에 업로드
```

수집 중에는 수정하지 않습니다.

## 명령

```bash
npm install
npm run dev                          # 로컬 실행 (배포된 DB를 사용함)
npm test                             # 단위 테스트
npm run deploy                       # 빌드 + 규칙 생성 + 규칙·호스팅 배포
node scripts/ops/check-security.mjs      # 보안 규칙 점검 (모집이 열려 있어야 하고 점검용 참가자 1명이 생김)
node scripts/ops/admin.mjs status        # 현황 (open | close | wipe --yes)
node scripts/ops/seed.mjs --reset-slots  # 배정표를 새로 생성
```

`seed`와 `admin`에는 `ADMIN_LOGIN.txt`가 필요합니다. `firestore.rules`는 `firestore.rules.template`에서 생성됩니다.

## 알아둘 한계

- 서버 코드가 없습니다(무료 요금제). 타이머와 대화 순서는 브라우저가 관리하므로 개발자 도구를 다루는 참가자는 우회할 수 있습니다.
- 가상 토론자는 사전에 쓴 논거만 말합니다. 참가자의 질문에 직접 답하지 못하므로 파일럿에서 눈치채는지 확인하세요(마지막 자유 응답).
- 재참여 방지는 같은 브라우저에 한합니다.
- 이전 버전(음성·사전/사후 판단·번호 등록·실시간 AI)의 코드는 `문서/5_보관/오프라인_옛코드/`에 있습니다. 실시간 AI는 서버와 API 키(유료)가 필요해 쓰지 않습니다.
- 데이터베이스의 `phase`가 없는 기록(이전 버전의 파일럿 약 114건)은 어드민 집계에서 제외되고 백업 JSON에만 들어갑니다.


## 파일럿과 본 실험 데이터 관리 (GPT 버전)
- 모든 참가자 기록에는 접속 당시 어드민의 **데이터 구분(pilot/main)**이 붙습니다. 같은 DB에 쌓이지만 어드민 “보기”와 CSV 파일 이름(`trials_pilot_날짜.csv`, `trials_main_…`)으로 나눠 받습니다.
- **파일럿 데이터는 지우지 않습니다.** main으로 바꿔도 이미 쌓인 pilot 기록은 그대로 남습니다. 지우는 것은 `node scripts/ops/admin.mjs wipe --yes`뿐이며 자동으로 실행되지 않습니다.
- 파일럿 참가자는 화면 왼쪽 아래 **PILOT 이동 메뉴**로 원하는 단계로 건너뛸 수 있습니다. 건너뛰면 임의 응답이 채워지고 `pilot_jumped`가 기록됩니다. 어드민의 “이동한 기록 제외” 체크로 분석에서 뺄 수 있습니다.
- **본 실험 전환:** (1) 어드민에서 pilot 기록을 CSV/JSON으로 백업 (2) `node scripts/ops/seed.mjs --reset-slots`로 배정표를 새로 생성(파일럿 참가자가 쓴 칸과 섞이지 않게; 기존 기록은 지워지지 않음) (3) 데이터 구분을 main으로 저장 → 메뉴가 화면에서 사라짐 (4) 모집 열기. 이동 메뉴 코드는 `src/study/PilotMenu.tsx`, `Study.tsx`의 PilotMenu 한 줄, `data.ts`의 `pilotJump`이며 본 실험 전에 지워도 됩니다.

---

## AI proxy (Cloudflare Workers, free plan)

1. `cd webapp/worker && npx wrangler login`
2. Edit `wrangler.toml`: put the participant site origin in `ALLOWED_ORIGINS` and an OpenAI model name in `MODEL` (list the names your key can use with `curl https://api.openai.com/v1/models -H "Authorization: Bearer $KEY"`).
3. `npx wrangler secret put OPENAI_API_KEY` (paste the OpenAI key; it is never stored in git).
4. `npx wrangler deploy` → note the `https://...workers.dev` URL.
5. In `webapp/`, create `.env.production` with `VITE_AI_PROXY_URL=<that URL>`, then `npm run build` and deploy hosting.

If the proxy is missing, slow (>12 s) or fails, the site falls back to the rule-based replies and records `ai_source = rules`.
Set a spending limit on the API key in the provider console before collecting data.

### Access protection (server side)
Every request must carry the participant's Firebase login token (`Authorization: Bearer …`). The Worker forwards that token to Firestore and reads the caller's own participant record; Firestore security rules verify the token and ownership. A record exists only if the person gave consent while the study was open, and the call is allowed only while its `status` is `rounds` (during a discussion). Anything else gets 401 and OpenAI is never called. Origin/CORS is only a second layer, because `curl` can fake it. Per-participant limit: 12 calls per minute. Tested in `tests/worker-auth.test.ts`.

### Safe test sequence (test Worker only)
1. `npx wrangler deploy --env test` (works without any secret; calls fail with 401/500 until a key is set)
2. `npx wrangler secret put OPENAI_API_KEY --env test`
3. Build the site locally with `VITE_AI_PROXY_URL=<test worker url>` and run it on `localhost:4173`; temporarily set the data phase to `pilot` and open recruitment, run test chats, then delete the test participants and close recruitment again.


### 서버 권위 Worker (rules.md 반영판)
- 클라이언트는 `{role, round, lastSeq}`만 보냅니다. 조건·주장·입장·기록·프롬프트·모델은 Worker가 참가자 본인의 Firestore 기록에서 읽습니다.
- 비밀: `npx wrangler secret put OPENAI_API_KEY` (필수), `npx wrangler secret put LOG_SIGNING_KEY` (선택: 생성 기록 서명). 명령어에 키를 쓰지 마세요.
- 배포 전 점검: `node scripts/research/release-manifest.mjs && npm test && npx wrangler deploy --dry-run --env ""`.
- 배포 순서: Worker 먼저(`npx wrangler deploy`), 그다음 secret, 그다음 호스팅(`npm run deploy`). 운영 배포는 연구자가 직접 합니다.
- 응답 모델 ID는 `gpt-6.2-sol`로 시작해야 합니다(아니면 거절). 스냅샷 확인: `OPENAI_API_KEY=… node scripts/research/probe-model.mjs --yes`.
