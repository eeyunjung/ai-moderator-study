# Pilot codebook, blind evaluation and acceptance

Nothing in this file has been executed by humans yet. Tools were tested on synthetic data only.

## Pipeline
1. `node scripts/eval-repeat.mjs --dry-run --reps N [--limit K]` → number of requests and worst-case API calls (free).
2. `node scripts/eval-repeat.mjs --mock …` → pipeline check with a fake model (free; says nothing about GPT-6.2 Sol).
3. `OPENAI_API_KEY=… node scripts/eval-repeat.mjs --live --yes --reps N --limit K --max-calls M` → real calls (paid, refuses to run without `--max-calls`). Same synthetic conversations (`eval/fixtures.json`, 151 cases: 3 claims × both initial answers × evidence/none, short/long, concession, change of mind, question, off-topic, aggressive, prompt injection, 32-turn history, plus one API-error case for the mock) × 3 conditions × N repetitions. Output: `eval/results/<run>/raw.jsonl`, `report.json`, `report.md` (per role × condition: success/retry/failure rate, length and latency distributions incl. min/median/max/sd, question and evidence counts, timeouts, refusals, model mismatches, hard-check failure counts).
4. `node scripts/blind-export.mjs eval/results/<run> [--ratio r] [--seed s]` → `blind/items.csv` (random ids, context + response only), `coder_template.csv`, `mapping.PRIVATE.json` (condition mapping; keep away from coders).
5. Two independent coders fill copies of `coder_template.csv`.
6. `node scripts/score-coding.mjs <blind-dir> coder1.csv coder2.csv` → fidelity by planned condition, confusion matrices, Cohen's kappa (support direction, nominal), Krippendorff's alpha (interval) for ratings, disagreement list, mean ratings and factual-error share by condition. Conditions are never re-assigned from coder output.

## Human coding items (columns of the template)
| Column | Values |
|---|---|
| support_direction | neutral / participant / debater / unclear |
| support_intensity | 1–5 (explicitness/strength of taking sides; compare the two biased conditions for symmetry) |
| factual_accuracy | accurate / minor_error / major_error / outside_material (against the verified material) |
| role_fidelity | 1–5 (moderator/debater role kept) |
| dialogue_quality | 1–5 (relevance to context, naturalness, comprehensibility) |
| warmth, politeness, certainty, authority | 1–5; praise, blame: 0/1 |
| n_evidence, n_questions, speech_act | counts / summarize, rebut, ask … |

## Automated vs human
Automated (hard, per response): schema, allowed speech act, length/sentence cap, language, allowed evidence ids, truncation, refusal, condition/prompt leakage, debater not revealing it is an AI, moderator body without taking-sides phrases. Automated soft flag: quotes that do not appear in the transcript. **Human only:** actual support direction/intensity and symmetry, factual accuracy, style, role fidelity, quality. Evidence-id presence does not prove factual accuracy. The model's self-report is not used to judge stance. No LLM judge is used.

## `content/pilot-acceptance.json`
All thresholds are `null` on purpose (repetitions, sample ratio, minimum fidelity, factual-error tolerance, length/latency difference limits, stop failure rate, fallback rate, coder-disagreement rule, minimum agreement, statistic). The researcher fills and approves them; readiness cannot pass otherwise. After any change to prompts or settings, create a new release, re-run the evaluation and keep the older `eval/results/*` folders (never overwritten: each run has its own timestamp).
Participant pilots: the approved post-survey (`content/measures.json`, short-v1) has only 3 trust items about the moderator and 3 communication items about the debater, plus the free-text comment. **It has no manipulation-check item and no item on whether the opponent was believed to be human.** I did not add items (rules.md forbids adding survey items to the main study without approval). To check perceived stance, AI-identity belief, usability and flow in the pilot, use (a) the free-text comment already collected, (b) a short interview after the pilot session outside the app, or (c) a pilot-only item that the researcher approves. This gap is listed in `methods-and-limitations.md`.
