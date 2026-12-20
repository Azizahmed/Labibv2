# Feedback log

Comments on the current version, logged as given.

## Status (branch `feat/feedback-2026-12-19`, not committed yet)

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
