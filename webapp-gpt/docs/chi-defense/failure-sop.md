# Failure handling and operator SOP

## Per-request policy (`content/controls.json` → `failure_policy`, same for every condition and role)
| Failure | Detected by | Action | Logged as |
|---|---|---|---|
| Timeout (20 s per attempt) | abort | retry once after 500 ms | `attempts[].error=timeout` |
| Provider 5xx / 429 | HTTP status | retry once | `upstream_5xx` / `upstream_429` |
| Provider 4xx other (bad key, bad model) | HTTP status | **no retry** (config problem) → fallback | `upstream_4xx_other` |
| Invalid JSON / wrong schema | strict parser | retry once | `parse_error`, `schema_error` |
| Truncated (`finish_reason=length`), refusal, empty | provider fields | retry once | `truncated`, `refusal`, `empty` |
| Hard validation failure (length, language, evidence id, speech act, leakage, role break, moderator body taking sides) | `validate.js` | retry once | check name in `attempts[].validation` |
| Response model id ≠ expected | model prefix check | retry once; counted for readiness | `model_mismatch` |
| Two attempts failed | — | Worker returns `ok=false`; the browser shows the **rule-based** reply (moderator: rule-based summary + the same condition closing sentence) and flags the round `fallback_used` | `llmLog.status=failed`, message `src=rules`, `fallbackReason` |

No unbounded regeneration; no choosing among valid candidates (first valid attempt is used); no per-condition exceptions (tested: same attempt count for all three conditions). All attempts and raw responses are kept even when not shown. A fallback is shown to the participant, so rounds with fallback are an analysis flag, not a hidden event.

## Logging failures
If the generation record cannot be written to Firestore after 2 tries: in `pilot` the chat continues and the round is flagged `log_write_failed`; in `main` the AI turn is **not shown**, an error asks the participant to reload, and the round is flagged. Display acknowledgments are best-effort; missing ones are reported (`display_ack_missing`) and exposure is then `unknown`.

## Operator actions
| Situation | Do |
|---|---|
| Admin readiness shows model mismatch / more than one fingerprint / failure spike | Close recruitment (`node scripts/admin.mjs close`), export data (`export-research.mjs --report`), do not change code; review with the researcher; resume only on the same approved release or create and approve a new release (earlier data keep their release id) |
| OpenAI outage or key invalid | All AI turns fall back to rules; close recruitment; participants in progress finish with flagged rounds |
| Participant reports a strange message | Note session id and time, export; the full prompt, raw response and validation results are in `llmLog` |
| Main-study sessions blocked (423 / rules) | Release not approved or readiness off: approve the current build in admin, or redeploy the approved build |
| Resume after interruption | Participants reconnect through the same browser; assignment, claim order and condition are stored and are not re-drawn; a repeated request returns the same generation id |

## Exclusion criteria
Pre-approved exclusion rules are **not defined** by this system (researcher decision; list them in the pre-registration). The data provide flags for: technical failure / fallback, log write failure, pilot jump, unapproved release, withdrawal, early exit. Primary analysis should be intention-to-treat by assigned condition; flag-based analyses are sensitivity analyses. Conditions are never re-classified from actual outputs.
