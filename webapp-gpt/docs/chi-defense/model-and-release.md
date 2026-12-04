# Model and release

| Item | Value | Status |
|---|---|---|
| Provider / endpoint | OpenAI · `https://api.openai.com/v1/chat/completions` | known from code |
| Requested model id | `gpt-6.2-sol` (researcher's choice, fixed) | known |
| Snapshot or alias | `UNVERIFIED_ALIAS_ASSUMED` | **UNVERIFIED** — run `OPENAI_API_KEY=… node scripts/probe-model.mjs --yes`, then edit `content/controls.json` (this changes the release id) |
| Response model id | recorded per attempt in `llmLog.attempts[].response_model_id`; the Worker rejects responses whose id does not start with `gpt-6.2-sol` | enforced in code; no live observation yet |
| `system_fingerprint` | recorded if returned, else `not_returned_by_provider` | unknown whether this model returns it |

## Parameters: sent vs not sent
| Parameter | Sent? | Reason |
|---|---|---|
| `model` | yes | env `MODEL` (server-side) |
| `max_completion_tokens` | yes (debater 1000, moderator 1500) | needed for a reasoning model; the length target is enforced by validation |
| `reasoning_effort` | only if env `REASONING_EFFORT` is set (same for all) | support unverified; unset by default |
| `temperature`, `top_p`, `seed`, `response_format`, `tools`, `stream` | **no** | support unverified (probe script tests each); streaming is off so unvalidated text is never shown |

Consequence: outputs are not reproducible; the study reports residual variance (`eval-repeat.mjs`) instead of claiming determinism.

## Release manifest
`node scripts/release-manifest.mjs` writes `release-manifest.json` with SHA-256 per file and per group: prompts (`worker/prompts.js`, `validate.js`), worker, evidence (`worker/evidence.js`, dialogue/claims), controls (`controls.json`, `pilot-acceptance.json`), protocol content, UI/logic (`src/**`), Firestore rules template, `package-lock.json`. `release_id` = hash of the group hashes (content only). Commit hash and dirty flag are recorded for information only.
- Every request record stores `release_id`, prompt template hash, request hash, parameters.
- Every participant record stores `releaseId` and a `configSnapshot` at join.
- **Main-study block (enforced twice):** Firestore rule `releaseOk()` refuses to create a `main` participant unless `releaseId == config/public.approvedReleaseId` and `readinessOk == true`; the Worker returns 423 for `main` participants if its own release id ≠ the approved one. The admin approves a release via "동결·승인" and can allow main only if every readiness check passes.
- `npm run build` regenerates the manifest; `tests/release-security.test.ts` fails if it is stale.
- Verified on the separate test Firebase project (see `evidence-index.md`): main participant creation allowed only with the approved id and `readinessOk=true`.

## Detecting provider changes
- Model-id mismatch: attempt rejected (`model_mismatch`), counted by the admin panel; a mismatch makes the readiness check fail.
- Fingerprint change: the admin panel counts distinct fingerprints; >1 fails the check. **Limit:** the Worker cannot pause recruitment by itself (it has no write access to Firestore); the admin must have the page open or run `export-research.mjs --report`. If the provider returns no fingerprint, silent updates cannot be detected; this is reported as a limitation.
- Old data keep their original release id and model id; nothing is rewritten.

## Change log
| Date | Release | Change |
|---|---|---|
| 2026-12-05 | see `release-manifest.json` | server-authoritative Worker, validation, logging, release freeze (this work). Not deployed. |
