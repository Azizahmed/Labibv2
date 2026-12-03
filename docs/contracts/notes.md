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

## Not in this round

HTML embed, Whiteboard, Record meeting, in-place AI rewrite (Keep / Discard) and the spreadsheet table grid. Edits made
offline are not queued.
