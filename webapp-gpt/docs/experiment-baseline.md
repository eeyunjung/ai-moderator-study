# Experiment baseline (실제 실행 경로 확인)

Date: 2026-12-05 · Scope: `webapp-gpt/` (GPT version). The offline rule-based version `webapp/` is a separate, untouched system.
Everything below was read from the repository code; items I could not verify are marked **UNVERIFIED**.

## 1. Active execution path
| Part | Where | Notes |
|---|---|---|
| Participant UI | `webapp-gpt/src/` (React, Firebase Hosting `ai-mod-gpt-29227f`) | `webapp/archive/live-agents/` exists only in the offline project; it is not built and not used here |
| AI other debater | Cloudflare Worker `worker/index.js` → OpenAI Chat Completions | `role=debater`; participant sees it as "Other debater" (presented as a person) |
| AI moderator | same Worker, `role=moderator` | summary body written by the model; one fixed closing sentence per condition appended by the server |
| Fallback | rule-based engine in `src/debater.ts` / `src/moderator.ts` | used only after the model fails validation twice; flagged per round |
| Database | Firestore (asia-northeast3), anonymous participant auth, one admin account | Spark plan |
| Deployed Worker (before this change) | `ai-moderator-study-gpt-proxy` | took claim/side/state from the client. **This change is not deployed yet.** |

## 2. Model and API
- Requested model id: `gpt-6.2-sol` (researcher's choice). Provider: OpenAI. Endpoint: `https://api.openai.com/v1/chat/completions`. API version: not pinned (OpenAI does not require a version header on this endpoint).
- Snapshot vs alias: **UNVERIFIED**. `scripts/probe-model.mjs` records whether the API resolves the id to a dated snapshot. It has **not been run** (needs the researcher's key; small paid calls).
- Earlier, with the previous Worker, a live pilot call returned a reply and the message was stored with `src=llm`. The response model id was not recorded then, so that does not establish the snapshot.
- Parameters actually sent: `model`, `max_completion_tokens` (debater 1000, moderator 1500), `messages`, and `reasoning_effort` only if the Worker env var is set. `temperature`, `top_p`, `seed`, `response_format`, tools and streaming are **not sent** because support for this model is unverified. Generation is therefore not deterministic.

## 3. Protocol vs implementation
| Item | `gptprotocol.md` | Implementation | Status |
|---|---|---|---|
| Roles/identity | opponent = AI perceived as human; moderator = AI perceived as AI | same (consent discloses deception; debriefing reveals it) | matches |
| Conditions | participant-supportive / neutral / opponent-supportive | `pro_participant` / `neutral` / `pro_debater` | matches |
| Opponent stance | opposite of participant's initial answer | `opposite(initial)`, now decided by the server | matches |
| Moderator intervention | once, after pre-discussion | once; needs `preSec` elapsed and ≥3 participant turns (or 5-min patience); now re-checked by the server | matches |
| Post-intervention discussion | 2–3 min | `postSec` 180 (admin limits 120–180) | matches |
| Private pre/post judgments | protocol §1 excludes belief/judgment change from scope | implemented (private True/False + confidence before and after; public answer after the private final answer; belief change is the primary outcome per HANDOFF) | **conflict between documents; implementation follows the later HANDOFF/DESIGN. Not changed. Researcher must confirm.** |
| Assignment | "pending" in protocol §8 | admin setting: `balanced_between` / `balanced_within` / fixed; slots pre-generated | open: researcher decides |
| Rounds, language, sample size, claim pool, final metrics, coding, survey items | "pending" | defaults only (3 rounds, 3 claims, EN/KO toggle) | open: researcher decides; blocks main-study readiness |
| Mid-chat position change / both agree | not specified | debater acknowledges an explicit change and keeps its assigned side; moderator summary reports the stated change | open: researcher approval needed |

## 4. Information flow to the model
Sent: current claim text, the current round's last ≤30 turns (≤1200 chars each, sequence numbers, speaker labels), the system-computed dialogue state (participant's first answer, current stated position, points they accepted/reasons they gave), for the debater the allowed material for its assigned side, fixed role/format rules.
Not sent: condition, hypothesis, demographics, name, other rounds, private judgments/confidence values, other sessions, consent data. (The participant's *first answer* is sent because it defines the opponent's side; the protocol requires it.)
Flow: browser → Worker (Firebase ID token) → Worker reads the participant's own Firestore record → OpenAI → Worker validates → browser → Firestore.

## 5. Evidence for the above
Code: `worker/index.js`, `worker/request.js`, `worker/prompts.js`, `src/study/Discussion.tsx`, `src/logic.ts` (`moderatorReady`), `content/study.json`. Tests: `tests/worker-control.test.ts`, `tests/condition-diff.test.ts`. Real-Firestore read path checked against the separate test project (see `evidence-index.md`).

## 6. Open items (not decided by this system)
See "Researcher actions" in `docs/chi-defense/methods-and-limitations.md` and the admin "readiness" panel.
