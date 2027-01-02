# Feedback log

Comments on the current version, logged as given.

## Status (branch `feat/chrome-extension`, 2026-12-23, extension 0.3.0)

| # | Item | Status | Where |
|---|---|---|---|
| 1 | Humanize the wording everywhere | Done. The extension's Arabic is rewritten in everyday words with no tanween («تبويب» instead of «علامة»), and its English where it was stiff. Also the sign-in card on the desktop and the phone, its notification, the store description and the code email. A test fails on any tanween in these | `labib/extension/src/shared/strings.ts`, `static/_locales`, `labib/packages/ui/src/signIn/strings.ts`, `labib/mobile/src/core/strings.ts`, `bridge/src/host.ts`, `server/src/adapters/messaging/cranl.ts` |
| 2 | The agent can't read the page in front | Fixed in the code, not yet on the owner's computers. A computer now says whether it can take the page; on an older one the chip asks to update Labib there and never shows the page as sent. Tried with a real agent (Claude Code) on Al Jazeera's live page with the owner's question: it asked about the site, then answered with the page's headline. Still to do: merge to `main`, install the new app, build the cloud computer's image and update the owner's cloud computer. Not tried with Antigravity, the agent in the screenshot | `background/sharing.ts` (`old`), `Composer.tsx` (`PageChip`), `tabs.sync` in `handlers.ts` and `bridge/src/wire.ts`, `test/agent.test.ts` |
| 3 | No tool calls or steps | Done in the extension. While the agent works there is one line, «يفكر»; after it, its words alone. Approval cards and questions stay. The desktop and phone apps still show steps: waiting for the owner's answer | `panel/Message.tsx` |
| 4 | New chat keeps the old one | Done, for agents and groups, and for switching chats from the list. Checked in a real browser, three new chats in a row | `panel/Chat.tsx` |
| 5 | Agents list | Done. Avatars 48px (were 40), names a step larger, no dates. Pinned agents and groups are tiles in the middle, by the desktop's own `pinnedTiles`. Names in either script start beside the avatar | `panel/Home.tsx`, `panel.css` |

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

## 2026-12-23 · Labib in Chrome 0.2.0, version `e2c85853`

Comments on the Chrome extension and the desktop app built with it. Logged only; nothing is fixed until the owner says so.

### 1. Humanize the wording everywhere in this version

**Area:** the Chrome extension, every screen, plus the sign-in and shared-tab wording this version added to the desktop and phone apps

> use /humanizer:humanizer for this version eveywhere

Meaning: run the humanizer over all the text this version added, Arabic and English, so it reads like a person wrote it. The screenshot shows the extension's Settings page in Arabic, as an example of the problem.

It also breaks two rules already given on 2026-12-20: no tanween (#2) and everyday Arabic words (#7).

- Tanween: 39 marks on 32 lines of the extension's words. On this screen: «دائمًا», «وكيلًا».
- «أبقِ العلامات مشتركة بعد انتهاء الوكيل»: "أبقِ" is the word #7 flagged, and «العلامات» alone doesn't say browser tabs.
- «دون سؤال عن كل موقع جديد. وتبقى كلمات المرور… بانتظار موافقتك في كل مرة.»: stiff and formal, starts mid-thought.
- «اذكر اسم لبيب في رد على X، فيصل الرد مع المنشور الذي رددت عليه إلى الوكيل الذي تختاره.»: one long chain, hard to follow.
- «مرّر ردودي», «الاسم المطلوب», «السمة»: read like translations of the English.

Where: `labib/extension/src/shared/strings.ts` (about 230 entries, English and Arabic side by side) and `labib/extension/static/_locales/{ar,en}/messages.json`; for the other apps, `labib/packages/ui/src/signIn/strings.ts`, `labib/mobile/src/core/strings.ts` (only the lines this version added) and the approval message in `labib/packages/bridge/src/host.ts` and the sign-in code email in `labib/server/src/adapters/messaging/cranl.ts` (the email changes on the live server only after a merge and deploy). Also `labib/extension/README.md`. Leave alone the Arabic word lists in `background/sensitive.ts`: they match button names on websites, they aren't shown to anyone. When fixing, add a test that fails on tanween in the extension's words, so it can't come back.

![The extension's Settings in Arabic (email covered)](feedback/2026-12-23-01-extension-settings-wording.png)

### 2. The agent still can't read the page in front

**Area:** the Chrome extension, chat with an agent; the cloud computer; the desktop app

> still it doesn't working to make the agent reading from the any page, web page.

Meaning: with Al Jazeera's home page open and its name shown above the message box, the owner asked «إيش هو الخبر الرئيسي لهذه الصفحة؟». The agent took a screenshot of its own computer, looked for a browser there, and answered that it can't see the page and to send a link. It should read the page in front and answer.

Cause (checked in the code and on this machine, not on the cloud computer itself):

- The chat ran on the **cloud computer**. The agent called `list_shared_pages`, a tool only cloud computers have, and its files are under a Linux home. The cloud computer's image hasn't been rebuilt with the browser-control code, so its agents have no tool for the person's browser.
- Switching to this computer wouldn't have helped. The Labib app installed here was built on 2026-12-23 at 15:17, two minutes after PR #11 was merged to `main`, and lacks the new code (no `web_screenshot` in `app.asar` or `bridge.mjs`). `e2c85853` is only on this branch, so any build from `main` removes it.
- The extension hides the problem. `syncNow` in `labib/extension/src/background/sharing.ts` ignores a failed `tabs.sync`, and `PageChip` in `labib/extension/src/panel/Composer.tsx` shows the page's name whether or not the computer can receive it.

To fix:

1. Merge `main` into this branch, then this branch into `main`, so every later build has the code. Rebuild the app and install it.
2. Rebuild the cloud computer's image (`labib/images/computer/Dockerfile`) and update the running cloud computer. Needs the owner's go-ahead, like any deploy.
3. In the extension, check that the connected computer supports this. If it doesn't, the chip says so and how to update, and never shows the page as attached.
4. Try it with a real agent on both computers, on this same page and question, before calling it done. The earlier check used a scripted agent only.

![The page's name shown as attached, and the agent saying it can't see it](feedback/2026-12-23-02-page-not-read-steps-shown.png)

### 3. Don't show tool calls or steps to users

**Area:** the Chrome extension, chat

> I don't want to show the users the tool calling and all this been attached. Even if it's been, I have to click it, but still I don't want to the users see how many steps and all this stuff

Meaning: remove the «7 خطوات» line and the list behind it (tool names, commands, file paths), even closed. Users see the agent's answer only. While it works, one plain line such as «يفكّر» with no tool name; after it finishes, nothing. Questions and approval cards stay, since the person has to answer them.

Where: `Steps` in `labib/extension/src/panel/Message.tsx:102` (both the closed list and the live line, which shows the current tool's title), the `working` line in `labib/extension/src/panel/Chat.tsx:102` if it can carry a tool title, the `chat.step*` words in `src/shared/strings.ts`, `.steps` in `panel.css`, and group chats if they show steps too.

Open question: the desktop and phone apps show steps as well. Logged for the extension only until the owner says otherwise.

![Same screenshot: the steps list](feedback/2026-12-23-02-page-not-read-steps-shown.png)

### 4. New chat doesn't clear the old one

**Area:** the Chrome extension, chat with an agent (+ button)

> When I press to the, new thread, it is not clearing everything. Actually, it's just like in continuously open the same page.

Meaning: pressing + should open an empty chat. Instead the old chat stays on top, each press adds another chat below it, and they share the panel's height. The screenshot shows three: the old messages, one still on «يفكّر», and the new one's greeting at the bottom.

Cause (reproduced in Edge with a small page): in `labib/extension/src/panel/Chat.tsx`, `Chat` gives the message list and the message box next to it the same React key (`key={id ?? 'none'}` on `Scroll`, `key={id ?? botId}` on `Composer`). With two neighbours on one key, React loses track of the old list when the chat changes and never removes it. `Room` does the same with `key={key}`, so new group chats have it too, and so does switching between chats from the chat list.

To fix: give the two different keys in `Chat` and `Room`. Add a browser test that presses + twice and switches chats from the list, for an agent and for a group, and checks that only one message list is on screen and none of the old messages are.

![Three chats stacked in the panel after pressing +](feedback/2026-12-23-04-new-chat-keeps-old.png)

### 5. Agents list: bigger avatars and names, no dates, pinned agents centred like the desktop app

**Area:** the Chrome extension, the home list (agents, groups, pinned)

> I need the avatars. It's coming a bit bigger, and the names of the agents. It is a bit bigger. No need to show the, the, the last date for the conversations. And once it's been attached, I need to be in the middle, same to as what happened in the, normal application.

Meaning:

- Avatars and agent names a bit bigger than now (avatar 40px, name at the 15px body size). Same for group rows, so the list stays even.
- Remove the last conversation's date or time from every row («9:02 ص», «الاثنين»). The last message's line stays, and so does the unread dot.
- "Attached" is read as **pinned** («المثبّتة»): a pinned agent or group shows as a tile in the middle, avatar large with its name under it, like the desktop app, not as a row.

Where: `BotRow` and `GroupRow` in `labib/extension/src/panel/Home.tsx` (`Face`/`GroupFace` `size={40}`, the two `<time>` elements), `.rowbtn` in `panel.css`. For the pinned ones, follow the desktop app's `BotTile` and `GroupPinTile` (`apps/desktop/src/renderer/src/components/layout/Sidebar.tsx`: 56px avatar, 92px-high tile, three across) and use its own `pinnedTiles` from `@labib/ui/pinnedTiles`, which centres a row of fewer than three and puts Labib first.

Also seen in the screenshot: English names («Labib», «Rasikh») sit at the left end of the name's space in the Arabic list, while Arabic names start beside the avatar. They should all start beside the avatar. Same rows, so fix it together with this.

![The agents list in Arabic, with dates and Labib pinned as a row](feedback/2026-12-23-05-agents-list.png)

## 2026-12-28 · final touches, version `ef026c16`

Branch `final-touches`.

#### Decisions

The owner answered on 2026-12-28: "go with recommendation", with changes to 7 and 9 below.

| # | Question | Decision |
|---|---|---|
| 1b | Device logos on the installation page? | Yes, add them, as on the home page |
| 4 | The phone app loses the Labib theme too? | Yes, with light Mono in its place |
| 4 | Where is Mono in Arabic? | First on the right (the row is mirrored); on the left in English |
| 5 | The pages already in Pages? | Keep those shared or built from Pages, take the rest out of the list, delete nothing |
| 5 | "Add to Pages" and "Remove from Pages"? | Yes, both |
| 6 | The dot on the phone's cloud button? | Remove it too |
| 7 | How are the rail's usage rings chosen? | A switch for each agent in Settings › Usage, **on by default** ("make the default is on") |
| 7 | OpenCode's ring? | "only if opencode go subsctiption, also show it as before "no limits"": usage numbers only with an OpenCode Go subscription; without one it says "No limits", as before. Codex keeps its ring |
| 8 | Which OpenCode sign-in fails? | OpenCode Go is the one to get right (read from the same answer). Which computer it was on, cloud or PC, is not said: test both |
| 9 | When does a new default model reach people? | At once, and each release carries the latest choice too |
| 9 | Agents already on Big Pickle? | Move them where Labib picked it; a person's own choice stays |
| 10 | Where do the credits go? | A Licences page on the website, the list cleaned first (10b) |
| 10b | The old speech models' code? | Delete it, and keep the one that hears speech |
| 11 | The logo on dark backgrounds? | Reversed: a white tile with dark eyes. The app icon keeps the dark tile with a thin light edge |
| 11 | Does green go as the brand's colour too? | Yes, everywhere (website, emails, sign-in pages): the logo's charcoal takes its place. Green stays only as a sign that something worked or is available |

Building started on 2026-12-28, on the owner's word: "go with the recommendation, and start the implementation. Use sub-agents."

**Status, 2026-12-29:** all eleven items are built, merged (PR #73) and published on the website, the web app and the backend. The installed apps and the cloud computers get them with 2026.1229.1.

| # | Built | Still to check by hand |
|---|---|---|
| 1, 1b, 3 | Yes, seen on screen | |
| 2 | Yes, tests only | On a phone, in Arabic and English |
| 4 | Yes, seen on screen | The phone's colours on a phone |
| 5 | Yes, the list seen on screen | An agent's own choice between a page and a visual answer |
| 6, 7 | Yes, seen on screen. The rings also measured a 1px line instead of the rail's room, so they hid behind "+N" in a tall window: fixed | OpenCode Go's numbers with a real subscription |
| 8 | Yes, accounts seen on screen with sample data | A real OpenCode Go sign-in, on the cloud and on a PC |
| 9 | Yes, panel seen on screen with sample data | An agent answering on Muse Ember 1.1 Free |
| 10, 10b | Yes | Speech on a real phone. The Licences page must be live before a release with the button hidden |
| 11 | Yes | The icons on real devices, and the emails in a mail program |

Publishing order: the website (it serves the Licences page and the email picture), then the backend, then the apps.

### 1. Website: the «الأجهزة المدعومة» section looks odd; redesign it, with each device's logo

**Area:** the website, home page, "Supported devices"

> this is look very odd from the website, i needs make it better also put the logo from each machine

Meaning:

- Redesign the section so it looks better.
- Show each device's own logo: Windows, Apple (Mac and iPhone), Linux, Android, Chrome. The plain browser has no logo of its own, so it needs a neutral sign such as a globe.

What likely makes it look odd (from the screenshot and the code, not the owner's words):

- Windows, Mac and Linux show the same drawing, a dark box with two eyes, so only the name tells them apart. Android and iPhone share one drawing too.
- Seven cards in two rows of different widths: three wide, then four narrow.
- Seven strong background colours side by side, with large empty areas around small drawings.
- The three computers repeat the same line, «عليه يعمل لبيب والوكلاء.»

Where: `Devices` in `labib/site/components/pages/Home.tsx`, the list in `labib/site/lib/devices.ts`, styles `.dev-list` and `.spot` in `labib/site/app/pages.css`, words `devices.*` in `labib/site/lib/strings.ts`. The site has no device logos yet. The download page (`Download.tsx`) reads the same list, so check it in the same change.

![The supported devices section in Arabic](feedback/2026-12-28-01-website-supported-devices.png)

#### 1b. The installation page (`/download/`) too

> btw for the previous change, for the The installation page as well, same, but no logos.

Meaning: give the installation page the same improvement. **To confirm with the owner, "no logos" can be read two ways:** (a) improve it the same way but leave logos off this page, or (b) it has the same problem, that logos are missing there, so add them. **Answered: (b), add the logos there too.**

Where: `labib/site/components/pages/Download.tsx`. The row of device tiles at the top (`.shelf`) repeats the same drawing for Windows, Mac and Linux, like the home page. Below it, each device has its own part (`Get`) on a strong colour or pattern; Linux and iPhone show only the plain drawing. Styles `.shelf`, `.get-one` and `.pic` in `labib/site/app/pages.css`.

### 2. Phone app, in Arabic: the leader's star is stuck on the left

**Area:** the phone app (Android), agents list, in Arabic

> The star in the mobile application, when it is Arabic, it is, stuck in the left side. See the attached picture.

Meaning: the gold star should sit in its place at the top right of the face, as in English and on the computer. In the screenshot, Labib's star is at the top left, over the hair, while the round notch cut out for it is empty at the top right.

Cause (read in the code, not yet reproduced): in `labib/mobile/src/ui/BotFace.tsx` the star is placed with `[side]: -box.out`. In Arabic the app runs with `I18nManager.forceRTL`, so React Native swaps `right` to `left`. The notch is drawn inside the picture by `cutForStar`, which nothing swaps, so the two part ways. `alignFor` in `kit.tsx` (line 55) already handles this swap for text; the star does not.

To fix: apply the same swap check to the side the star is placed on (`alignFor` itself takes a text direction, so share its check, not the function). Check both kinds of face: a single one (the star at the top right in both languages) and a team's overlapping faces, where `starEnd` puts it on the left in Arabic on purpose (the «غرفة الكتابة» row, `groups.tsx`, `group/[id].tsx`). Look at it on a phone in Arabic and English, also after changing the language without a restart. It reaches people only with a new Android release.

![Labib's star on the left of the face, its notch empty on the right](feedback/2026-12-28-02-mobile-star-wrong-side.png)

### 3. Website: light by default, not dark

**Area:** the website, every page

> for the website, i needs light theme is the Default, not the dark

Meaning: a first-time visitor always sees the light look, even when their phone or computer is set to dark. Dark stays available from the header's button, and a visitor's own choice is still remembered.

Today: the site follows the device, so a device set to dark opens it dark.

Where:

- `labib/site/components/Root.tsx` (line 33) and `labib/site/app/site.css` (lines 37 to 55): drop the `prefers-color-scheme: dark` rules and keep the `data-theme='dark'` ones.
- `labib/site/components/ThemeButton.tsx` (line 6): with nothing chosen, count the page as light, or the first press does nothing.
- `labib/site/lib/meta.ts` (line 41): the browser bar's colour, light by default.
- `labib/site/README.md` (line 33): describes the old behaviour.

The same rules cover the account and operators' pages (`AccountPortal.tsx`, `AdminConsole.tsx`), so they change too. The app itself (desktop, web app, phone) is not part of this.

### 4. Themes: a theme colours the whole app; no Labib theme; light Mono is first and the default

**Area:** the app, Settings › Appearance, and the chat

> For the themes, when I change the themes, not reflect everything inside the applications. So when I choose the orange, the reply is not on orange and, or any colors that color inside the box. What I need from you: one, delete the Labib themes totally. Two. Make the mono is the default and the first one in the left. 3. Make the light mono themes is the default.

Meaning:

- **4a.** A chosen theme shows everywhere in the app. With Orange, the message boxes and the coloured parts inside them are orange too, not only the buttons.
- **4b.** Delete the Labib theme completely, with its own row of tiles in Settings.
- **4c.** Mono is the default theme and the first tile, on the left. (In Arabic the row is mirrored, so "first" is on the right there; to confirm if the owner wants it on the left in both.)
- **4d.** The app opens in light by default: light Mono.

Why it happens today (read in the code, not yet checked on screen):

- Two theme systems lie on top of each other: Labib's own (`html[data-labib-theme]`, on by default) and AppuBot's nine palettes. A palette replaces only the colours it names; the rest stay Labib's.
- **Orange is the worst case.** Its id, `appubot`, is `DEFAULT_PALETTE`, and `paletteCss` writes nothing for the default. So choosing Orange leaves Labib's greens on screen, and with Labib's theme off, the amber in `labib/packages/brand/src/theme.css` (lines 30 to 36) still covers the orange.
- No palette colours the messages: `--ab-user-bubble` and `--ab-agent-bubble` are 3% to 6% of the text colour (`paletteVars`), and a sent message uses the quiet grey `QUIET_BUBBLE` (`ReplyHead.tsx`), a choice made earlier.

Where:

- Palettes, their order and the default: `packages/theme/src/palettes.ts`, `BUILT_IN_THEMES` in `packages/protocol/src/entities.ts` (line 1345). Changing the default means Orange must write its own colours, and Mono must hold with none saved.
- Light by default: `SettingsSchema.theme` (`entities.ts` line 1359), now `system`.
- The Labib theme: `labib/packages/brand/src/labib-theme.css` and `labibTheme.ts`, `labib/packages/ui/src/theme/`, `Appearance.tsx` (line 310), `Paywall.tsx`, `titleBar/watch.ts`, `labib/packages/wiring/src/renderer.ts`.

Take care:

- The website, the web sign-in page and the phone read their colours from `LABIB_TOKENS`. Don't delete those with the theme: #11 changes them. Do the two together.
- The Labib theme also sets fonts, corner sizes and spacing. Decide what stays when it goes; the font choice in Settings is separate.
- People who saved the Labib theme, or never chose one, move to light Mono. Someone who picked another theme, or dark, keeps it.
- The phone has its own Labib look, on by default, and none of the palettes (`labib/mobile/src/core/theme.ts`, `settings.tsx` line 177). To confirm: does this item cover the phone too?
- Check every palette in light and dark, in both languages: messages, code, tables, cards, links, buttons, readable contrast.

### 5. Pages: only the pages the user asked for, like Claude's artifacts

**Area:** Pages («الصفحات»)

> The "pages". This one, it's supposed to be any page or HTML page. It's been requested directly from the user to be built. It's similar to the claude artifact. Now it is showing any HTML files being shown to the user, which is that I don't want it like that.

Meaning: a page is in Pages only when the user directly asked for a page to be built, in a chat or from Pages itself. HTML an agent shows on its own, to explain an answer (a chart, a table, a diagram, a collage), stays in its chat and does not appear in Pages. The owner said much the same on 2026-12-20 (#5 there); that change built the cards and the page's chat, but not this rule.

Why it happens today (read in the code):

- Everything an agent shows with `show_page` is listed. `FileService.list({ pages: true })` in `apps/desktop/src/main/core/services/files.ts` (line 270) keeps every HTML file shown as a `page` part in a chat, and nothing records whether the user asked for it.
- The agents are told to use `show_page` for both: "a chart, a table, a diagram, a photo collage, a page the user asked for" (`bots.ts` line 222).

To build:

- Mark a page when it is made: asked for by the user, or a visual answer. The agent says which when it calls `show_page` (`packages/mcp-bridge/src/bridge.ts`, `agentBridge.showPage`, `storePage`), with clear instructions. One asked for from Pages always counts (`pagesHint` in `chat.ts` already knows).
- Pages lists the marked ones only. When unsure, leave it out of Pages.
- A visual answer still shows in its chat, but its card should not promise it is in Pages. Changing a page keeps its mark.
- A way to put one in by hand would help when the agent guesses wrong: "Add to Pages" on a visual answer in the chat, "Remove from Pages" in Pages (a suggestion, not asked for).

To decide: the pages already in the list carry no mark. Suggested: keep the ones that were shared or built from Pages, take the rest out of the list, and delete nothing (they stay in their chats and in Files).

Check on a cloud computer too (`cloudPages.ts`), on the phone's list if it has one, and that routines' pages follow the same rule.

### 6. The side rail: remove the green dot on the computer button

**Area:** the app, the rail at the side, the cloud or computer button

> In the real bar, when it's a cloud or computer, there is a green dot. No mean for it. Remove it.

("Real bar" is read as the rail.)

Meaning: the button that switches between this computer and the cloud shows its icon alone, with no dot, for either one.

Today: the dot is green while the window is connected to the computer on screen, and gray when it is not. It replaced an older blue dot, for the same complaint that it had no meaning. Remove it in both states; the button's hover label keeps saying in words whether it is connected.

Where: `apps/desktop/src/renderer/src/features/cloud/ComputerMenu.tsx` (line 182, and `data-computer-dot` on line 175), then what is left unused in `computerDot.ts` and `computerDot.test.ts`. `computerDotWords` stays for the hover label.

![The green dot on the rail's cloud button](feedback/2026-12-28-06-rail-cloud-green-dot.png)

### 7. The side rail: the usage rings come and go; always show the ones chosen

**Area:** the app, the rail at the side, the usage rings above Usage («الاستخدام»)

> Showing the usage in this, rail bar is not stable. Sometimes it's showing only closed, sometimes it's showing open code. So I need be, make sure this will be stable to showing wherever it's been, chosen.

(Dictated: "closed" is read as Claude, "open code" as OpenCode or Codex. In the screenshot there are no rings at all, only the Usage button.)

Meaning: the person chooses which agents' usage is on the rail, and those are always there, in the same order. A ring never disappears by itself or gives its place to another.

Why it changes today (read in the code, not reproduced; which of these the owner hit is still to be found):

- There is no choice. The rail shows whatever has numbers at that moment, and only for Claude, Codex and Antigravity (`RAIL_RING_AGENTS` in `UsageRings.tsx`, line 18). OpenCode never gets a ring.
- A ring is dropped, not kept, when a reading says signed out or unavailable, or has no windows (`usageRing` in `usageRingModel.ts`, line 59; `usageRings`, line 82). One bad reading hides it.
- With little height the rings with the least left win the places, and the rest go behind "+N" (`fitRings`, line 98). So which ones show changes with the usage and the window's size.
- Each computer has its own sign-ins and numbers. Switching between this computer and the cloud changes the rings.

To build:

- A saved choice of agents, with a fixed order.
- A chosen agent always keeps its ring. While its numbers load or fail, show the last known ones dimmed, or an empty ring, with the reason on hover (signed out, no plan limits, could not read).
- With little room, keep the chosen order; don't reorder by usage.
- Tests for: a failed reading, a sign-out, a restart, switching computers, a short window.

Where: `apps/desktop/src/renderer/src/components/layout/UsageRings.tsx` and `usageRingModel.ts`, `features/settings/sections/Usage.tsx`, `features/providers/useLimits.ts`, `apps/desktop/src/main/core/services/limits.ts`.

![The rail's foot with no usage rings](feedback/2026-12-28-07-rail-usage.png)

### 8. OpenCode: still asks to log in after signing in; give it accounts like Claude Code

**Area:** Settings, the agents («engines») list and the Accounts page

> When I logged in to the open code, still ask me to log in. What I need is to be same to Claude. So I could just go to the account page and see it all the agent who use it and log to another account within open code, as is the main one it's gonna be for Labib. So I'm gonna focus in it, And in next feature, it's gonna be about open code as well.

Meaning:

- **8a.** After signing in to OpenCode, its row says so, with the account, and stops showing "Log in". In the screenshot it still reads "Ready · Free models · No account needed" with the "Log in" button.
- **8b.** OpenCode gets an "Accounts" button and page like Claude Code's: every account signed in there, which agents use each one, and signing in to another account.
- OpenCode is to be Labib's main engine, so this comes high in the order. The next item is about OpenCode too.

What the code says today:

- 8a: a fix for this same complaint is already out (`0e8e2989`, 2026-12-28, in `live` and in host1's image `41fc73aa`), so either the owner's computer runs something older, or the fix misses a case. **Check the version on that computer first.** The row falls back to "Free models" whenever OpenCode's own list (`opencode auth list --standalone`) comes back empty: `freeLogin` in `providers.ts` (line 192), read by `parseOpenCodeAuthList` in `packages/agent-runtime/src/login.ts` (line 313). `openCodeSignedIn` in `deviceLogin.ts` (line 368) marks it signed in and then reads that list again, so an empty answer would undo it. This is a lead, not a proven cause.
- 8b: several accounts work only for Claude Code, Codex and Google Antigravity (`addProfile` in `providers.ts`, line 737, through `PROFILE_HOME_ENV`); the accounts package turns OpenCode away (`labib/packages/accounts/src/host.ts`, and its test expects that).

To build:

- Find the cause of 8a with a real sign-in, for each plan OpenCode offers (OpenCode, ChatGPT, GitHub Copilot, Grok, a key), on a cloud computer and on a PC, and again after a restart.
- A separate data folder per OpenCode account, so two accounts of one plan can live side by side. OpenCode keeps its sign-ins and its chats' database in the same data folder, so check that old chats still open after a change of account.
- The Accounts page for OpenCode: accounts, the agents on each, add, switch, sign out. One OpenCode account can hold several plans at once, unlike Claude Code: show them under it.
- The free models stay for a person with no account.
- The rail's usage for OpenCode (#7) follows the account in use.

![OpenCode's row still offering Log in, under Claude Code's with its Accounts button](feedback/2026-12-28-08-opencode-log-in.png)

### 9. Admin panel: choose OpenCode's default free model

**Area:** the admin panel on the website (`/admin/`), and the model new agents start on

> I need to add for the admin for Labib in his admin panel, that one in the website, to choose the default model for open code. That will be with each new release, it will be will be a default open code. model why I'm gonna do that? Currently it is give it a big pickles which is very weak one and there is a free default models much better like, Amber that from Moose it is nice one so I will just with each release I'm gonna give it, this default if this free mo- model is been finished I will go Change it in my panel with the next version, it will be changed.

(Dictated: "Amber that from Moose" is **Muse Ember**, Meta's model. OpenCode lists it today, 2026-12-28, as `opencode/muse-ember-1.1-free`, "free for a limited time".)

Meaning:

- The owner picks OpenCode's default model in the admin panel, and people's agents start on it.
- The first choice is Muse Ember 1.1 Free, in place of Big Pickle, which is too weak.
- When a free model ends, the owner picks another there, with no change to the code.

Today: the default is written in the code, `FREE_MODELS_PREFERRED` in `packages/protocol/src/freeModels.ts` (line 34): Big Pickle first, then DeepSeek V4.1 Flash. The panel has no such setting, and only an app release changes the list. A model that has ended is already noticed and skipped (`retiredModelError`).

To build:

- Panel: a section with the free models OpenCode offers now (its public list, `https://opencode.ai/zen/v1/models`), a first choice and a second in case the first ends, and a warning when the chosen one is no longer offered. Each change goes in the panel's record of actions.
- Backend: the choice saved, and a public address the app reads it from. The contract goes in `docs/contracts/backend-api.md`.
- App, on PCs and cloud computers: read it at start and now and then, keep the last answer for when there is no internet, and put it ahead of the built-in list. The built-in list stays as the last resort.
- Accept free models only. OpenCode also sells a paid `muse-ember-1.1` with nearly the same name; the default must never land on it.
- A person's own choice of model is never changed.
- Try Muse Ember with a real agent first: Arabic, Labib's tools, cards and pages, and how it behaves when its free use runs out.

Where: `packages/protocol/src/freeModels.ts`, `chat.ts` (line 1985) and `freeAgent.ts` in `apps/desktop/src/main/core/services`, `labib/server/src/panel/`, `labib/site/components/pages/AdminConsole.tsx`.

### 10. About: hide "View credits" for now

**Area:** the app, Settings › About, the quiet button at the foot («عرض الشكر والتقدير»)

> disable the "view credits" in the about for now

Meaning: the button is not shown. "For now" means hide it, not delete it: the credits screen, its words and its list stay in the code, so it can come back.

**Before hiding it, the credits need another visible place** (read from the licences in the repository):

- Rare UI, some of the app's pieces (code blocks, the animated counter, the agent's status), asks for a visible link to rareui.com "where a visitor or user can find it": an about page, a credits screen, a site footer or a README. View credits is the only place that has it now.
- AppuBot, the project Labib started from, is under Apache 2.0, which asks that its licence and notice go with every copy. The installed app also carries both in its `THIRD_PARTY_NOTICES.txt` file. The web app has no such file to show, so check it there.

To build:

- Hide the button in `apps/desktop/src/renderer/src/features/settings/sections/About.tsx` (lines 130 to 142), and "Credits" in Settings' search (`nav.ts`, line 368), so the search doesn't lead to nothing.
- Update the tests that expect it: `aboutPage.test.ts`, and any search test that finds "Credits".
- Put the credits on a small "Licences" page on the website, Arabic and English, linked quietly from the footer. It goes live before the button is hidden.

**Built on `final-touches`, 2026-12-28.** The button and its search row are behind one name, `SHOW_CREDITS` in `apps/desktop/src/renderer/src/features/settings/nav.ts` (`false`; `true` brings both back). **Release order: the website's Licences page must be live before any release of the app or the web app with the button hidden**, because it becomes the only place a person can find the link Rare UI's licence asks for.

#### 10b. Clean the credits list first

> Yeah, go with that, but the credits, some of them, they are not used anymore, like the voices and many, many things, it's not be used at all. I removed them as it's been part of the appubot

Meaning: the Licences page is agreed. It lists only what Labib really uses; what came with AppuBot and is no longer used comes off.

A first look at the code (each entry is still to be checked before it is removed):

- **Speech models: nearly all go.** The list credits every model in `VOICE_MODELS` (`modelCredits` in `packages/chat-core/src/credits.ts`), but people are offered one, Cohere Transcribe 2 Nano, for hearing, and no downloaded voices (`VOICE_OFFER` in `packages/protocol/src/voiceModels.ts`, line 46). Credit only the offered ones. Check the phone's own list too (`labib/mobile/src/core/voice/phoneModels.ts`).
- **Still in the app, so they stay for now:** sherpa-onnx and Silero VAD (they run hearing on the computer), Rare UI, noVNC, Hugeicons, JetBrains Mono, Geist and Instrument Sans (still installed; whether anything draws with the last two is to be checked).
- **Code taken from other projects** (Synara, T3 Code, Akeru Bot, MonoCode, shadcn/ui): a credit goes only when no file still carries that project's code. Search each file's header for the name.
- **May be missing:** the fonts Labib added (Thmanyah, IBM Plex Sans Arabic, Noto Naskh Arabic, Barlow Condensed). Add those still in use after #4.
- AppuBot's own credit stays: Labib is still built on its code.

Rule for the work: something still inside the app keeps its credit, even if nobody sees it; to drop the credit, remove the thing. The unused speech models, their code and their words could be deleted in the same clean-up, which also makes the app simpler.

One list feeds everything: `packages/chat-core/src/credits.json` and `credits.ts` fill the credits screen and the notices file (`apps/desktop/scripts/notices.mjs`), and should fill the website page too.

### 11. A new logo everywhere; the green Labib goes

**Area:** everything people see: apps, website, templates, emails

> also gonna change the logo for the attached, the green labib no more part of the labib. i needs the change will be refelected everywhere, on the apps, website, templets, emails, eveywhere

Meaning: the attached logo replaces the green one in every place, and the green one is not left anywhere.

The new logo, measured on the owner's full-size picture (2000 × 2000 px, sent 2026-12-28, `labib/packages/brand/assets/logo/labib-logo-source.jpg`), in hundredths of the tile's side:

- A square tile, charcoal `#2e3136`, corners 23.8, with two upright white pill eyes, `#ffffff`.
- Each eye 14.3 wide and 35.8 high, fully round ends, middles at 23.96 and 76.04 across and 46.4 down.
- Draw it as clean shapes (SVG) from these numbers, so it is sharp at any size, instead of cutting it out of the picture as `make-mark.py` does now. Show the owner the drawing beside the picture before using it.

Where it goes, all from `labib/packages/brand` where possible:

- **Source:** `assets/logo/` (mark, full logo with the word LABIB, email mark), `src/logoSvg.ts` (`markSvg`, `logoSvg`, `LOGO_COLORS`), `src/mark.ts` and `mark.css` (the face with moving eyes, and its computer, phone, cloud and browser shapes), `src/webLook.ts`. Then run the scripts that draw every icon: `make-icons.py`, `make-email-mark.py`, `labib/mobile/scripts/make-assets.py`.
- **Desktop:** app icon on Windows, Mac and Linux, the tray, the installer, the rail, loading screens, About, and the other icon choices (amber, dark, midnight). Labib's own agent picture where it is the logo (`labib/packages/ui/src/labibAgent`).
- **Phone:** app icon, Android's adaptive and one-colour icons, notification icon, splash, sign-in and loading screens.
- **Website:** header, footer, favicon, home-screen icon, the picture a shared link shows (`social-pictures.mjs`), the drawings of devices (with #1), questions and prices, the admin and account pages.
- **Backend pages:** sign-in, codes, password, the web app's first screen and its favicon (`labib/server/src/http/look.ts`, `webApp.ts`).
- **Emails:** the mark on top and the colours (`adapters/messaging/template.ts`, designs in `docs/design/emails`). Emails already sent load the picture from the website, so they change too unless the new one gets a new name.
- **Templates and shared pages:** shared agents and pages (`labib/packages/share`), documents, invoices and cards that show the logo (`doc-output`, `genui`).
- **Chrome extension:** its icon, panel and the mark on a shared tab.
- **The repository:** README pictures.

Outside the code, to be done by the owner or with them: the store listings when they open, Google's sign-in screen, the Telegram bot's picture, Zoho mail, EdfaPay's payment page, GitHub and social accounts.

Take care:

- On dark backgrounds the charcoal tile nearly disappears (open question).
- The Labib theme goes with #4, and the website's light default is #3: do #3, #4 and #11 as one change of look.
- When done, search every colour of the old logo (`#6b8f73`, `#f4ecda`, `#627060`, `#1f4a34`, `#8fc7a4`) and look at every icon by eye. Several tests hold today's logo and colours (`icons.test.ts`, `labibTheme.test.ts`, `webLook.test.ts`, `brandLogo.test.ts`, `mark.test.ts`).
- The website and backend change when published. The desktop, the phone, the extension and the cloud computers need new releases, so the old logo stays on people's devices until they update.

![The new logo: a charcoal tile with two white eyes](feedback/2026-12-28-11-new-logo.png)

## 2026-12-29 · after the final touches, version 2026.1229.1

Logged first ("just log them for now"), then the owner said to build, on 2026-12-29: "start building". Branch `feat/dark-pages-dashboards`.

**Status, 2026-12-29:** all five are built and seen on screen with sample data. Not merged, not published. The app, the phone and the cloud computers get them in the next version, and What's new is written then.

| # | Built | To know |
|---|---|---|
| 1 | The dark look from the owner's greys, in the app, web app, phone and website, and shared pages | The phone's look was tested in code, not seen on a phone |
| 2 | The nine Arabic theme names | |
| 3 | The menu on a page (right click, "…", its tab): open, share, save, go to the chat, remove, delete. One share window with a password, an end date, Copy and Stop | The password and deleting for good need the cloud computer's next image. A page changed after sharing keeps its old version at its link |
| 4 | "Build" and "Edit this" in the three small chat boxes, with the agent's face | |
| 5 | The list of dashboards, tabs, rename, delete, sharing with the latest numbers; agents make a dashboard when asked | Diagrams, and pictures linked from other sites, are also left out of a shared dashboard, besides interactive cards, video and sound. Sharing one needs the cloud computer's next image |

Found and fixed on the way: Pages said "No pages" when the list could not be read (it now says so and reads it again); and on the web app only, the titles of workflow steps sat on top of their fields.

### 1. The dark theme is too dark; use the dark colours of the owner's T3 Code theme

**Area:** the app's dark look

> The dark theme, I need it, not the current one, this the so dark theme. I need it same as the current in T3 that I made it actually. That which is similar or close to, cloud code, dark, theme. It is coming lighter and easy to read and enjoy to see. Can you just like give me the, the, the, the current for the, T3code that I'm choosing now?

(Dictated: "cloud code" is read as Claude Code.)

Meaning: replace today's near-black dark with the dark side of the theme the owner uses in T3 Code: a lighter, warm grey with soft off-white text, easier to read. The light look is not part of this.

The theme is the owner's own, named "Claude" (read from T3 Code on 2026-12-29, whole file: [feedback/2026-12-29-01-t3-claude-theme.json](feedback/2026-12-29-01-t3-claude-theme.json)). Its dark colours beside Labib's dark Mono:

| Part | Labib today | T3 Code, "Claude" |
|---|---|---|
| Side bar | `#0b0b0b` | `#1f1e1d` |
| Page | `#151515` | `#262624` |
| Cards, menus, the writing box | `#1c1c1c` | `#30302e` |
| Text | `#f5f5f5` | `#eceae2` |
| Quiet text | the text at 58% or more | `#9c9a92` |
| Accent (buttons) | `#c8c8c8` | `#c96442` |
| Your messages | from the accent | `#393937`, text `#eceae2` |
| Lines | the text at 7% to 9% | `#3e3e38` |
| Code | from the text | `#1f1e1d`, text `#e5e3d8` |
| Chosen row in the side bar | from the text | `#30302e` |

Contrast, measured: text on the page 12.6:1 (16.7:1 today), on cards 11.0:1, quiet text on the page 5.4:1. All read well, and the page's tone passes the rule for a dark theme in `paletteProblems`.

Where: dark Mono in `packages/theme/src/palettes.ts` (line 40), the same values in `packages/theme/src/tokens.css` (line 165), `packages/theme/src/index.ts` (line 59) and `backgrounds.ts` (line 37), and the phone's copy in `labib/mobile/src/core/theme.ts` (line 85). A theme holds five colours and derives the rest, so the message colour, lines and code need checking against the table.

**Decided on 2026-12-29** (the owner: "go with your recommendations for the dark theme"):

- **The accent.** T3's greys and text; the buttons stay neutral, as Mono is. Someone who wants orange has the Orange theme.
- **How far it reaches.** The app on every computer, the web app, the phone and the website's dark look, so they match.
- **The other themes' dark sides** (Orange, Paper, Slate and the rest) are lifted to the same lightness, each in its own tint.

### 2. Better Arabic names for the themes

**Area:** Settings › Appearance («المظهر»), the themes' names in Arabic

> the sconed log is the name of The themes in Arabic. Can you change them to be, something related to what it's been showing? Like, Tuhlebi, Barkuki. I mean, I need better names.

("Tuhlebi" and "Barkuki" are read as «طحلبي» and «برقوقي», two of today's names, given as examples of what to change.)

Meaning: each Arabic name says what the person sees. Today's are word for word from English (Moss, Plum, Slate) and few people would picture the colour from them. The new names are the plain name of the theme's colour.

**Decided on 2026-12-29:** the owner went through the suggested names and changed two: «مونو خل اسمه أحادي. عاجي خله كريمي».

| Theme | Its colour | Arabic today | New name |
|---|---|---|---|
| Mono | charcoal on white | أحادي اللون | أحادي |
| Orange theme | orange | ثيم برتقالي | برتقالي |
| Paper | cream page, blue buttons | ورق | كريمي |
| Slate | blue | أردوازي | أزرق |
| Ocean | teal | محيطي | فيروزي |
| Moss | green | طحلبي | أخضر |
| Cocoa | brown | كاكاو | بني |
| Rose | pink | وردي | وردي (stays) |
| Plum | purple | برقوقي | بنفسجي |

Where: `appearance.theme.*` in `packages/chat-core/src/i18n/upstream/core.ar.ts` (lines 161 to 169), and the backgrounds with the same names, `appearance.background.*`, there (from line 153) and in `translations.ts` (from line 145). The names inside the code and the English ones do not change, so saved choices keep working. The Arabic What's new for 2026.1229.1 says «Mono الفاتحة»: use the new name there too.

### 3. Pages: a menu on right click, to share a page (with a password if wanted) or delete it

**Area:** Pages («الصفحات»), each page's card

> In pages, I need give the ability to right click to any one of these pages and have a multi option to do. First share page "which gonna give a public link that give ability to anyone to access it, and use can choose a password for it " it already builded, i needs to link it right" second is delete the page.

Meaning: a right click on a page opens a menu.

- **3a. Share page.** Gives a public link that opens for anyone, and the person may set a password for it.
- **3b. Delete page.**

What the code says today:

- **The link is built, the password is not.** `shares.createPage` (`labib/packages/share/src/host.ts`, line 364) makes a public link with an end date, and a small button under each card already calls it (`usePageActions` in `PagesView.tsx`). No password was found anywhere in page sharing: the request, the saved link and the public page (`/p/<key>`) have none.
- **Links work on a cloud computer only.** On a PC the button answers that share links come with a cloud computer, because a PC has no public address.
- A link shows the page as it was when shared: a copy is kept, and later changes do not reach it.
- **No delete exists.** "Remove from Pages" only takes a page out of the list; the file stays in its chat and in Files.
- The app has a ready right-click menu (`contextMenu`, used by the chats list in `Sidebar.tsx`).

To build:

- The menu on each card, and on an open page's tab, also from the keyboard. Share page and Delete page, beside what the small buttons do today (Open, Save as file, Go to the chat, Remove from Pages).
- Share page opens a small window: a switch for a password, the end date, then the link with Copy. For a page already shared it shows its link, lets the password be changed or removed, and stops the link.
- The password: only its hash is kept, on the computer; the public page asks for it in Arabic and English and shows nothing of the page before it, not even its title; tries are limited per visitor. The key and the password never go in a log.
- Delete page asks first, then deletes the file and stops its public link. Its chat says the page was deleted, instead of a broken card.
- A cloud computer needs its update before the password works there; on an older one, hide the password choice.

**Decided on 2026-12-29** (the owner: "go with your recommendations for the pages menu"):

- **On a PC with no cloud computer:** Share page is there, and says that the link comes with a cloud computer, with a button to the plans.
- **Remove from Pages stays beside Delete.** Remove hides a page from the list, Delete deletes it for good and stops its link.
- **The small buttons under each card go.** Everything is in the menu, with one "…" button for touch and for people who don't right-click.

### 4. The small chat box in Pages, Dashboard and Workflows: one fixed name that says what it is for

**Area:** the small chat box at the bottom corner of Pages («الصفحات»), Dashboard («لوحة المعلومات») and Workflows («سير العمل»)

> also i needs to change the small agent on pages, dashboard and automation secions, i needs to be a one name which "build a page with your agent", ""build a dashboard with your agent", "build an automation with your agent", in arabic "أنشى صفحة مع وكليك" .. etc

Meaning: the closed box always shows the same words in each section, saying what a person can do with it:

| Section | Shows today | English | Arabic |
|---|---|---|---|
| Pages | New page, or the open page's name | Build a page with your agent | أنشئ صفحة مع وكيلك |
| Dashboard | the board's name | Build a dashboard with your agent | أنشئ لوحة مع وكيلك |
| Workflows | the workflow's name | Build a workflow with your agent | أنشئ سير عمل مع وكيلك |

(The owner's Arabic is typed quickly, "أنشى صفحة مع وكليك"; spelled right it is «أنشئ صفحة مع وكيلك». It is an order rather than the noun the writing brief asks of buttons: the owner chose these words.)

Where: the heading in `features/pages/PageChat.tsx` (`heading`), `features/dashboard/DashboardChat.tsx` (`board.name`, line 186) and `features/workflows/WorkflowChat.tsx` (`s.name`), all under `apps/desktop/src/renderer/src`. New words in Arabic and English.

Take care:

- The closed box cuts its name at 180px (`workflowChat.css`, line 59). The new names are longer, so it needs more room, in a narrow window too.
- In Pages, "New page" / «صفحة جديدة» is also the title of the chat it starts, and the computer knows a chat started from Pages by it (`startedInPages` in `services/files.ts`). Change the box's heading only, not that title.

**Decided on 2026-12-29:**

> go with the reocmmandtion ,also  it is the workflow. Also, if it's been open, change it from build to edit, So in workflow, once it's been opened, in the in the workflow itself, say like "Edit this workflow with your agent".

- **The word is "workflow"**, «سير عمل», as the section is called.
- **"Build" becomes "Edit this" once a page, dashboard or workflow is open:**

| Section | English | Arabic |
|---|---|---|
| Pages, a page open | Edit this page with your agent | عدّل هذه الصفحة مع وكيلك |
| Dashboard, a dashboard open | Edit this dashboard with your agent | عدّل هذه اللوحة مع وكيلك |
| Workflows, a workflow open | Edit this workflow with your agent | عدّل سير العمل هذا مع وكيلك |

- "Build" stays where there is nothing to edit yet: the list of pages, the list of dashboards (#5 below), a blank new workflow.
- **These words show on the closed box.** Opened to chat, the box shows the page's, board's or workflow's own name, as recommended.
- **The agent's face in all three**, in place of the blue arrow in Workflows.

![The box in Pages](feedback/2026-12-29-04-chat-box-pages.png)
![The box in Dashboard](feedback/2026-12-29-04-chat-box-dashboard.png)
![The box in Workflows](feedback/2026-12-29-04-chat-box-workflows.png)

### 5. Dashboard: works like Pages, with a list first, right click, delete, and a link with a password

**Area:** the Dashboard («لوحة المعلومات»)

> Dashboard, same as pages, It's gonna be the first one, is where each dashboard and with its name, and once I click it in it, it will be accessed to this dashboard. Also, it can be created from the agents, and it has a right, right click, and it can be deleted and it can be shared with the password as well. So, same exact idea with the pages.

("The first one" is read as: the first thing the Dashboard section shows is the list. It could also mean the first tab, which is the same thing in Pages.)

Meaning:

- **5a.** The section opens on a list of the dashboards, each a card with its name, like Pages. A press opens that dashboard in a tab beside the list's tab.
- **5b.** An agent can create a dashboard, from the small chat box or from any chat.
- **5c.** A right click on a dashboard opens the same menu as Pages (#3): share, with a password if wanted, and delete.

What the code says today:

- There is no list. The section opens on the last dashboard used, with the others as tabs (`DashboardTabsBar` in `DashboardView.tsx`).
- A right click on a tab already offers Rename and Delete; Delete is missing when only one dashboard is left.
- **Agents cannot create a dashboard.** Their tools list, set and remove cards (`packages/mcp-bridge/src/dashboardTools.ts`); only the person makes a new one (`dashboard.createBoard`).
- **A dashboard cannot be shared at all.** The public links carry pages and agents only (`labib/packages/share`).

To build:

- The list, as Pages has it: a small picture of each dashboard, its name, when it last changed, search and order. Share the Pages code for the list, tabs and menu rather than copying it.
- A tool for agents to create and name a dashboard, then fill it, told to do so only when the person asks for one. The new dashboard opens when it was asked for from the Dashboard.
- Deleting the last dashboard leaves an empty list.
- Sharing: the same window, link, end date and password as #3, built once for both. The public page is for reading only: no buttons, no refresh, no agent names, and never the command or address a card gets its numbers from. A dashboard may hold private numbers, so the share window shows what will be public.
- Do it after #3, on the same parts. Links need a cloud computer, as for pages.

**Decided on 2026-12-29** (the owner: "go with your recommendations for the dashboard, and start building"):

- **A shared link shows the latest numbers** each time it is opened.
- **Only the person deletes a whole dashboard.** An agent creates and changes them.
- **Interactive cards and video are left out** of a shared dashboard in the first version, with a line in their place saying so.

## 2026-12-29 · second list, after version 2026.1229.2

Logged first ("Log this one, don't implement it."), then built the same day on branch `cool-message-boxes`: "build them, test them then merge it the main, then publish them and make them life".

| # | Item | Status | Where |
|---|---|---|---|
| 1 | The black square in a new agent's chat | Built. An agent's own greeting no longer turns the button into Stop; Stop shows once the person has written. On a computer and on the phone, from the next app version | `onlyOpening` in `lib/actions.ts` and in the phone's `src/core/chatView.ts` |
| 2 | A page for each ready team, with Hire the team | Built. The hire button opens `labib://hire?team=<id>`; when nothing opens, the page asks to install Labib. The computer app opens the team from its next version | `labib/site/components/pages/Team.tsx`, `components/HireTeam.tsx`, `features/apps/marketTeam.ts` |
| 3 | The foot of the page in one line | Built, for windows 1130 pixels wide or more; narrower ones still wrap | `labib/site/app/site.css` |
| 4 | A team's room: the agents' messages open from the start | Built on branch `open-room-replies`. Each message shows whole under its title; a press still folds it. The phone already showed them whole | `features/groups/RoomTalk.tsx` |

### 4. A team's room: the replies are folded

**Area:** the app, a team's room

> When I in the chat team, by default the replies is disabled. So I have to click to open each one of the chats replies. I need it by default, it will be enabled so I can see the chat messages with its titles.

![Three folded messages in a team's room, their arrows circled](feedback/2026-12-29-b4-room-replies.png)

### 1. A new agent's chat looks as if voice mode is on

**Area:** the app, the writing box in a new agent's chat

> When I created a new agent, it is by default it give a feeling that it's been, voice mode is working. See the attached.

![The writing box of a new agent, with the black square button circled](feedback/2026-12-29-b1-new-agent-stop-button.png)

Meaning: right after an agent is made, the round button in the writing box is a black square beside the microphone, which reads as a recording that is running.

What the code says today: the square is Stop, not voice. It shows while the agent works and nothing is typed (`features/chat/Composer.tsx`, the `running && !hasDraft` button). A new agent starts by greeting the person (`ChatService.greet`), so its chat opens on Stop although the person asked for nothing. Not reproduced yet: check whether it goes away when the greeting ends or waits for an answer.

Idea: during the greeting, show the usual button instead of Stop.

### 2. Website: press a team to see everything about it, and hire it from there

**Area:** the website's front page, the teams part

> In the website, in this page or this part, when I click to any of this team, including the founding, founding team, I need to show all the information about this team. What they does, their skills, each one of these, member, what it has to be do, and this all information is already there. So I need to just to show them up, and there is ability to click to this team to be hired from the website. Once he click it, if he install the, the Labib, it will be open to the team directory. But if it's not, it's, it's gonna ask them to install Labib.

![The Founding team's house and the other teams under it](feedback/2026-12-29-b2-website-teams.png)

Meaning:

- **2a.** Every team can be pressed, the Founding team too. It shows what the team does, and for each member the job, the skills and what they take care of.
- **2b.** A Hire button there. With Labib installed, it opens the app on that team in the team directory. Without it, it asks the person to install Labib.

What the code says today:

- The words exist in both languages in `labib/packages/catalogue/data/teams/*.md`. The website reads only names, roles and faces (`readTeam` in `labib/site/lib/catalogue.ts`). The parts to change are `components/House.tsx` and `Teams` in `components/pages/Home.tsx`.
- The app has a link that opens a shared agent (`labib://agent/add`), but none for a team. It needs one, on the desktop and the phone, so hiring from the website works only from the next app version.
- A website cannot ask a browser whether an app is installed. The usual way: try to open the app, and show "Install Labib" on the page if nothing opened.

### 3. Website: the foot of the page in one line, Arabic and English

**Area:** the website, the foot of every page

> In the foot of the page in the main website, I need them. It will be in the just one line for both English and Arabic.

![The foot of the page, with the copyright alone on a second line](feedback/2026-12-29-b3-website-footer.png)

Meaning: the logo, the links, the support address and "© 2026 Labib" on one line in both languages. Today the copyright falls to a second line.

Where: `.foot-site` in `labib/site/app/site.css` (line 107), drawn by `Footer` in `components/Chrome.tsx`. On a phone there is no room for one line, so it is read as computer screens only.

## 2026-12-30

Logged first; not built.

### 1. A subscriber is not asked where the agents work: always in the cloud

**Area:** the first time a cloud computer opens on a computer, and Settings › Account

> How you come up with this, screen? I think we, we, remove the idea be- be- be- be- be- behind I'm gonna have two computers. The anyone he gonna buy the subscription is gonna be totally on a cloud, and, the, the current PC only will be just a normal reflection what happened in, in the cloud. So the cloud is gonna be the main computer.

![The choice between the cloud only and the cloud with this computer](feedback/2026-12-30-01-cloud-or-both.png)

Meaning: no choice. With a plan, everything lives and runs in the cloud, and the computer shows it. This is already the decision in `docs/HOME-PLAN.md`: "Always in the cloud. No 'run on my computer' choice".

What the code says today:

- "One home" is built, and an account that has it never sees this choice. It begins only for accounts named in the backend's `SYNC_ACCOUNTS`, which is the owner's account only. Every other subscriber still gets the old way: this screen (`Start` in `features/cloud/CloudWelcome.tsx`), the same choice in Settings › Account (`sections/Account.tsx`), and this computer in the list of computers (`ComputerMenu.tsx`).
- To finish it: do the "One home" trial (step 10 in `docs/LAUNCH-LIST.md`), turn `SYNC_ACCOUNTS` on for everyone, then delete the choice from both screens. Deleting the choice alone would only hide it: without "One home" those accounts' computers would not follow the cloud.

## 2027-01-02 · after owner tests 54 to 59, version 2027.102.1

Built on 2027-01-02 (branch `fix/panel-and-live-faces`), not released. A finished reply lost its "Worked for" too, and a screen reader hears each state in words. A leader’s gold star steps to the other corner while its face shows what it does.

### 1. No seconds in the chat; the agent's face shows what it is doing

**Area:** the chat and rooms, on the computer, the web and the phone

> I don't want, showing the user, the time spent, since it's been, sent the message. So I don't want to see the seconds in the chat. Instead of that, you could just change it to, thinking, working, writing, and all this thing. You could just put them inside the avatar itself as animation.

Meaning: no clock and no count of seconds anywhere in a chat. While an agent answers, its own face moves to show the state: thinking, working, writing, waiting for the person.

To settle when it is built: whether a finished reply also loses "Worked for 12 sec" (read as yes: no seconds in the chat), and whether a screen reader still hears the state in words (it should).

Where the time shows today:

- Computer and web: `LiveElapsed` (`features/chat/LiveTimer.tsx`), used in `AgentTurn.tsx` (the working row), `WorkTrail.tsx`, `ToolRow.tsx` and `features/groups/GroupView.tsx`. After the reply: `labib.app.work.workedFor` and `replyMetaWords` in `ReplyHead.tsx`.
- Phone: `workedFor` in `labib/mobile/src/core/chatView.ts`, and the words `chat.worked`.

## 2027-01-02 · the admin panel tried by hand, as the owner and as each employee

Asked by the owner. All 18 built on 2027-01-02 (branch `fix/panel-and-live-faces`), not released; 9: customers’ payments and prices are for the owner, finance and view only. 5: the payment service allows one refund for each payment, so the rest can’t follow: the page says so first and asks for a tick. The live panel was only read (25 sections, all open). Everything that changes something was done on a private copy on this PC with invented people: owner, support, finance, technical, view only.

**Serious**

1. A technical employee can remove a server, stop it, or add a new one with no authenticator code and no second look. A server added at a plain `http` address that does not answer was accepted and became the only active one: new customers' computers would go there. The one guard: a server with computers on it cannot be removed. (`setServerState`, `addServer`, `createEnrolToken` in `labib/server/src/panel/service.ts`)
2. "Remove" on a server works at one press, for the owner too. On the live panel the button is there on `oci1`. (`AdminConsole.tsx`, `handleServerState`)

**Should be fixed before customers**

3. "Needs your attention" says nothing is due while new complaints wait, an outage is open, cards are refused again and again, or a payment is "Paid, not delivered". The live list has three such payments. (`OpsService.dueNow`)
4. Text being typed (an answer to a customer) is lost when another section is opened, with no warning.
5. After a part of a payment is given back, the rest can never be refunded from the panel, and nothing says so before. (`OpsActs.refundMeans`)
6. An invoice can be saved as "issued" with no number and no link, and then leaves the list of missing invoices.
7. A bank dispute is accepted for an order that does not exist; the answer to the bank then fails.
8. There is no button to delete a customer's account or call it off. The server can do both (`/v1/admin/customers/:id/delete`).
9. Technical staff see every customer's payments and prices on the customer's page, though the payments section is closed to them. So does support. Decide who needs it.

**Smaller**

10. Refreshing the page, or changing the language, goes back to the first page.
11. Customers: the first 100 only, newest first, no filter for paying or late. Search finds email and name, not an order number or a company.
12. A complaint can be given to someone who cannot answer it (finance, view only).
13. A cost with no amount ticks "costs recorded" in the launch list.
14. The automatic "we got your message" email has the title "A reply from Labib's team".
15. Staff: after an error, the last person's secret key stays on the page under the error.
16. The audit log and reports are wider than their box on a large screen; the log shows account numbers, not emails.
17. Labib's own staff are counted as customers.
18. The foot of the page is on two lines again on a large screen (asked as one line on 2026-12-29).

**Worked**: wrong sign-ins all get one answer; a code works once; five wrong codes lock; an idle session ends after 30 minutes; a removed employee is out at once; each role is refused what is not theirs (every request by all 5 roles); refund, free days, new email, suspending, a company's new manager; every kind of record; a complaint from the customer's page to the answer and back, seen by that customer alone; the outage on the status page; a price notice refused without 30 days; English; phone width.
