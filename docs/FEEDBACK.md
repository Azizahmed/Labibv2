# Feedback log

Comments on the current version, logged as given.

## Status (branch `feat/feedback-2026-12-21`, issue #6)

| # | Item | Status | Where |
|---|---|---|---|
| 1 | Pages open in tabs | Done. Each page opens in its own tab beside the list's tab, with no back arrow. Tabs close with ×, a middle click, Delete or Ctrl+W; a rebuilt page takes its old tab; tabs start fresh after a restart and close when the computer changes. Checked on screen (Windows, English and Arabic, preview with `?pages=1`): the check found the list's tab shrinking to «Pa…» and the tab list clipping the curved feet, both fixed | `features/pages/pagesNav.ts`, `PagesView.tsx` (`PagesTabs`), `pages.css` |
| 2 | Gap before the Pages tab | Done. A tab with nothing before it kept 72px for back and forward arrows that rail pages no longer show; it now starts 16px in, just past the panel's corner and the tab's curved foot. Checked on screen: Pages and Files start at the same place, in both directions | `components/layout/page.css` (`.page-tab-row[data-alone]`) |
| 3 | One synced Labib | Plan approved 2026-12-21, with the owner's answers: at the first merge the cloud's agents are kept and the computer's deleted (backup first); with several computers on, the last to take the lease runs. All six phases are built, and it is off for everyone until the backend's `SYNC_ACCOUNTS` names them: changes become operations, the computer and its cloud computer swap them over the encrypted connection, one copy at a time runs the routines and goals, keys and sign-ins entered once work on both, and Telegram and the other channels are answered by the copy that runs. The first merge makes one Labib of the two, with a backup the computer's agents can come back from, and the app shows one, the phone app too. Workflows, tasks, notes and group rooms sync as well (2026-12-22). Next: try it with our own accounts, then new accounts, then everyone (`docs/SYNC-PLAN.md`, "Switching it on") | `docs/SYNC-PLAN.md`, `apps/desktop/src/main/core/sync/` |
| 4 | Agent picker in the page chat | Done. The name keeps its width up to 200px instead of shrinking to «…ib», and the list shows each agent's avatar. Checked on screen | `features/pages/PageChat.tsx`, `pages.css` |
| 5 | Files tab edge | Done, with #2. Files and Search passed a back-button slot that draws nothing, which kept their tab against the panel's rounded corner. Checked on screen, its curved feet whole in English and Arabic | `features/library/LibraryView.tsx`, `features/search/SearchView.tsx` |
| 6 | Design skills by default | Done. Four skills of Labib's own, adapted with credit: `labib-page-design`, `labib-deck-design`, `labib-sheet-design`, `labib-word-design`. Every agent gets them in its skills folder (one it deleted or changed stays that way), and its instructions say to use them unless the user names another skill. Their Python snippets were run against python-docx, python-pptx and openpyxl. This repo's Claude Code setup has `frontend-design` and `impeccable` too, pinned, without impeccable's hooks | `labib/packages/doc-output/skills/`, `src/designSkills.ts`, `bots.ts`, `packages/chat-core/src/credits.json`, `.claude/skills/` |

## Status (branch `feat/feedback-2026-12-20`)

| # | Item | Status | Where |
|---|---|---|---|
| 1 | Theme name "AppuBot" | Done. The tile reads "Orange theme" (ثيم برتقالي); its id stays `appubot` so saved choices keep working | `packages/theme/src/palettes.ts`, `core.en.ts`/`core.ar.ts`, `Appearance.tsx` |
| 2 | No tanween, humanized Arabic | Done. Tanween removed from the app's Arabic (3,729 marks in 195 files, plus test expectations). Places that read what people type still accept it (dates, soul headings), and text normalizers keep their tanween handling. Humanizer pass: em dashes and stock words in the Arabic skills and app text. Agents get a writing rule: no tanween, everyday words, no AI tells | many files; `labib/packages/tasks/src/dates.ts`, `catalogue/src/soul.ts`, `bots.ts` (`ARABIC_WRITING_LINE`) |
| 3 | Voice conversations in Files | Done, then widened (2026-12-21): every recording and spoken reply is kept in one folder, `files/_voice`, deleted a day after it was made (checked hourly). Voices are out of Files and out of the chat too: a spoken message shows as its words, on the desktop and the phone | `store.ts` (`VOICE_DIR`, `VOICE_KEEP_MS`), `files.ts` (`voicePath`, `markVoice`, `sweepVoice`), `storage.ts`, `UserMessage.tsx`, `AgentTurn.tsx`, `labib/mobile/src/core/chatView.ts` |
| 4 | Pages tab edges | Done. The Pages list passed an empty lead, so its name tab sat on the panel's corner instead of where every rail page's sits. Not checked by eye yet. Library and Search use the same empty lead; left as they are | `features/pages/PagesView.tsx` |
| 5 | Pages like artifacts, with a chat | Done. A page in a chat is now a card that opens it in Pages (a voice call's canvas still draws it whole). An open page fills Pages, with back, share, save and go-to-chat, and a chat dock like Workflows and Dashboard: on an open page it talks in the page's own chat to change it, on the list it starts a new page with the picked agent (Labib first). A page built again under the same title takes the old one's place. Not checked by eye yet | `features/pages/` (`PageChat.tsx`, `pagesNav.ts`, `pages.css`), `PagePart.tsx` (`PageLink`), `chat.ts` (`pagesHint`), `wire.ts`, `files.ts` (`latestPage`), `show_page` text in `bots.ts` and `mcp-bridge/src/tools.ts` |
| 6 | Leader star | Done. The star shows for leaders only: an agent with Leader on, the team's leader inside teams, and Labib always (its switch is on and locked). Each team member has a leader switch | `BotPanel.tsx`, `TeamPanel.tsx`, `GroupView.tsx`, `labib/packages/ui/src/words/features.ts` |
| 7 | Everyday Arabic words | Done for the new-task card: إدراج and حذف (Add and Delete in English), and «اتركها في المحادثة». The writing rule in item 2 covers agents' replies | `labib/packages/ui/src/tasks/strings.ts`, `labib/mobile/src/core/tasksStrings.ts`, chat words |
| 8 | Voice by the agent's gender | Done. Live calls and replies read aloud both use the agent's voice: a female name keeps Sulafat, a male name gets Varo (guessed from the agent's instructions, then its name). The server takes a `voice` on `/v1/voice/speak` and keeps sessions ahead per voice; a voice Google refuses is read in the server's own. Reaches run.labib.bot once merged to `main` (CranL `labib-api` builds from it) | `voiceGender.ts`, `voiceLive.ts`, `voiceSpeech.ts`, `packages/protocol/src/cloud.ts`, `labib/server/src/adapters/speech/gemini.ts`, `labib/server/src/services/voice.ts` |

Tests: 36 desktop failures and the package failures also fail on a clean `328d447c` on this Windows machine (symlinks, file modes, POSIX paths); none are new. The `[Answer as you would speak...` chat title leak was traced to ACP `title` ops echoing prompt hints and fixed in `chat.ts` (`isHintTitle`).

## Status (branch `feat/feedback-2026-12-19`, PR #1, merged)

| # | Item | Status | Where |
|---|---|---|---|
| 1 | Drag tasks between statuses | Done, in the list view (the board already had it) | `labib/packages/ui/src/tasks/List.tsx`, `tasks.css` |
| 2 | White surfaces off-theme | Done. The Labib theme now sets the page, cards, bubbles, frame and every rail page's `--page-*` colors to the kit's tones | `labib/packages/brand/src/labib-theme.css` |
| 3 | Voice: ready cards first | Done. The live voice hands anything to look up or show to the agent, and both voice notes tell the agent to fill a ready `show_component` kind before a layout or page of its own | `apps/desktop/src/main/core/services/voiceLive.ts`, `chat.ts` |
| 4 | Pages section in the rail | Done. New rail page and quick-switcher entry listing every page (newest, oldest or by name, with search), with open, copy share link (a cloud computer: `shares.createPage`), save as file and go to chat | `apps/desktop/src/renderer/src/features/pages/`, `labib/packages/share/src/host.ts` |
| 5 | Misaligned, cheap-looking tab border | Done. Opaque edge line (no darker joins) and smooth, anti-aliased curved feet, in all three tab shapes. Not checked by eye yet | `page.css`, `planning.css`, `workflows.css` |
| 6 | Agents panel on Tasks and Marketplace | Done. The panel closes while either is open | `apps/desktop/src/renderer/src/components/layout/Sidebar.tsx` |
| 7 | Avatar background | Done. No disc behind avatars anywhere in the app (Telegram's profile picture keeps one) | wizard, hire pages, team wizard, Marketplace |
| 8 | "appubot:" on tool calls | Done. Shown as `Labibbot: <tool>`, and Claude's `server: tool` titles are now recognised | `packages/chat-core/src/toolText.ts` and the bridge-tool patterns |

## 2026-12-19 · version `2e441aa2`

### 1. Tasks: drag and drop between statuses

**Area:** Tasks list (grouped by status: للتنفيذ / قيد التنفيذ / منجزة)

> In the tasks, I need to have the ability to drag and drop any of these tasks. From level to another.

Meaning: drag any task row from one status group to another (for example, from للتنفيذ to قيد التنفيذ or منجزة) to change its status.

![Tasks list grouped by status](feedback/01-tasks-drag-between-statuses.png)

### 2. Theme: white surfaces don't match the Labib theme

**Area:** App-wide (seen in the dashboard, but it's everywhere)

> Labib theme, there is a white color that make it look unusual. Not only in the dashboard, everywhere. So I need to just like being, aligned with the main, main, main overall theme.

Meaning: cards, panels and charts use plain white backgrounds that clash with Labib's warm beige theme. Every surface should use the main theme colors.

![Dashboard with white cards on the beige background](feedback/02-theme-white-surfaces.png)

### 3. Voice mode: use ready-made cards first instead of answering only by voice

**Area:** Voice conversation

> When I'm talking to the voice conversation and ask for anything, it's sometimes it's just like a, told me by voice. And actually, there is like a ready card. It's need to just filled in and it has to be not built from scratch. So, the first priority for showing anything, it has to be using this card within the problem formation.

Meaning: when a request in voice mode has a matching ready-made card, Labib sometimes only answers out loud and shows nothing. It should fill in the existing card with the data instead of answering by voice alone or building a new view from scratch. Ready cards come first whenever there is something to show.

Open question: "within the problem formation" is probably a speech-to-text slip, maybe "prompt information" or "platform". Confirm what was meant.

### 4. New "Pages" section in the rail for shareable HTML pages

**Area:** Navigation rail / shareable HTML pages

> There is a, HTML page shareable feature. Actually, it's hidden. I didn't know where is it. I need to open a new sections under the rail bar. It's called pages. This pages is for the whole HTML pages that is being built, and it's gonna be, Ordering and can be user, see it, and share it from that, HTML page.

Meaning: the feature for sharing HTML pages already exists but is hard to find. Add a new section to the rail called **Pages** that lists every HTML page Labib has built, in order. From there the user can open a page, view it, and share it.

### 5. Misaligned, cheap-looking borders (example: Routines tab)

**Area:** Routines (one example; likely the same elsewhere)

> See the border in just an example in the routines. It is not aligned and it is look look, so cheap.

Meaning: the border around the selected tab (التخطيط) in Routines doesn't line up with the panel beside it, and its corner and edge look rough. This is one example. Borders across the app should line up cleanly and look polished.

![Routines tab with a misaligned border](feedback/05-routines-tab-border.png)

### 6. Tasks and Marketplace should open full-width, without the agents panel

**Area:** Tasks (مهامي) and Marketplace (المتجر)

> When I choose the both tasks and marketplace, the agent list panel is still showing up. I need to be just disabled so I have to see the full page for both of them the task page and the marketplace page.

Meaning: when Tasks or Marketplace is open from the rail, the agents panel (Labib, سند, the الشخصية selector) stays open and takes up space. It should be hidden on these two pages so each one fills the full width.

![Tasks page with the agents panel still showing](feedback/06a-tasks-agent-panel-visible.png)

![Marketplace page with the agents panel still showing](feedback/06b-marketplace-agent-panel-visible.png)

### 7. Agent avatars: remove the background completely

**Area:** Agent avatar (seen in the edit-agent wizard, عدّل راكان)

> Still, the avatar have a background. I need the avatar. It has to be no background at all. So it's just give like a genuine look.

Meaning: the avatar still sits on a pink/red circle. Show it with no background at all so it looks natural. "Still" means this was asked for before and hasn't been fixed yet.

![Agent avatar shown on a colored circle](feedback/07-avatar-background.png)

### 8. Tool calls show "appubot" instead of "Labibbot"

**Area:** Chat, tool-call labels

> When, using a, searching tool or something like that, it is it's treating appubot, that tool been using. I need to change it to be Labibbot.

Meaning: when the agent uses a tool (search, `set_role`, and so on), the label reads `appubot: set_role`. The `appubot` prefix is left over from the port and should read `Labibbot`.

![Tool call labeled appubot: set_role](feedback/08-tool-label-appubot.png)

## 2026-12-20 · version `328d447c`

Logged only. Fixes come later.

### 1. Rename the "AppuBot" theme to "Orange theme"

**Area:** Settings › Appearance, theme (palette) tiles

> Change the name for this theme to Orange theme.

Meaning: the orange palette tile is still labeled "AppuBot", the name it had in the port. Rename it to **Orange theme**.

Where: `packages/theme/src/palettes.ts` (`id: 'appubot', name: 'AppuBot'`). The default palette shows `p.name` without translating it (`Appearance.tsx`, `nameOf`), so the Arabic label needs a string too.

![Theme tile labeled AppuBot](feedback/2026-12-20-01-theme-name-appubot.png)

### 2. Arabic: remove all tanween, and humanize the Arabic text

**Area:** All Arabic text in the app

> في اللغة العربية يوجد الكثير من التنوين. لا أحتاج أي تنوين، وأيضا أحتاج استخدام هذه المهارة في اللغة العربية /humanizer:humanizer

Meaning: the Arabic text is full of tanween marks (ـً ـٌ ـٍ, as in "شكراً"). Remove every one. Then go over the Arabic text with the humanizer skill so it reads like a person wrote it: no staged contrasts, closers, triads, dashes, inflated words or chatbot leftovers.

Where: about 5,100 tanween marks across the `.ts`, `.tsx`, `.json` and `.md` files in `apps/`, `labib/` and `packages/`. Most are in `packages/chat-core/src/i18n/upstream/*.ar.ts` (shared, main, cloud, shell, prefs), `labib/packages/ui/src/` (accountPages, words, appWords), `labib/mobile/src/core/strings.ts`, `labib/site/lib/strings.ts` and the team files in `labib/packages/catalogue/data/teams/`. (`apps/desktop/release/` is build output and gets rebuilt.)

Open question: should this also cover what Labib's agents write in chat (their prompts telling them to write Arabic without tanween and in a human voice), or only the app's own text?

### 3. Files: don't list voice conversations

**Area:** Files (الملفات), the "All" and "Audio and video" (صوت وفيديو) tabs

> Do not list the voice conversations inside the files section

Meaning: every voice conversation leaves its recordings (`…Z.webm`, `voice-NN.ogg`) in Files, so they make up 35 of the 43 items and bury the real files (documents, spreadsheets, decks). Voice conversation recordings should not show in Files at all.

Also seen in the screenshot: several of those recordings show their chat's title as `[Answer as you would speak: plain sente…`, which is the start of the voice instructions leaking in as the chat title. Worth checking when this is fixed.

Where: `apps/desktop/src/renderer/src/features/files/FilesPanel.tsx`, fed by `files.list` in `apps/desktop/src/main/core/handlers.ts`.

![Files section filled with voice recordings](feedback/2026-12-20-03-files-voice-recordings.png)

### 4. Pages: tab edges don't match the other pages

**Area:** Pages (الصفحات), the tab at the top

> The tab edges design it is not aligned with the look of the pages. See it the small touches, but it is different.

Meaning: the الصفحات tab's edges and corners (the curve where it meets the panel, the border line) look different from the tabs on the other rail pages. The differences are small, but they show. It should use the same tab shape as the others.

Where: `apps/desktop/src/renderer/src/features/pages/PagesView.tsx` (added yesterday, item 4 of 2026-12-19). The tab shapes fixed yesterday (item 5) live in `page.css`, `planning.css` and `workflows.css`, so Pages probably needs to use the same shape.

![Pages tab with different edges](feedback/2026-12-20-04-pages-tab-edges.png)

### 5. Pages: where pages are made, shown, shared and edited by chat

**Area:** Pages (الصفحات) and chat

> the Pages section actually it is, it's sort of whenever the user asks to create a page and this page will be located in here. Not wherever it's been showing in the conversations as in HTML it has to be in the pages. Pages is just like a, a page that it can be shared with others similar to artifacts. That in other application like a cloud, but here it it's can he can, see the page and he can share it and everything, Also,Inside pages will be chat windows Same as workflow and dashboard sections, so user can chat with while building the page.

Meaning: Pages is the home of every page the user asks Labib to make, like artifacts in Claude.

- When the user asks for a page, it is saved to Pages. The chat no longer shows the whole HTML page inline: it points to the page in Pages.
- In Pages the user can open the page, look at it, share it with others and do the rest (copy link, save as file and so on).
- Each page has a chat window beside it, like the Workflows and Dashboard sections have, so the user can keep talking to Labib to build and change the page while watching it update.

Where: `apps/desktop/src/renderer/src/features/pages/PagesView.tsx` (today it only lists pages). The chat beside a workflow is `features/workflows/WorkflowChat.tsx`, `useChatSession.ts` and `workflowChatClient.ts`, and is the model to follow. Page sharing goes through `labib/packages/share/src/host.ts`.

Open question: should a page made inside a normal chat still show a small card there (title and an "open in Pages" button), or nothing at all?

### 6. Gold star badge only for leaders, with a leader toggle

**Area:** Agent avatars (the gold star at the top corner), Teams

> عملية أو شعار الباج الستار الذهبي هذا يعطى لليوزر إذا كان عنده القائد مفعل. So it has to be leader. Once it's been leader, it's gonna be have this, star inside teams. But Labib it will be exceptional because it's gonna be the leader for everyone. And the user he can. Use the toggle to leader or unleading anyone.

Meaning: the gold star on an avatar means one thing: this agent is a leader.

- An agent gets the star only when "leader" (القائد) is turned on for it. Inside a team, the team's leader shows the star.
- Labib is the exception. Labib leads everyone, so it always has the star.
- The user can turn leader on or off for any agent with a toggle.

Where: the star is drawn by `labib/packages/ui/src/BotAvatar.tsx` (`chief` / `bot.chief`). The sidebar passes `chief={bot.chief || leader}` (`apps/desktop/src/renderer/src/components/layout/Sidebar.tsx`). Labib's own star is set in `features/bots/LabibAgentHost.tsx`. The team wizard already has a "Leads" (القائد) choice (`labib/packages/ui/src/teamWizardText.ts`, `labib.team.isLead`).

Open question: where should the toggle live: on the agent's own settings page, in the team's member list, or both? And can a team have more than one leader?

![Avatar with the gold star badge](feedback/2026-12-20-06-leader-star-badge.png)

### 7. Arabic wording: use everyday words (example: "أبقها" and "تجاهلها")

**Area:** Tasks, the card for a new task Labib picked up (one example; the same applies to all Arabic text)

> هذا على سبيل المثال، إذا مهمة جديدة كلمة أبقها في اللغة العربية ما هي دارجة، ممكن الأفضل أنها تستبدل إلى إدراج و تجاهلها الى حذف.

Meaning: on a new task's card, the buttons read "أبقِها" (keep it) and "تجاهلها" (ignore it). "أبقها" is not a word people use. Change them to:

- أبقِها → **إدراج**
- تجاهلها → **حذف**

This is one example. The Arabic text should use common, everyday words throughout, so the same check applies when going over the Arabic in item 2.

Where: `labib/packages/ui/src/tasks/strings.ts` (`labib.tasks.keep`, `labib.tasks.dismiss`) and the phone app's `labib/mobile/src/core/tasksStrings.ts` (`tasks.keep`, `tasks.dismiss`). `labib/packages/ui/test/tasks.test.tsx` checks for the old words and needs updating too.

![New task card with أبقها and تجاهلها buttons](feedback/2026-12-20-07-new-task-keep-ignore.png)

### 8. Voice: a male voice for male agents

**Area:** Voice conversation (live voice)

> The current, voice is, woman while some of the agent gender is male. So it is not make sense. What I need if the name of the new agent is woman, it's gonna be what it as is now. But if it's, man or male, it's gonna be "Varo"

Meaning: every agent speaks with the same female voice, even agents with a male name (راكان, سند and so on), which sounds wrong. Pick the voice from the agent:

- Agent with a female name: keep today's voice.
- Agent with a male name: use the male voice "Varo".

Where: the live voice is set once for everyone by the server's `GEMINI_VOICE` (default `Sulafat`, a female voice) in `labib/server/src/config.ts`, used by `labib/server/src/adapters/speech/geminiLive.ts`. That provider already takes a voice per session (`s.voice ?? this.o.voice`), so the app can send one for each agent from `apps/desktop/src/main/core/services/voiceLive.ts`. Agents have no gender field today, so it would come from the name (or a new choice in the agent wizard).

Answered (2026-12-21):
- "Varo" is a real Gemini Live voice. It's in Google AI Studio's voice setting (screenshot below). The app's own list in `apps/desktop/src/main/core/services/voiceCloud/google.ts` (`GOOGLE_VOICES`, 30 voices) is older and doesn't have it yet, so add it there too.
- The agent guesses the gender from the name. No new question in the agent wizard.

![Varo in Google AI Studio's voice setting](feedback/2026-12-20-08-varo-voice-ai-studio.png)

## 2026-12-21 · version `380f394c`

Logged only. Fixes come later.

### 1. Pages: open each page in its own tab at the top, no back arrow

**Area:** Pages (الصفحات), opening a page from the list

> In the pages, no need to, when I click, to see page the back page arrow. I need whenever I'm gonna just click to any new page, it's gonna be, it's gonna be open a new tab in the top.

Meaning: today, clicking a page swaps the list for the page, with a back arrow to return. Instead, clicking a page should open it as a new tab in the top strip, next to the «الصفحات» tab, the way a browser opens tabs. The list stays in its own tab, every opened page gets a tab you can switch to or close, and the back arrow goes away.

Where: `apps/desktop/src/renderer/src/features/pages/PagesView.tsx` (the open page's `PageFrame` with `lead={<PageHistoryNav back={closePageInPages} />}`) and `pagesNav.ts`, which keeps one open page. It would need a list of open pages. `PageFrame` already takes `tabs` (`components/layout/PageHeader.tsx`, `PageTabs`).

Answered (2026-12-21): page tabs don't come back after a restart. Labib opens with only the «الصفحات» list tab.

![Pages list with the الصفحات tab at the top](feedback/2026-12-21-01-pages-open-in-tabs.png)

### 2. Pages: gap before the «الصفحات» title tab

**Area:** Pages (الصفحات), the top bar

> There is a gap before the, the, the pages title. See the attached photo.

Meaning: the «الصفحات» tab doesn't start at the edge next to the rail. An empty space (circled in red) sits between the rail and the tab. On other rail pages the title tab starts right at that edge.

Where: this is what 2026-12-20 #4 was supposed to fix (the empty `lead` was removed from the list's `PageFrame` in `features/pages/PagesView.tsx`), but nobody checked it by eye, and the gap is still there. The cause isn't confirmed yet. Things to check: the `computer` prop on that `PageFrame`, and `.page-top`'s inline padding on Windows in `components/layout/page.css` (lines 141–167). Compare it with a rail page that lines up correctly.

![Gap between the rail and the الصفحات tab, circled](feedback/2026-12-21-02-pages-title-gap.png)

### 3. Sync: local and cloud are one Labib

**Area:** The whole app, local computer and cloud computer

> I'm gonna now explain how the sync will be happen to Labib. The first thing, there is will be no a difference between the local and the cloud. But whenever the user starting, using the computer locally, the local it's gonna be the default and will be syncing while it's working. But it has to be all the agent and all the setup are same for the local and cloud

Meaning: the user has one Labib, not two separate computers.

- Local and cloud hold the same agents and the same setup. Nothing exists on one and not the other.
- While Labib runs on the user's own computer, the local copy is the default (the agents run there), and it keeps syncing to the cloud as it works.
- When the local computer isn't running, the cloud copy is the same Labib and carries on.

Where: today it works the opposite way. Per `docs/PLAN.md` §2, each computer (Mac, PC or cloud) has its own bots, chats, memory and routines, nothing is merged, and running bots locally and in the cloud gives "two separate computers" that the user switches between in the computers list. What exists now and could help:
- `cloudCache.ts` and `CloudSyncStrip.tsx`: a read-only offline copy of another computer.
- `packages/chat-core/src/cloudOnly.ts`: "cloud only" mode, where the app becomes a screen for the cloud computer.
- `cloudExport.ts`: zips the bots' folder and the store and leaves secrets out.

This is a change to the data model, not a UI fix, and `docs/PLAN.md` §2 will need rewriting.

Open questions:
- What syncs besides agents and setup: chats, memory, files, pages, tasks, routines?
- Does sync go both ways? A change made in the cloud while the computer is off (for example from the phone or Telegram) should come back to the local copy when it starts.
- Handover: when the local computer opens, does the cloud stop running agents, routines and Telegram until local closes again, so nothing runs twice?
- Secrets (agents' keys, Vault, Telegram tokens): synced end-to-end encrypted, or entered on each side?
- If the same thing was changed on both sides, which one wins?

Answered (2026-12-21):
- What syncs: **everything**, not just agents and setup. That means chats, memory, files, pages, tasks and routines too.
- When the computer opens, the cloud **continues working**. It doesn't hand over and stop.
- Who runs what: **local runs, the cloud mirrors.** While the computer is on, it runs everything (chats, routines, Telegram, scheduled tasks), and the cloud keeps an up-to-date copy. When the computer goes off, the cloud takes over right away. So nothing runs twice.
- Secrets: **synced end-to-end encrypted**, entered once.
- The same thing changed on both sides: **the latest change wins**, item by item; chats and memory are merged.
- The plan is in `docs/SYNC-PLAN.md`.

### 4. Pages chat: avatars in the agent list, full name at the top

**Area:** Pages (الصفحات), the chat dock's agent picker on «صفحة جديدة»

> Show the avatars also the full name in the top of the chat.

Meaning: two things about the agent picker at the top of the page chat:
- The button at the top cuts the agent's name short («…ib» instead of «Labib»). Show the whole name.
- The dropdown list shows names only (Labib, Rasikh, سند, لطيفه…). Show each agent's avatar next to its name.

Where: `apps/desktop/src/renderer/src/features/pages/PageChat.tsx`. The list's items are built at line 171 from `b.name` alone. `MenuItem` already has a `leading` slot (`components/ui/Menu.tsx`) that can hold a `<BotAvatar>`. The name is cut by `truncate` in the button (lines 198–210) and by `.pages-chat-agent-btn` / `.pages-chat-agent` in `pages.css`.

![Page chat agent picker: cut-short name, list without avatars](feedback/2026-12-21-04-pages-chat-agent-picker.png)

### 5. Files: the «كل الملفات» tab's edge doesn't match the look

**Area:** Files (الملفات), the top bar

> See in the, the folders, the tab is not aligned with the look and feel. I circle it in the red.

Meaning: the «كل الملفات» tab's start edge (circled in red, next to the rail) doesn't join the panel the way other tabs do. The curved foot is cut off or out of place at the panel's corner, so the tab looks broken there.

Where: `apps/desktop/src/renderer/src/features/library/LibraryView.tsx:392` passes `lead={<PageHistoryNav />}`. The 2026-12-20 #4 status says Library and Search "use the same empty lead; left as they are", so this is the same problem #4 fixed (or tried to fix) for Pages. Search has the same lead (`features/search/SearchView.tsx:70`). Fix all three together with item 2, then check each one by eye.

![Files tab edge at the panel corner, circled](feedback/2026-12-21-05-files-tab-edge.png)

### 6. Design skills: built in, used by default

**Area:** Labib's agents, everything they design (web pages, decks, spreadsheets, Word documents)

> i did research how to improves the design skill in labib in this thread "1df21c54-9bd3-4100-b5b2-de106854dd3d" i needs to with the recommendation to be install by default and will use by default unless the use mention other skills

Meaning: take the skills that thread recommended, install them in Labib by default, and have agents use them by default for design work. If the user names another skill, the agent uses that one instead.

The recommendation from that thread (stars, licenses and dates checked on GitHub, 2026-12-21):

| Output | Skill | License | Notes |
|---|---|---|---|
| Web pages (`show_page`, share links, `labib-doc --to html`) | Anthropic `frontend-design` (`anthropics/skills`) | Apache-2.0 | The basic design-taste skill. |
| Web pages, review and polish | `impeccable` (pbakaus) | Apache-2.0 | Audit, critique and polish rules plus a check for generic "AI" design. The thread suggested taking its 10–15 most useful rules, not all 44 reference files and its engine. |
| PowerPoint | `ppt-master` (hugohe3) | MIT | Makes real, editable .pptx files with native charts and tables. It's the only one that handles right-to-left text (`ar-SA`). Its suggested Arabic fonts (Segoe UI, Tahoma) are weak, so Labib should supply its own fonts. |
| Excel | Anthropic `xlsx` | Apache-2.0 (since 2026-11-06) | Formulas, formatting, recalculation. No right-to-left handling. |
| Word | Anthropic `docx` | Apache-2.0 (since 2026-11-06) | Same base, same gap. |

On top of all of them, add Labib's own Arabic rules: right-to-left sheets and paragraphs, Arabic fonts, Latin digits, the `bilingual-ui` CSS rules for pages, and the no-tanween writing rule from 2026-12-20 #2.

Rejected in that thread: `guizang-ppt` (AGPL-3.0, can't ship inside Labib, and it makes HTML rather than .pptx), the `podo/design-agent-skills` catalogue as a whole (it downloads third-party skills when they run, so we can't review them), and Kami (its default font is for personal use only).

Where: Labib's skills live in `labib/packages/catalogue/data/skills/*.md` (credits in `data/NOTICE`). Agents get skills one by one from their catalogue entry (`catalogue/src/hire.ts`). Nothing today gives a skill to every agent, so "installed by default" needs a new set of always-on skills. The Word and PowerPoint output is built in `labib/packages/doc-output` (`instructions.ts`, `reference.ts`) from the reference templates, so `ppt-master`, `docx` and `xlsx` should fit into that path rather than sitting beside it. Spreadsheets today only have `sheet-check`, which checks a sheet but doesn't style it. Every adopted skill gets a credit line in `NOTICE`. Before switching any of them on for everyone, test it on a real Arabic deck and spreadsheet.

Answered (2026-12-21): yes. Install `frontend-design` and `impeccable` in this repo's own Claude Code setup too, for building Labib's screens. Use the per-project install, read its hooks before leaving sessions running unattended, and point it at `labib/packages/ui` first so it doesn't add registered edits to AppuBot's files (see the thread).
