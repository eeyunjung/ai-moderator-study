# Handoff: AI Moderator Study web app

Written for: a teammate or developer taking over this project. Read this first, then `DESIGN.md` (protocol-to-implementation map, Korean) and `webapp/README.md` (operations, Korean). The research protocol is `gptprotocol.md`.

## 1. What this is

A web app for the study "Effects of AI Moderator Stance on Conversational Behavior". The three claims are fixed (Lightning, Sahara, Everest; all false) and shown in random order. Before the claims there is a one-time demographics form. For each claim the participant gives a private True/False plus a probability that the answer is correct (0% to 100% in 5-point steps, drag slider that must be touched, both required), chats by typing with a "other debater" (rule-based engine presented as a person, always arguing the opposite side) and an AI moderator that intervenes once, then gives the private judgment and probability again, then a public True/False answer (shown next to the debater's), then a short survey (3 trust, 3 communication items). Participants are not shown any code; the internal code only appears in the data. Scores are computed automatically: P(True), belief change, directional belief change (movement toward the debater's side, primary outcome), and judgment switching (secondary).

Note: `gptprotocol.md` excluded belief and judgment change from scope; the later revision requirements made belief change the primary outcome. See `DESIGN.md` sections 2 and 3-1.

## 2. Links

| What | URL |
|---|---|
| Repo (public) | https://github.com/eeyunjung/ai-moderator-study |
| Participant link | https://ai-moderator-study-ed7da2.web.app (the only participant URL) |
| Researcher dashboard | https://ai-moderator-study-ed7da2.web.app/admin |

The admin password is in `webapp/ADMIN_LOGIN.txt`, which is **not in git**. Pass it on privately. There are no per-condition or test links: the condition comes from admin settings.

## 3. Hard constraint: no paid services

The owner said not to incur any charge. Everything runs on Firebase **Spark** (Hosting, Firestore in asia-northeast3, Auth). No Cloud Functions, Storage, Blaze plan or paid API keys. Check this before adding anything.

## 4. State of the system (read this)

- The deployed site and `main` are the same code: the version rewritten to match `gptprotocol.md`.
- Removed from the participant flow: voice mode, private and public judgments, confidence, joint conclusion, round ratings, numbered enrollment, the "I don't know" option. The protocol excludes belief and judgment change.
- Teammate PR #1 (live AI responses, literature surveys, counterbalancing) was merged. Its literature questionnaires and the idea of counterbalanced within-subject orders are in use. Its live OpenAI agents need a server and API key, so that code is archived in `webapp/archive/live-agents/` (with its own README) and is not built. The earlier voice code is in `webapp/archive/legacy-voice/`.
- Participant records from earlier versions have no `phase` field. The admin treats them as legacy: excluded from counts and exports, included in the JSON backup.

## 5. How it works

**Admin settings** (`config/public`, edited at `/admin`): `assignment` (balanced_between, balanced_within, or a fixed condition), `rounds`, `preSec` (default 180), `postSec` (default 180), `phase` (pilot or main), `studyOpen`. Settings apply to new participants; each participant record stores the values it was given.

**Assignment:** 600 pre-generated `slots` (`scripts/blocks.mjs`) hold the between-subject condition, one of 6 orders, and the three claims in random order. Firestore rules check that the stored values equal what the slot and config dictate.

**Debater (`src/debater.ts`, content in `content/dialogue.json`, policy in `docs/ai-policy.md`):** a rule-based engine, not a language model (no paid service). It argues the side opposite the participant's first judgment, gives a concrete reason first, asks for a reason when the participant gives none, answers questions, reacts to claim keywords, quotes the participant, never repeats a line, and never says "good point" unless the participant agreed. Each message stores its `act`. Free-form generation would need a paid AI server; the policy file is the prompt to use if that is ever allowed.

**Turn management (`src/logic.ts`, `src/study/Discussion.tsx`):** the AI replies only to sent messages and cancels its pending reply when the participant starts typing. The moderator needs the pre-time to have passed, at least 3 participant messages answered by the debater, and the participant not typing (a 5-minute patience fallback is logged as `moderator_forced`). The chat ends `postSec` after the moderator. At time-up a message in progress is not cut; an unsent draft is saved as `unsentDraft`.

**Language:** English/한국어 toggle at the top; UI strings use `L(en, ko)` (`src/lang.tsx`). Korean content is in `content/ko.json` and `content/dialogue.json` (Claude drafts, need review). Messages record `lang`.

**Pilot reruns:** while `phase` is `pilot` a banner and "start over" buttons let one browser run the study repeatedly as new participants.

**Admin data:** participant list with transcripts, balance table, a condition comparison card (mean directional belief change per condition; paired within-participant differences: pro_debater minus pro_participant as the primary comparison, each versus neutral as reference), CSV exports (per round with raw answers, scores and condition; per message; per participant with demographics; comparison summary), full JSON backup. Records from earlier protocol versions (for example the 7-point confidence scale) are excluded from counts and exports and kept in the JSON backup.

## 6. Commands (in `webapp/`)

```bash
npm install
npm test                              # unit tests
npm run build                         # content checks, type check, bundle
npm run deploy                        # build, generate rules, deploy rules and hosting
npm run seed                          # upload content (needs ADMIN_LOGIN.txt)
node scripts/admin.mjs status         # open | close | wipe --yes
node scripts/check-security.mjs       # rules check (study must be open; creates 1 participant)
```

`wipe --yes` deletes all participant data irreversibly. Back up from the admin page first.

## 7. Verification that was run

Unit tests cover: confidence options (11 presets, no slider, both answers required even at 50%), scoring (the 80% False to 60% False example gives +20 points toward True), directional sign, switching, exports, condition comparison, debater consistency across claims, sides and languages, and the moderator and typing rules. A browser run on the live site (3 rounds, short timers) confirmed: demographics before the study and required; the two private questions with 11 preset options before and after each chat; public answer only after the final private answer; public answers revealed; a survey after every claim; stored scores equal hand-computed values (+35, -20, -45; switching true, false, false). Not tested: real participants, real typing speed, default 3 + 3 minute timers.

## 8. Current data and settings

- Recruitment is **open** with phase `pilot`, `balanced_within`, 3 rounds, 180 s and 180 s.
- The database contains the earlier version's pilot records (about 114, legacy) and a few records from the verification runs above (phase pilot). Export, then clear before the main study.

## 9. Open items

1. IRB approval (the debater is introduced as another participant).
2. Content review: true claims, arguments and summaries are drafts; the 8 study claims have reviewed sources. Final moderator sentences.
3. Research decisions still open in the protocol: sample size, within vs between, rounds, language (the app is English), final metrics and coding.
4. Real-user checks: typing speed, whether the debater seems human, whether participants notice it cannot answer questions directly.
5. The repo is public and contains the answer key and deception design. Make it private during recruitment.
