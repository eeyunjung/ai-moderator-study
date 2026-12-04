# Evidence index (reviewer question → evidence)

Legend: **V** = verified by an executed test or check in this work; **M** = verified only with a mock model/synthetic data; **U** = not verified / needs researcher or live run.

| Reviewer question | Evidence (code · test · log field) | Status |
|---|---|---|
| What exactly is the model? | `content/controls.json` (requested id), `worker/index.js` (id check on every response), log `requested_model_id`, `attempts[].response_model_id`; `docs/chi-defense/model-and-release.md` | id check: **M**; snapshot identity: **U** (`probe-model.mjs` not run) |
| Why can differences be attributed to stance? | Identical request across conditions: `tests/worker-control.test.ts` ("바이트 단위로 같다"), `tests/condition-diff.test.ts` (75 cases), `condition-diff.generated.md`; single varying sentence in `content/moderator.json`/`ko.json` | **V** for input equivalence; perceived stance **U** |
| Who decides intervention timing? | Server re-check `worker/index.js` (425/409), `moderatorReady` in `src/logic.ts`; tests "개입 시점·횟수는 서버가 정한다"; log `interventionEarliestAt/ActualAt/DelayMs` | **V** (mock) |
| How are non-determinism and model changes handled? | No sampling params claimed; per-request `request_hash`, `response_model_id`, fingerprint (+reason); readiness checks; `eval-repeat.mjs` residual-variance report; limitations §1 | design **V**; live variance **U** |
| How were factual errors and style differences evaluated? | Codebook + blind export + scoring (`scripts/blind-export.mjs`, `score-coding.mjs`, `tests/blind-coding.test.ts`); hard checks in `worker/validate.js` | tools **M**; human coding **U** (not done) |
| Can the exposed stimulus be reconstructed? | `llmLog` (prompt, raw response, attempts, validation), `messages`, `displayLog`; `scripts/export-research.mjs` joins them; `tests/research-export.test.ts` (real Worker records → export, tamper/ack/signature checks) | **M**; real-display rate **U** |
| How are failures and exclusions handled? | `failure-sop.md`; tests under "출력 검증과 실패 처리" (JSON, evidence id, truncation, refusal, length, leakage, 5xx/4xx, timeout, model mismatch, equal policy across conditions); round flags in `rounds.jsonl` | **M**; exclusion rules **U** (researcher) |
| What is sent to external vendors? | `docs/experiment-baseline.md` §4; `worker/request.js`; consent text discloses the transfer; test "요청 입력 어디에도 조건 이름…" | **V** (code); provider retention **U** |
| Can the study be reproduced / how far does it generalise? | `release-manifest.json`, `eval/fixtures.json`, scripts, public package list in README; limitations §8 | **V** for artefacts; reproducibility of outputs not claimed |
| Client cannot tamper with condition/model/prompt | `tests/worker-control.test.ts` "서버 권위", `tests/release-security.test.ts` (only role/round/lastSeq read), `worker-auth.test.ts` (no token, other uid, wrong stage, bad origin) | **V** (mock Firestore) + real-Firestore read path **V** (below) |
| Duplicate speech / reassignment on refresh | deterministic `gen_id` + cache test; message ids `t{round}_{seq}` with create-only rule; assignment unchanged (existing slot logic) | idempotency **M/V (rules)**; concurrent-isolate race **U** |
| Secrets not exposed | `tests/release-security.test.ts` (repo scan, wrangler.toml, built bundle) | **V** |
| Main study blocked without approval | Firestore rule `releaseOk()`, Worker 423, `tests/readiness.test.ts` | rules **V on the test Firebase project** (below); UI flow **U** |

## Checks run against a real (test) Firebase project `ai-mod-gpt-test-a7ef32` (synthetic participants only, cleaned afterwards)
- New rules deployed there only. `check-security.mjs` in `pilot`: all checks passed, including llmLog/displayLog append-only, mismatched ids denied, `releaseId` immutable.
- `phase=main`: unapproved release id denied; approved id with `readinessOk=true` allowed; `readinessOk=false` denied.
- Worker's Firestore REST reading (`worker/firestore.js`) against the real project: participant record decoded correctly (maps, arrays, integers, strings, timestamps), `runQuery` returned only the requested round in order, unicode intact, another user's record unreadable (→ Worker answers 401).
- Not done: live OpenAI call, deployed Worker end-to-end, deployed hosting (production untouched).
