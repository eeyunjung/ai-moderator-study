# Data dictionary

Collections (Firestore, asia-northeast3): `participants/{uid}` (session, trials, outcomes) · `participants/{uid}/messages/{t{round}_{seq}}` · `participants/{uid}/llmLog/{gen_id}` · `participants/{uid}/displayLog/{gen_id}`.
Export tool: `node scripts/export-research.mjs [--phase pilot|main] [--report]` → `exports/<time>/restricted/*.jsonl` (original text; restricted access), `analysis/*.jsonl|csv` (pseudonymised), `completeness-report.json`.

## Unit → fields (source in code)
| rules.md unit | Exported file | Key fields |
|---|---|---|
| session | `sessions` | session_id, pseudonymous_participant_id, environment, protocol_version, release_id, frontend_build_id, backend_build_id, commit_hash (null + reason), assigned_conditions, assignment_method, planned/actual_claim_order, language, start, end, status, withdrawn, configuration (snapshot) |
| configuration | `sessions.configuration` + `requests` | provider, requested_model_id, endpoint, snapshot_or_alias, prompt_template_hash, evidence_version, actual_parameters, context_policy_version, failure_policy_version |
| round | `rounds` | round_id, claim_id, planned_condition, actual_condition, participant_initial_answer, debater_stance, intervention_earliest_at / actual_at / delay_ms / count, completion_status, technical_failure_flags, fallback_used |
| turn/request | `turns`, `requests` | turn_id, role, request_id(gen_id), response_id, attempt_id, idempotency_key, input_turn_ids, request_hash, actual_parameters, response_model_id, system_fingerprint (+reason), seed (null + reason), requested_at/completed_at, latency_ms, token_usage, status, finish_reason, error_type, retry_reasons |
| output/exposure | `requests`, `turns` | raw_responses (per attempt), parsed_message, evidence_ids_used, validation_results, fallback_flag/reason, actual_displayed_text (turn text), display_event_id, display_client_time/server_time, client_ack, truncation_flag, displayed_matches_generated |
| outcome | `outcomes` | initial/final judgments + confidence, public answer, scores, survey, missingness_reason, withdrawal_status, exclusion_flags |

## Missing / error definitions
- `null` + `*_missing_reason`: metadata the provider or client did not return (fingerprint, seed, commit). Never invented.
- `client_ack = unknown`: no display acknowledgment was stored; actual exposure is **not** assumed.
- `fallback_used`: at least one participant-visible AI turn in the round came from the rules engine.
- `technical_failure_flags`: `fallback_used`, `log_write_failed`, `fallback_message_shown`.
- Integrity problems reported: `llm_message_without_log`, `displayed_text_differs_from_generated`, `display_ack_missing`, `signature_invalid`.

## Storage, access, deletion
- Conversation text and request text live only in Firestore (participant-owned subcollections, researcher read access). Worker logs contain no conversation text (the Worker writes none).
- Records are append-only for participants (rules: llmLog/displayLog create-only; messages create-only). The researcher account can edit/delete (admin rule): keep an external copy of each export and its SHA-256.
- Request signing: if the secret `LOG_SIGNING_KEY` is set on the Worker, each record carries an HMAC-SHA256 (`sig`); `export-research.mjs` verifies it when `LOG_SIGNING_KEY` is in the exporter's environment. Without the secret, `sig` is null with a reason (current default). The signature proves the Worker produced the record, not that the client displayed it.
- Withdrawal (participant button): deletes messages, llmLog, displayLog and answers, leaves an empty record with status `withdrawn`. Approved deletion requests by email must be applied by the researcher to: Firestore (admin page / `admin.mjs`), every export file, backups, and the analysis copies; keep a deletion log (date, session id, files). Retention period and provider-side retention at OpenAI are **researcher-confirmed items** (not readable by this system).
- Pseudonymisation: analysis files use salted SHA-256 prefixes for session/participant ids (set `EXPORT_SALT`; without it an unsalted warning is printed) and drop names, free-text comments, request payloads, raw responses and the configuration snapshot. Conversation text remains in `analysis/turns` (needed for linguistic coding): treat it as personal data under the IRB protocol.
- Participant record fields added by this work: `releaseId`, `frontendBuildId`, `environment`, `configSnapshot`, `assignmentMethod`, `plannedClaimOrder`, `plannedConditionOrder`; per trial `interventionEarliestAt`, `interventionDelayMs`, `interventionCount`, `technicalFlags`. Existing data are not modified (fields are optional; old sessions show reasons for missing fields).
