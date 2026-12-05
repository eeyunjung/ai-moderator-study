# Research Protocol: Effects of AI Moderator Stance on Conversational Behavior

## 1. Research Objective

의견이 상반되는 두 토론자 간 대화에서 AI 중재자의 지지 방향이 실제 참가자의 의견 방어 행동, 대화 패턴 및 언어적 표현에 미치는 영향을 분석한다.

### Research Question (RQ)

AI 중재자의 지지 방향(참가자 지지, 중립, 상대 토론자 지지)에 따라 참가자의 토론 행동과 언어적 표현에 어떠한 차이가 나타나는가?

### Hypothesis (H1)

AI 중재자가 상대 토론자를 지지할 경우, 참가자는 자신의 의견을 더욱 적극적으로 방어할 것이다.

### Research Scope

- 분석 대상: 참가자의 행동적·언어적 변화
- 제외 대상: 신념 변화, 의견 변화, 사전·사후 판단 변화

## 2. Experimental Setup

### Environment

- Interface: Text-based chat
- Discussion topic: Scientific claims
- Interaction structure: Triadic discussion

### Agents

| Agent | Actual identity | Perceived identity |
|---|---|---|
| Participant | Human | Human |
| Opponent | AI | Human |
| Moderator | AI | AI |

- 가상 토론자는 참가자의 초기 입장과 반대되는 입장을 유지한다.
- 참가자는 실험 중 가상 토론자를 실제 인간으로 인식한다.

## 3. Independent Variable (IV)

AI Moderator Stance

| Condition | Description |
|---|---|
| C1: Participant-supportive | 참가자의 의견을 지지 |
| C2: Neutral | 어느 쪽도 지지하지 않음 |
| C3: Opponent-supportive | 상대 토론자의 의견을 지지 |

## 4. Experimental Procedure

1. Initial Response
   - 과학적 주장에 대한 초기 입장 선택
   - Response options: True / False
   - "I don't know" 선택지 제외
   - 초기 응답은 토론 상대의 반대 입장 설정에 활용

2. Pre-intervention Discussion
   - 참가자와 가상 토론자 간 토론 진행

3. AI Moderator Intervention
   - 배정된 실험 조건에 따른 중재 발언 제시

4. Post-intervention Discussion
   - 기존 토론을 2~3분간 지속

5. Post-experiment Survey
   - AI 중재 경험 평가

6. Debriefing
   - 가상 토론자의 실제 정체 공개

## 5. Dependent Variables (DV)

아래 세부 지표는 분석 후보이며, 최종 코딩 기준은 미확정 상태이다.

| Variable | Candidate metrics |
|---|---|
| Opinion Defense | 반박 빈도, 근거 제시, 기존 주장 반복 |
| Tone | 단호함, 공격성, 완곡함 |
| Wording | 강조 표현, 확신 표현, 불확실성 표현 |
| Writing Style | 발화 길이, 문장 구조, 문장부호 |
| Conversation Pattern | 발화 빈도, 질문 빈도, 상대 의견 수용 및 반박 |

## 6. Data Collection and Analysis

### Data Sources

- Pre-intervention chat logs
- Post-intervention chat logs
- Post-experiment survey responses

### Analysis

- AI 중재자 개입 전후의 대화 행동 비교
- 실험 조건 간 행동적·언어적 차이 비교
- 사전에 정의된 연구 질문, 가설 및 코딩 기준에 기반한 분석

### Analysis Principles

- Hypothesis-driven analysis
- Predefined coding criteria
- Avoid relying solely on bottom-up pattern discovery

## 7. Experimental Controls

| Control variable | Control strategy |
|---|---|
| Discussion topic | 난이도와 특성이 유사한 과학적 주장 사용 |
| Language | 단일 언어 사용 |
| Initial response | True / False로 제한 |
| Opponent behavior | 반대 입장 및 발화 전략의 일관성 유지 |
| Moderator behavior | 지지 방향 외 발화 길이, 어조, 개입 시점 통제 |
| Task allocation | 조건별 동등한 과제 구성 및 제시 순서 통제 |
| Measurement instruments | 유사 선행 연구의 설문 및 분석 체계 활용 |

## 8. Pending Decisions

다음 항목은 아직 확정되지 않았다.

- Sample size
- Between-subjects vs. within-subjects design
- Number of rounds and repetitions
- Experimental language: Korean or English
- Pre-intervention discussion duration
- Scientific claim pool
- Condition allocation and counterbalancing
- Final behavioral and linguistic metrics
- Coding framework
- Post-experiment survey items

## 9. Ethical Considerations

- 가상 토론자의 정체를 숨기는 실험 설계에 대한 IRB 검토
- 실험 종료 후 deception에 대한 debriefing 진행
- 참가자 대화 로그의 개인정보 보호

## 10. Design Status

- Research objective: Defined
- Research question: Defined
- Experimental conditions: Defined
- Hypothesis: Proposed
- Experimental procedure: Drafted
- Dependent variables: Candidate metrics
- Detailed implementation: Pending
- Ethical approval: Not confirmed
