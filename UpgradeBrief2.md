# Task: Improve offline debate-agent responsiveness and moderator summary fidelity

## Goal

Improve the existing debate study application so its debate participant and AI moderator respond more appropriately to the conversation, without calling any external AI or language-model service at runtime.

The pilot surfaced these issues:

1. The AI debater did not respond appropriately when the participant conceded or changed their mind.
2. The AI debater repeated arguments, making the exchange feel unnatural and creating pressure through repetition.
3. The moderator appeared to summarize the participant's position incorrectly at least once.
4. The participant wanted evidence for factual scientific claims and felt that unsupported disagreement was unproductive.
5. The participant mainly experienced the moderator as a pause and recap; differences between moderator conditions were not very noticeable.
6. The participant sometimes interpreted the moderator's assigned stance as an accurate reading of the discussion, and it increased their confidence—even when that confidence was misplaced.
7. Some pilot transcript text is noisy and may contain speech-recognition errors. Do not treat every transcript phrase as a verified system behavior. Inspect the actual application code and any available chat logs.

## Non-negotiable constraints

- Do not add calls to OpenAI, Anthropic, Google, or any other external model or AI API.
- Do not add API keys, server functions, paid services, or new cloud infrastructure.
- Do not make participant messages leave the existing application.
- Keep the application compatible with the current Firebase Spark setup.
- Do not deploy, change production settings, alter recruitment status, or delete/modify participant data.
- Do not change the study's research question, experimental conditions, claim order, moderator intervention timing, survey items, consent/debrief flow, or outcome measures unless the researcher explicitly requests it.
- Preserve the existing moderator stance manipulation and the current rule that the debater takes the side opposite the participant's initial judgment, if that remains the active protocol.
- Do not make the agents claim that an assigned stance is objectively correct.
- Do not invent facts, citations, sources, statistics, or arguments.
- Do not infer a participant's current belief solely from ambiguous wording.
- If source files conflict with this brief or with one another, stop and report the conflict before making a protocol-level change.

## First: inspect the actual implementation

Read the current project instructions and relevant files before editing. At minimum, inspect:

- `HANDOFF.md`, if present
- `DESIGN.md`, if present
- `gptprotocol.md`, if present
- `webapp/README.md`
- `webapp/src/debater.ts`
- the moderator implementation and turn-management code
- `webapp/content/dialogue.json`
- Korean dialogue content
- `webapp/docs/ai-policy.md`
- existing tests covering debate responses, moderator timing, and condition behavior

Search the repository to find the actual moderator implementation rather than assuming a filename.

Before editing, summarize:
1. How the current debater chooses a response.
2. How the moderator produces its intervention and summary.
3. Which parts of the pilot problems are confirmed by code and which cannot be confirmed without the original chat logs.
4. Any mismatch between the currently deployed protocol and the documents.

Then make the smallest implementation change that addresses the confirmed issues without changing the experiment.

## Design requirements

### A. Context-aware offline AI debater

Improve the existing rule-based debater using deterministic state tracking and the existing claim-specific content. Do not simulate open-ended language understanding.

Track, within the current claim only:

- participant's initial judgment, if available in the current data model
- the debater's assigned position
- whether the participant has explicitly agreed, disagreed, conceded, changed position, asked a question, or supplied a reason
- argument IDs already used by the debater
- the most recent relevant participant message
- the most recent response/action, if available

Do not carry conversational state or evidence from one claim into another.

Classify participant messages conservatively. Use the existing code conventions and support both English and Korean where the app supports both. Categories may include:

- direct question
- reason or evidence
- counterargument
- explicit agreement
- explicit concession or change of mind
- uncertainty or lack of knowledge
- unrelated or unclear message
- repeated point

Rules:

- Prefer a response to the participant's latest relevant point over a generic prewritten line.
- When the participant asks a direct question, answer it only if the existing claim-specific content contains a supported answer. Otherwise ask a short, neutral clarification or say that the available argument content does not answer it.
- When the participant concedes or changes their mind, acknowledge the change explicitly. Do not respond as though they are still making the same counterargument.
- The debater may retain its assigned position after a concession, but must acknowledge what the participant said and give a different, supported reason if one is available.
- Do not reuse an argument ID within the same claim unless the participant directly asks for it to be repeated. If all supported arguments have been used, acknowledge that and ask a relevant question rather than repeating one.
- Do not use generic praise or social pressure to push the participant toward a side.
- Do not claim the participant changed their mind unless their wording or a recorded answer clearly supports that interpretation.
- For unrelated or ambiguous messages, ask a brief clarification. Do not force the message into the debate topic.
- Preserve the debater's assigned side and all existing condition logic. Do not let the debater switch sides merely because the participant changed their mind.

Use a short response pattern where possible:

1. Acknowledge the specific point, quoting a short phrase from the participant when this can be done faithfully.
2. Respond to that point with one unused, claim-supported argument.
3. Ask at most one relevant question.

Do not mechanically use all three parts when the message is a direct question, a concession, or unclear.

### B. Faithful offline moderator recap

Make the moderator recap source-grounded. It must summarize only what can be traced to actual messages or stored judgments.

Use extractive selection and fixed templates rather than free-form semantic paraphrasing:

- Clearly label who said each point.
- Prefer short, verbatim excerpts from the participant and debater.
- Preserve the original speaker and direction of each claim.
- Do not turn a question into an assertion.
- Do not infer agreement, confidence, or a belief change from tone or ambiguous language.
- Do not present the assigned moderator stance as evidence that the participant or debater is correct.
- If the data do not support a point, say that the point was not clearly stated. Do not fill the gap with a guess.
- If a selected quote is too long, truncate it without changing its meaning and indicate the truncation.
- Ensure each excerpt in the recap can be traced to a message ID or exact source string in the transcript.

The recap should use a structure comparable to:

- “You said: ‘[participant's actual point].’”
- “The other debater said: ‘[debater's actual point].’”
- “I did not find a clearly stated reason for [side],” when supported content is missing.

If the existing study requires a stance-specific moderator sentence, keep the recap itself factually faithful and apply the assigned stance only through the existing, clearly separated condition-specific sentence. Do not change the condition wording without reporting the proposed change first.

If no reliable source sentence exists for one side, do not create one. Use a neutral “not clearly stated” message instead.

### C. Factual support for scientific claims

Inspect the existing claim content and approved argument bank. Use only the facts and arguments already present and reviewed in the repository.

- Do not use internet search or an external fact-checking API at runtime.
- Do not add unsupported facts to make the agent sound persuasive.
- If the participant asks for a source or evidence and the repository has an approved source, use the existing source text or approved citation in the same way across experimental conditions.
- If no approved source is available to the agent, state that the current discussion content does not include a source. Do not fabricate one.
- Keep factual material equivalent across moderator stance conditions so the experiment does not confound stance with evidence quality.

## Experimental validity requirements

- Keep moderator intervention count, timing, and eligibility rules unchanged.
- Keep the participant-facing interface and study flow unchanged unless a confirmed bug requires a minimal correction.
- The neutral, participant-aligned, and debater-aligned conditions must not differ in summary accuracy or factual evidence. Only the already-defined stance component may differ.
- Do not make the moderator's recap more favorable to one side by selectively omitting or distorting the other side's actual message.
- Do not add a new manipulation-check question or survey item without reporting it as a protocol change.
- Do not add extra interventions that could change exposure across conditions.
- Do not change whether participants are told that the debater is human or AI.

## Tests and acceptance criteria

Add or update focused tests using the project's existing test framework. Cover at least:

1. Participant explicitly changes their mind; the debater acknowledges it and does not repeat an old rebuttal.
2. Participant says “you may be right” or the Korean equivalent; the system acknowledges this without incorrectly declaring a complete belief change.
3. Participant asks a direct question; the debater answers only from supported content or asks for clarification.
4. Participant gives a new reason; the debater responds to that reason rather than an unrelated keyword.
5. Participant repeats a point; the debater avoids repeating the same argument.
6. Participant message is unrelated or ambiguous; the system asks a neutral clarification.
7. Moderator recap attributes each quote to the correct speaker.
8. Moderator recap never reverses the participant's or debater's position.
9. Moderator recap uses only text present in the source transcript and never invents missing reasons.
10. Recap content and factual support remain equivalent across stance conditions; only the intended stance component varies.
11. Claim state and used-argument history reset between claims.
12. Korean and English behavior remains consistent with the existing language toggle.

Run only the focused checks needed for the changed logic and the project's existing build check. Do not deploy or modify production data.

## Final report

After implementation, report:

1. Files changed.
2. Which pilot problems were addressed.
3. Which problems cannot be fixed by offline dialogue logic alone.
4. The exact limits of the rule-based “understanding” and extractive recap.
5. Tests or checks run and their results.
6. Any remaining protocol decision that requires researcher approval.

Do not describe the result as human-level understanding. It is a deterministic, source-grounded response system.