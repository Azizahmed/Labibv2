# My tasks («مهامي»)

Round 2, feature 1 (builds/features/BACKLOG-2026-12-01.md §1, the owner's six decisions accepted). The person's tasks,
added by them or captured by a bot, in one list on the computer, the window and the phone.

## Where they live

`@labib/tasks` keeps one file per workspace, `<dataDir>/labib-tasks.json` (mode 0600, written whole and renamed into
place). A workspace switch makes a new core and so a new host on the other folder. Nothing goes to the backend. A team's
cloud computer keeps its team's list in its own data folder.

## A task

`TaskSchema` in `packages/protocol/src/wire.ts`: `id`, `title`, `notes`, `status` (`todo` · `in_progress` · `done`),
`priority` (`urgent` · `high` · `normal` · `low`), `due` and `start` (the day alone, `YYYY-MM-DD`), `time` (the due
day's time, `HH:MM` on the computer's clock, only with `due`), `duration` (a meeting's length in minutes, only with
`time`), `calendar` (the event a synced task was copied to: `app`, `eventId`, `url`; set by the computer alone), `assignee` (a person,
by team member id or none for the computer's own person, or a bot by id), `owner` (whose it is on a team's computer),
`shared` (the team's), `team` (a label), `parentId` (a subtask), `blockedBy` (ids it waits on), `source` (a person, or the
bot that captured it with its `threadId`), `review` (`pending` · `kept` · `dismissed`, captured tasks only), `suggested`
(what the Office manager suggested: `priority`, `due`), `createdAt`, `updatedAt`, `doneAt`, `note` (the note a checklist
line was sent from with Notes' Send to Tasks: the task opens it; `tasks.add` takes it from a person only, a bot's is
dropped).

## Methods and event

| Method | Owner · full phone | Limited device | Bot (agent token) |
|---|---|---|---|
| `tasks.list {dismissed?}` | what they may see | what they may see | tasks it captured or that are assigned to it; the Office manager: all |
| `tasks.add` | yes | yes | yes: always captured for the person (`review: pending`); assigned to itself only when the turn came from the person |
| `tasks.update {id, patch}` | what they may see | what they may see | only tasks assigned to itself, and only title, notes, status, priority, dates, blockedBy |
| `tasks.remove {id}` | theirs, or any as admin | theirs | never (`checkRole`) |
| `tasks.sync.get` · `tasks.sync.set {app}` | the computer's owner, an admin, the owner's own phone | never | never (`checkRole`) |

A task with no `time` is all day, as every task was before round 2's findings. Clearing `due` clears `time` and
`duration`; clearing `time` clears `duration`. The file is `{ version: 2, items, sync: { app } }`; a version 1 file reads
as it is and is written again as version 2.

`tasks.changed {at}` follows every change. It carries no task, so a member's window never hears another's private one;
clients read `tasks.list` again.

## Who sees what (decision 1)

The core builds the viewer from the connection, never from the call: the computer's owner, a team admin (whose devices
pair as `owner`) and the owner's own phone (a `full` device of no member) see every task; a team member (`full` or
`limited`, `CallCtx.member`) sees their own (`owner` = their id) and the shared ones. Only the assignee or an admin ticks
off a person's task. A member who hands a task to another member puts it on the shared list.

## Bots (decisions 2 and 6)

`task_capture`, `task_list` and `task_update` on AppuBot's MCP bridge, each one `tasks.*` call with the session's agent
token. Any bot may add a task for the person without asking; it shows "Captured by <bot>" with a link to the chat and
Keep / Dismiss. A bot never completes, keeps, dismisses or removes the person's task. It assigns a task to itself only
for work the person asked for: the chat's latest message from the user side must be the person's (`desktop`, `mobile`,
`channel`), so a routine's or another bot's turn is refused. Routines stay in Routines.

**Labib's own tasks first (finding #67).** When the person asks to add a task, to be reminded or to set a meeting, the
bots use `task_capture` (and the Office manager `office_task_capture`), not Google Calendar, Meet or another calendar
app, unless the person names that app. Their tool descriptions and every bot's instructions (`TASKS_INSTRUCTION`, in
`renderAgentInstructions`) say so. They pass the day in `due`, the time in `time` (the tool reads "17:00", "5 pm",
«5 العصر») and the length in `minutes` or the end in `end`, and keep the time out of the title.

## Calendar sync (finding #67)

Off by default. The person switches it on beside the view tabs, to a calendar connected in Apps (Google Calendar for
now: `labib/packages/tasks/src/calendar.ts`, through `ComposioService.runForPerson`). **One way for this round:** a task
with a day and a time that is the person's (assigned to them, not a member's, not dismissed, and kept if a bot captured
it) gets an event; a change of title, notes, day, time or length updates it; a time taken away, a dismiss or a delete
removes it. A finished task keeps its event; a past day gets none. Changes made in the calendar don't come back.

## The Office manager (decision 4)

`office_tasks` (read only, fenced as data) and `office_task_capture` (a capture with the priority and due day it
suggests, marked in `suggested`). It still cannot answer a request or accept a card.

## Reminders (decision 3)

The rail's badge (and the phone's Tasks tab badge) counts the person's open tasks due today or overdue. No notification
until push works (#46).

## Not in this round

Gantt (decision 5) comes next. The phone has the list (view, add, tick off, Keep / Dismiss); Schedule stays on the
computer for now.
