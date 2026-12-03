# Notes («الملاحظات»)

The person's Markdown notes, brought over from the owner's gonote (Azizahmed/gonote: its CodeMirror live-preview editor,
slash menu, callouts, tables, math and per-line direction). A third tab beside Tasks and Schedule on the My tasks page,
and a Tasks | Notes switch on the phone's Tasks tab. Only notes came over; gonote's tasks, meetings, server, Yjs and
Hocuspocus did not.

## Where they live

`@labib/notes` keeps one file per note, `<dataDir>/labib-notes/<id>.md` (folder 0700, files 0600, written whole and
renamed into place): a short header of `key: <JSON value>` lines between `---`, then the body as the person wrote it. A
plain `.md` file dropped into the folder shows as a note (its id from the file name, its title from the first line). A
removed note moves to `labib-notes/.trash/`. Nothing goes to the backend: the Labib computer is the notes server, for its
window, its phones and its bots.

## A note

`NoteSchema` in `packages/protocol/src/wire.ts`: `id`, `title`, `body` (Markdown, up to 1,000,000 characters), `tags`,
`owner` (whose it is on a team's computer), `shared` (the team's), `pinned`, `source` (a person, or the bot that wrote it
with its `threadId`), `createdAt`, `updatedAt`. The list carries `NoteSummary`: no body, its first words (`preview`) and
its first picture (`image`). Pictures and files are the gateway's uploads (`/files/<id>`), linked from the Markdown.

## Methods and event

| Method | Person (owner, admin, member, phone) | Bot (agent token) |
|---|---|---|
| `notes.list {query?, tag?}` | what they may see; the search folds Arabic letter forms | the notes of the member it runs for (all on a personal computer) and the shared |
| `notes.get {id}` | what they may see | the same |
| `notes.add {title?, body?, tags?, shared?, pinned?}` | yes, theirs | yes, marked as the bot's (`source`), never shared or pinned |
| `notes.update {id, patch, base?}` | what they may see; only the owner or an admin shares one | only title, body and tags, and only in a turn the person started |
| `notes.remove {id}` | theirs, or any as admin | never |

`notes.changed {at, id?}` follows every change. It carries the note's id and never its text; a window that has not
opened Notes ignores it.

## Two screens on one note

`notes.update` takes `base`, the `updatedAt` the screen read the note at. When another screen (the window, a phone, a
bot) saved after that, the computer refuses with `conflict` and writes nothing. The window reads the note again and says
it changed elsewhere; the phone shows the newer note and keeps the person's words below to copy.

## Bots

`note_list`, `note_read`, `note_create` and `note_update` (with `append`) on AppuBot's MCP bridge, each one `notes.*` call
with the session's agent token. The rules are decided in the core by the calling bot's id and the turn's origin, not by
the tool text: the chat's latest message from the user side must be the person's (`desktop`, `mobile`, `channel`) for an
update, so a routine's or another bot's turn is refused. No bot tool removes a note.

## In the window

The Notes tab loads only when first opened (`React.lazy`: CodeMirror, the editor and KaTeX stay out of the window until
then). Ask AI opens the chosen bot's chat with the note or the selection already in the composer.

## Send to Tasks

A checklist line (`- [ ] …`) becomes a task of the person's, by their choice only: the button at the line's end (shown
while the pointer is over it), the bar's Send to Tasks, or Ctrl+Shift+Enter (⌘⇧↩), on the line or on every checklist
line of a selection; on the phone, the small button beside each line while the note is read. The task is made with
`tasks.add {title, note}` by the person's own connection, so it is theirs under My tasks' usual team rules (a ticked line
makes a done task). Then the line ends in an HTML comment carrying the task's id:

```markdown
- [ ] Call the bank <!-- task:task_mfx2k01a9c -->
```

Why this form: it lives in the note's Markdown, so it survives a reload, the phone, a bot's read and write and a copy to
another Markdown app; Markdown readers draw nothing for a comment, so the line reads as written anywhere else, in any
language, with no stray link words; and it sits after the words, so editing them keeps it. The editor draws it as In
Tasks, which opens the task on the Tasks tab; a line with it is never sent again. The task's Open its note comes back to
the Notes tab on that note.

One way only: the task takes the line's words and tick when it is sent. Ticking the task or the line afterwards, or
editing either, does not change the other. No note text makes a task on its own: a bot that reads a note sees the
comment as text, and makes tasks only with its own task tools, under their rules.

## Not in this round

HTML embed, Whiteboard, Record meeting, in-place AI rewrite (Keep / Discard) and the spreadsheet table grid. Edits made
offline are not queued.
