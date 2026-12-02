# AI 중재자 실험 웹앱

프로토콜(`../gptprotocol.md`)과 구현의 대응은 `../DESIGN.md`, 인수인계는 `../HANDOFF.md`를 보세요.

## 주소 (두 개)

- 참가자: https://ai-moderator-study-ed7da2.web.app (모든 참가자에게 같은 주소)
- 연구자: https://ai-moderator-study-ed7da2.web.app/admin (비밀번호는 `ADMIN_LOGIN.txt`, git에는 없음)
- Firebase 프로젝트 `ai-moderator-study-ed7da2` (무료 Spark, 결제 계정 없음)

조건은 링크가 아니라 **어드민 설정**으로 고릅니다. 파일럿도 참가자 주소로 직접 해 보면 됩니다.

## 어드민에서 하는 일

1. **실험 설정:** 조건 배정 방식(참가자 간 균등 / 참가자 내 상쇄균형 / 세 조건 중 하나로 고정), 라운드 수, 개입 전·후 토론 시간(초), 데이터 구분(pilot/main), 모집 열기·닫기 → “설정 저장”.
2. **진행 현황:** 조건별 균형표.
3. **모든 데이터:** 참가자 목록, “대화 보기”(개입 전·후 표시).
4. **내보내기:** 라운드별·대화 로그·참가자 CSV, 전체 백업 JSON.

설정은 새로 들어오는 참가자부터 적용되고, 이미 배정된 참가자는 처음 설정을 유지합니다. 빠르게 시험하려면 시간을 20–30초로 줄이고 pilot으로 두세요. 본 실험 전에 반드시 개입 후 120–180초로 되돌립니다.

## 파일럿 후 본 실험으로

1. 어드민에서 CSV와 JSON 백업을 받습니다.
2. `node scripts/admin.mjs wipe --yes` (참가자 데이터 전부 삭제, 되돌릴 수 없음) 또는 pilot 데이터를 남겨 두고 구분만 main으로 바꿉니다.
3. 데이터 구분을 main으로 바꾸고 모집을 엽니다.

## 모집 전 확인 목록

- [ ] IRB 승인 (가상 토론자를 참가자로 소개함)
- [ ] `content/claims.json`: 거짓 주장 18개의 문장은 `scientificquestions.pdf` 원문이고, **참 주장·논거·요약은 초안**입니다. 연구에는 `content/study.json`의 8개만 씁니다(출처 검토 완료).
- [ ] 동의서·디브리핑 문구(`src/study/screens.tsx`), 참가 연령(19세 이상), 어드민의 연구자·연락처·IRB 번호
- [ ] 표본 크기, 언어(영어/한국어), 최종 설문 문항 확정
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
node scripts/check-security.mjs      # 보안 규칙 점검 (모집이 열려 있어야 하고 점검용 참가자 1명이 생김)
node scripts/admin.mjs status        # 현황 (open | close | wipe --yes)
node scripts/seed.mjs --reset-slots  # 배정표를 새로 생성
```

`seed`와 `admin`에는 `ADMIN_LOGIN.txt`가 필요합니다. `firestore.rules`는 `firestore.rules.template`에서 생성됩니다.

## 알아둘 한계

- 서버 코드가 없습니다(무료 요금제). 타이머와 대화 순서는 브라우저가 관리하므로 개발자 도구를 다루는 참가자는 우회할 수 있습니다.
- 가상 토론자는 사전에 쓴 논거만 말합니다. 참가자의 질문에 직접 답하지 못하므로 파일럿에서 눈치채는지 확인하세요(마지막 자유 응답).
- 재참여 방지는 같은 브라우저에 한합니다.
- 이전 버전(음성·사전/사후 판단·번호 등록·실시간 AI)의 코드는 `archive/`에 있습니다. 실시간 AI는 서버와 API 키(유료)가 필요해 쓰지 않습니다.
- 데이터베이스의 `phase`가 없는 기록(이전 버전의 파일럿 약 114건)은 어드민 집계에서 제외되고 백업 JSON에만 들어갑니다.
