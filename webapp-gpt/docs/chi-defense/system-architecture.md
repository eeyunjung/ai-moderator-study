# System architecture

```
Participant browser (React)                Cloudflare Worker (server authority)            OpenAI
 - UI, timers, typing capture   --{role,round,lastSeq} + Firebase ID token-->  1 verify token → read OWN participant record (Firestore REST, user's token)
 - writes participant messages                                               2 derive condition, claim, sides, language, history (last ≤30 turns)
 - stores generation record            <------------ {ok,text,record} ----   3 re-check intervention timing/once, release approval (main)
   (llmLog) + display ack                                                    4 build prompt (shared core + role + schema) → call model (≤2 attempts)
                                                                             5 strict JSON parse + hard validation → accept first valid attempt
Firestore: participants/{uid}{,/messages,/llmLog,/displayLog}                6 compose display text (moderator: body + fixed closing) + signed record
```

## Server-authoritative decisions (code)
| Decision | Where |
|---|---|
| Who the caller is, whether they are a participant in the `rounds` stage | `worker/index.js` (token → own Firestore record; rules enforce token validity) |
| Condition, claim, opponent side, language, history | read from the participant's stored record, never from the request (`tests`: "클라이언트가 조건·모델·프롬프트…") |
| Model id, parameters, token limit | Worker env + `content/controls.json` |
| Moderator once, not too early, not twice | `worker/index.js` (425/409 responses) |
| Release approval and readiness (main) | Worker 423 + Firestore rule `releaseOk()` |
| Retries / fallback policy | `content/controls.json` `failure_policy`, identical for all conditions |

## What is still client-side (honest list)
Timers and turn-taking (when the debater replies, typing indicator) run in the browser; the server re-checks only the moderator's timing. Participant messages are written by the client. Condition assignment uses the existing slot/transaction mechanism with Firestore rules that pin the values (unchanged and not re-audited in this work). The client could in principle write a different text into Firestore than the server returned; this is detectable (`displayed_matches_generated`, signed records) but not prevented.

## Idempotency
`gen_id = SHA-256(uid|round|role|lastSeq)`. The Worker returns the cached result for the same key (per isolate, in memory), Firestore message ids are deterministic (`t{round}_{seq}`) and the rules forbid overwriting, and `llmLog/{gen_id}` is create-only. A second generation for the same turn therefore cannot be shown twice; it can still cost one extra API call if two isolates race.

## Roles of the two LLM callers
Both use the same model id, the same parameter set and the same failure policy. Only role text, output limit (moderator body ≤1400 chars, debater ≤700) and `max_completion_tokens` (1500 vs 1000) differ by role, and these do not differ by condition.
