# Agents that learn from corrections: a small first version

Plan for issue #8. It replaces the ten-phase draft of 2026-12-22, which is still in the issue's edit history. **Status, 2026-12-22: steps 1 to 4 are built and part of PR #7, not live. Not yet tried in the real app, on a phone or with a real model. Step 5 has not started.**

## The goal

An agent should stop repeating a mistake after the person has corrected it. This version is the smallest one that can show whether that happens:

1. Count how often each agent is corrected.
2. Let the person approve what an agent learns from a correction.
3. Make agents agree on the goal before a big job.
4. Try one Checker agent on one real weekly job.

Then use it for two weeks, and let the numbers decide what comes next.

The ideas come from 0xRafy's article (x.com/0xRafy/status/2133971218634035204) and the "30 moves" of Lauren Tan (x.com/0xRafy/status/2135128500747325531). Both are partly promotion, so their figures are claims and not targets for Labib.

## What we know today

Checked in the code and on the owner's Windows computer, 2026-12-22.

- **Labib already learns from chats** (`labib/packages/learning`). It notices corrections, stated preferences, 👎, reworded requests and recoveries. Once the chat is quiet, one prompt turns them into at most 3 lessons, written straight into memory or a new skill, with Undo.
- **It has hardly been used.** That computer had 2 lessons. Both came from a failed turn that then worked, and none from a correction.
- **Each reflection is expensive.** The 4 in the log used 13,000 to 31,000 tokens. Labib's own prompt is short, so most of that is probably the agent's own overhead.
- **There is a second way in.** Agents save memories and skills themselves during a chat with `remember` and `save_skill` (`services/agentBridge.ts`). Approving only the background lessons would miss these.
- **Word matching can't tell that two lessons are the same.** `alreadyKnown` missed 5 of 5 pairs that said one rule in different words (3 English, 2 Arabic).
- **Quiet routines already exist.** A run with nothing new folds away and notifies nobody (`packages/chat-core/src/routineRuns.ts`).

## Before starting

This was the plan's order. The owner chose on 2026-12-22 to ship both as one PR (#7). Before it goes to everyone, sync still has to pass the tests open in `docs/SYNC-PLAN.md`: a phone, a message through Telegram, a closed laptop, a cut network and a normal quit. Lessons are synced, so building on unproven sync would make faults hard to place.

## What was built, and what differs from the plan

| Step | State | Different from the plan |
|---|---|---|
| 1 Counter | Built and tested | Counted from the chats when the list is opened, and stored nowhere. So old chats count, and a synced chat is never counted twice. The strict reading of a correction is its own function (`isCorrection`), so "don't send it yet" is not counted |
| 2 Keep, Edit, Discard | Built and tested, desktop and phone | A reflection proposes new skills only. A change to an existing skill comes through `save_skill` |
| 3 Goal first | Built and tested as text | None |
| 4 Checker | Built and tested: starter `checker` (Talal, «طلال») and skill `check-work` | None. The text is our own, so no pstack credit is needed |

**Cloud computers** learn as the desktop does (`apps/headless/src/deps.ts`), a team's too. A lesson that waits, one kept and one discarded survive the move up and back (`apps/headless/test/cuts.ts`). Nothing is reflected on where the agents don't work now: on the computer while Labib is in the cloud, or in the cloud once the plan is over. A reflection that is running holds a move back until it ends, and keeps the cloud computer awake.

**Still to check by hand:**

- [ ] The counter: read 30 flagged and 30 unflagged requests, in Arabic and English. Don't trust the number before this.
- [ ] Restate first: 5 small and 5 big real requests with a real model.
- [ ] A real reflection writes `LESSON:` lines that are worth keeping.
- [ ] On screen in the real app on Windows, and on a phone, in English and Arabic. Only the preview with sample data was looked at.
- [ ] The Checker's weekly job.

## The work

### Step 1: count corrections (S)

This comes first, because without a "before" there is no way to tell whether the rest helped.

- **The number:** corrections per 100 requests, per agent and week. A correction is a request with a `correction`, `rephrase` or `negative_reaction` signal, counted once. Dividing by requests matters: an agent used less is also corrected less.
- **The "before" comes from old chats.** `turnSignals` needs no model, so it can run over the chats already there. No waiting, no tokens.
- **Check the counter by hand first.** Read 30 flagged requests and 30 unflagged ones, in Arabic and English. If more than about 1 in 5 is wrong, fix the patterns before trusting the number.
- **Where:** counted from the chats when asked (`corrections.ts`) and stored nowhere, so nothing is counted twice on a synced Labib.
- **Shown** as one line in the agent's Learning list: this week against the four before it.

### Step 2: Keep, Edit or Discard (M)

| What | What happens |
|---|---|
| A fact or preference the person stated ("always reply in Arabic") | Saved right away with Undo, as today. `remember` stays as it is |
| A lesson the agent worked out from a correction or a failure | **Waits** |
| A new skill, or a change to one, from a reflection or from `save_skill` | **Waits**. For a change, the card shows the old and new text |
| A skill the person recorded with Teach | Saved right away: they made it on purpose |

- **The reflection** (`reflect.ts`) gets a `LESSON:` line beside `MEMORY:` and `SKILL:`. It states the general rule and quotes the person's words. The secrets check covers the quote too. There is no extra model call.
- **It waits the first time it is seen.** The draft wanted a mistake to happen twice. With so few lessons that would hide nearly all of them, and the person is already the filter. If too many appear, add the twice rule, with the model doing the matching.
- **Discarded lessons** go into the next reflection's prompt, as undone ones do today, so the model avoids them in other words too.
- **Storage** (`store.ts`, `LearnedItemSchema`): an optional `status` of `waiting` or `discarded`, plus the quote and the text to write. No status means kept, so old files still read correctly.
- **New calls:** `learning.keep {id, text?}` and `learning.discard {id}`. An older app only shows Undo on a waiting lesson, and that discards it.
- **`save_skill`** tells the agent that the skill is waiting for the person, so it carries on and doesn't claim it was saved. In a routine it waits the same way.
- **Where they show:** in the chat, in a Waiting group at the top of the agent's Learning list (`labib/packages/ui/src/Learning.tsx`), and on the phone.
- **Shared agents:** only the person who may edit the agent can keep or discard. Check `memberAccess.ts` for this.

**Known limit:** an agent allowed to edit files can still write into its own skills folder without `save_skill`. This version doesn't block that.

### Step 3: agree on the goal first (S)

Prompt changes in `services/bots.ts`, in English and Arabic.

- **First chat** (`renderIntroPrompt`): the first question asks what result the person wants and how they will know it went well. If they aren't sure, the agent offers to interview them, one question at a time. It ends by asking what it hasn't been told yet. At most 5 questions in all.
- **Restate first:** before a big job, or after a long spoken message, the agent says the goal and plan in its own words, lists what it doesn't know, and asks **Go** or **Change** with `ask_user`. *Changed 2027-01-01 after the hands-on review: an agent now starts at once and marks its guesses; this question is only for a very big job that could go two ways.*
- **When it doesn't:** short clear requests, routines and workflows (nobody is there to answer), and a goal the person has just allowed.
- **Try it** on 10 real requests, 5 small and 5 big. Asking before a small one counts as a failure.

### Step 4: one Checker agent (S)

Catalogue data only, with no new fields or screens.

- **Starter `checker` with a skill `check-work`:** it never writes or rewrites the work. It opens each source itself and answers PASS or SEND BACK, with the wrong line and what the source says. When a source won't open it says "not checked" and never guesses.
- **On first use** it asks where the true answer lives for each kind of fact, and which source wins when two disagree. It keeps that in its memory.
- **How it runs:** the working agent sends its result with `message_bot` and waits for the answer. After 2 send-backs it asks the person.
- **The trial:** one weekly job with facts that can be checked. For each run, note what the Checker caught, what it missed, what it got wrong and the tokens it used.

### Step 5: two weeks, then decide

| Result | Next |
|---|---|
| Corrections per 100 requests fall by a quarter or more, and at least half of the waiting lessons are kept | Go on to the first held item that the results point to |
| Corrections don't fall | Stop. Read the kept lessons and find out why they weren't followed |
| Most lessons are discarded | Fix the reflection prompt before anything else |
| Fewer than 100 requests or 10 corrections in either period | Too little to tell. Run two more weeks |
| The Checker catches nothing real, or is often wrong | Drop it |

These limits are a starting suggestion. Steps 2 and 3 run together, so the result says whether the version works as a whole, not which part did it.

## Done means

- Tests cover the counter, the three outcomes (Keep, Edit, Discard), old `learning.json` files, `save_skill` in a chat, in Teach and in a routine, a secret inside a quote, and sync between two copies.
- `upstream-guard.mjs` and `rebrand.mjs --check` pass.
- Checked on screen on Windows and on the phone, in English and Arabic.

## Held until the results are in

| Held | What would bring it in |
|---|---|
| One skill library for all agents | The same lesson is kept for two or more agents |
| Ask-first rules for single actions | A kept lesson is ignored, and the action does harm |
| Weekly summary and health check | So many lessons wait that they get missed. It also needs new tracking: routine runs don't record usage or whether the result was opened |
| Testing a new skill against the old one | Skills change often. The draft's test ran without tools, so it suits writing skills only |
| Routines that start on an email or a changed page | A real job needs it. Workflows already start on chat messages |
| Agents that suggest things first | Suggestions in chats get accepted |
| Labib as the team's designer | The goal questions in Step 3 prove useful |
| More life: face reactions, small animated props | Any time, as its own small issue. Face reactions are the cheapest, as the avatar already has the states |
| "Goes ahead unless I say no" | Not planned |

## Decisions

| # | Decision | Now |
|---|---|---|
| D1 | What waits for a yes | Changed: lessons from corrections and all skills wait, `save_skill` included |
| D2 | Where it waits | The chat, the Learning list and the phone. The weekly note is held |
| D3 | When a lesson counts | Changed: it shows the first time, and the person decides |
| D7 | Text from pstack | May be adapted: MIT, with credit in `credits.json` and the catalogue's `NOTICE` |
| D8 | Restate first | Big jobs only |
| D4, D6, D9, D10 | Weekly pass, teammates' lessons, agents that speak first, "unless I say no" | Held with their features. Until then, only someone who may edit a shared agent approves its lessons |
| D5 | Another provider as judge | Held. If it comes back it is opt-in, because it sends past work to another company |

**Still open:** which weekly job the Checker is tried on.

## The 30 moves

| | Moves |
|---|---|
| In this version (7) | 3 One Goal, 4 Interview, 5 Brain Dump, 6 Restate, 7 Plan First, 9 Gaps, 29 Friction (its lessons and skills) |
| Labib has it, or its parts (9) | 11 Skill Maker, 13 Connectors, 14 Vault, 17 Routine, 18 Trigger (chat messages, in workflows), 19 First Mile, 21 Feedback, 22 Ticket, 23 Repro. The last four depend on connected apps and haven't been tried end to end |
| Held (14) | 1 Dr Eggbot, 2 Potato (choosing its own face), 8 Real Cases, 10 Better Way, 12 Skill Repo, 15 Own Email, 16 No Copy-Paste, 20 Samwise, 24 Fuzz, 25 Auto-merge, 26 Reviews, 27 Wait Log, 28 Same ID, 30 Health Check |
