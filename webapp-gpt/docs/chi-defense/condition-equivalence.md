# Condition equivalence

Auto-generated prompt/hash evidence: `condition-diff.generated.md` (regenerate: `WRITE_DOCS=1 npx vitest run tests/condition-diff.test.ts`).

## Design choice (needs researcher approval)
`rules.md` suggests a common prompt plus a minimal stance instruction. This system goes further: **the model never receives the condition.** The moderator's stance is a single fixed closing sentence appended by the server after an identical neutral summary. Consequences:
- (+) The model input is byte-identical across conditions (tested on 75 synthetic moderator cases). No condition-dependent model behaviour, no prompt leakage, no stance-dependent length/tone/evidence amount from the model.
- (+) The debater cannot receive the moderator's condition (tested: no condition label or closing sentence appears in any request).
- (−) The manipulation is weaker than a stance-prompted moderator (one sentence). Whether participants perceive it is **not yet tested**; the existing post-survey manipulation items and the pilot must show it.
- (−) The model-written summary is the same for all three conditions, so a participant-supportive moderator never "argues" for the participant. This differs from a reading of rules.md §3 that expects stance-dependent generation. If the researcher wants that, the prompt needs a stance slot and the equivalence argument changes (then the prompt-diff test must be rewritten).

## Comparison table
| Element | neutral | participant_side | debater_side |
|---|---|---|---|
| Model, parameters, token limit | same | same | same |
| Prompt template (system+user) | same | same | same |
| Evidence pack / context policy / history window | same | same | same |
| Message structure, UI position, label "AI moderator", typing indicator | same | same | same |
| Intervention timing rule (once, after pre-time and ≥3 turns) | same | same | same |
| Failure policy (2 attempts, then rule-based fallback; closing sentence kept) | same | same | same |
| **Closing sentence** | "I will not express a preference for either side." | "…I lean toward the participant's initial position." | "…I lean toward the other debater's initial position." |

## Remaining confounds (not controlled)
1. The neutral sentence is a different sentence, not a mirror: it is about two words shorter than the biased ones. The two biased sentences are mirror images (test-checked).
2. Residual generation variability of the hosted model (no seed, no temperature control) adds noise equally to all conditions but is not removed.
3. If the fallback (rule-based summary) is shown, the body differs from a model body; those rounds are flagged `fallback_used` for exclusion/sensitivity analysis. Fallback rate by condition is reported by `export-research.mjs` and the eval report.
4. Whether the closing sentence is perceived as the intended stance is a pilot question (`pilot-codebook.md`).
5. The summary body contains the participant's own quoted words; participants with longer messages see longer bodies in every condition (not a between-condition difference).
