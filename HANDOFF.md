# Handoff: AI Moderator Study web app

Written for: a teammate or developer taking over this project. Read this first, then `DESIGN.md` (protocol-to-implementation map, Korean) and `webapp/README.md` (operations, Korean). The research protocol is `gptprotocol.md`.

## 1. What this is

A web app for the study "Effects of AI Moderator Stance on Conversational Behavior". A participant chooses True/False on a scientific claim, then types in a chat with a "other debater" (scripted AI presented as a person, always arguing the opposite side) and an AI moderator that intervenes once. The outcome is the participant's conversational behavior and wording, not belief change.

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

**Admin settings** (`config/public`, edited at `/admin`): `assignment` (balanced_between, balanced_within, or a fixed condition), `rounds` (1 to 3, forced to 3 for within), `preSec` (default 180), `postSec` (default 150, protocol says 2 to 3 minutes), `phase` (pilot or main), `studyOpen`. Settings apply to new participants; each participant record stores the values it was given.

**Assignment:** 600 pre-generated `slots` (`scripts/blocks.mjs`) each hold `single` (between-subject condition), `order` (one of 6 permutations, balanced every 6 slots) and `claimIds` (3 claims from the 8 reviewed in `content/study.json`). A participant claims one slot in a transaction. Firestore rules check that the stored `conditionOrder`, `claimIds`, `rounds`, `preSec`, `postSec` equal what the slot and admin config dictate, so participants cannot choose a condition.

**Chat (`src/study/Discussion.tsx`):** the participant speaks first (the debater opens after 45 s of silence). The debater replies after a human-like delay with scripted lines (`src/logic.ts`: opening, three follow-ups, then generic lines), the same in every condition. At `preSec` after the chat opens, the AI moderator posts one message: both positions summarized plus one closing sentence from `content/moderator.json` (the only part that differs by condition, 13/12/13 words). The chat ends `postSec` after the moderator message. Every message stores its phase: `pre`, `intervention` or `post`.

**Surveys:** Trust in Automation (12 items) and communication quality (11 items) from `content/literature-surveys.json`, plus a moderator-stance check. Within-subject: after each round. Otherwise: once at the end.

**Admin data:** participant list with transcripts ("대화 보기"), balance table, CSV exports (per round, per message with text metrics, per participant), full JSON backup. Text metrics (word and sentence counts, question and exclamation marks, hedge and booster word counts) are simple counts. The hedge and booster word lists in `src/logic.ts` are placeholders; the protocol leaves the final coding scheme open.

**Language and pilot reruns:** the participant site has an English/한국어 toggle at the very top (default from the browser language, saved in localStorage). UI strings use `L(en, ko)` from `src/lang.tsx`. Study content is translated in `content/ko.json` (8 study claims, moderator sentences, debrief evidence) and `textKo` in `content/literature-surveys.json`, uploaded to Firestore by `npm run seed`. The Korean text is a Claude draft and needs review. Each message records its `lang`. While `phase` is `pilot`, a banner and a "start over as a new participant" button let one browser run the study repeatedly (new anonymous account each time, old records kept). The buttons disappear when phase is `main`.

## 6. Commands (in `webapp/`)

```bash
npm install
npm test                              # unit tests (21)
npm run build                         # content checks, type check, bundle
npm run deploy                        # build, generate rules, deploy rules and hosting
npm run seed                          # upload content (needs ADMIN_LOGIN.txt)
node scripts/admin.mjs status         # open | close | wipe --yes
node scripts/check-security.mjs       # rules check (study must be open; creates 1 participant)
```

`wipe --yes` deletes all participant data irreversibly. Back up from the admin page first.

## 7. Verification that was run

Unit tests and the content check pass. The deployed rules passed the security check. Full browser runs against the live site, with short timers, covered: within-subject (three different conditions across three rounds, survey per round), and a fixed condition over two rounds (one final survey, debrief facts shown). Stored data showed the expected phases (`pre`, `intervention`, `post`) and timings. No automated run covers real participants, long timers or real typing speed.

## 8. Current data and settings

- Recruitment is **open** with phase `pilot`, `balanced_between`, 3 rounds, 180 s and 150 s.
- The database contains the earlier version's pilot records (about 114, legacy) and a few records from the verification runs above (phase pilot). Export, then clear before the main study.

## 9. Open items

1. IRB approval (the debater is introduced as another participant).
2. Content review: true claims, arguments and summaries are drafts; the 8 study claims have reviewed sources. Final moderator sentences.
3. Research decisions still open in the protocol: sample size, within vs between, rounds, language (the app is English), final metrics and coding.
4. Real-user checks: typing speed, whether the debater seems human, whether participants notice it cannot answer questions directly.
5. The repo is public and contains the answer key and deception design. Make it private during recruitment.
