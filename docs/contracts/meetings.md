# Meetings Contract (`@labib/meetings`)

## Architecture
- **Audio capture and transcription run 100% in the user's browser or desktop renderer** via `@labib/dictation/meeting` (`meetingWorker.ts`, single TinyASR Web Worker with turn-based `second()` + `tinylid` for Arabic/English auto-detection).
- **Zero audio load** on `labib/server` or cloud computers (`apps/headless` stores plain-text transcripts and minutes only).
- **Any agent can attend or analyze** any meeting because transcripts are plain text saved locally on the computer and exposed via MCP bridge tools (`meeting_list`, `meeting_read`, `meeting_search`, `meeting_import`, `meeting_save_summary`).

## Storage Layout
Per meeting under `<dataDir>/labib-meetings/<id>/` (where `<id>` matches `/^mtg_[a-zA-Z0-9_-]{4,64}$/`):
- `meeting.json` — metadata (`title`, `mode`, `status`, `language`, `botId`, `threadId`, `noteId`, `taskIds`, `summary`, `owner`, `shared`, `startedAt`, `endedAt`, `durationMs`, timestamps), written atomically with mode `0o600`.
- `transcript.jsonl` — append-only JSON lines of `MeetingSegment` (`id`, `atMs`, `speaker`, `speakerName?`, `text`, `lang?`, `note?`), mode `0o600`. Corrupt trailing lines from crashes are ignored on reload.
- Deleted meetings move to `<dataDir>/labib-meetings/.trash/<id>.<ts>`.

## Protocol Methods & Events (`packages/protocol/src/meetings.ts`, joined in `wire.ts`)
- `meetings.list` (`{ query?, botId? }` → `{ items: MeetingSummary[] }`)
- `meetings.get` (`{ id }` → `Meeting`)
- `meetings.start` (`MeetingStartInput` → `Meeting`)
- `meetings.append` (`{ id, segments }` → `{ count, updatedAt }`)
- `meetings.finish` (`{ id, durationMs?, summary? }` → `Meeting`)
- `meetings.update` (`{ id, patch }` → `Meeting`)
- `meetings.remove` (`{ id }` → `{ ok: true }`)
- Event: `meetings.changed` (`{ at, id? }`, carries no transcript text).

## Role & Team Isolation (`labib/packages/meetings/src/rules.ts`)
- **Owner / team admin:** sees and manages all meetings.
- **Team member:** sees own meetings and `shared` meetings; edits/deletes only own meetings.
- **Agent (`role: 'agent'`):**
  - Can `meetings.list` and `meetings.get` for its member's meetings (or all on a solo computer) and shared meetings.
  - Can `meetings.start` **only** with `mode: 'composio'` and `ended: true` (external transcript import; `botId` and `owner` forced server-side). Live/in-person starts are rejected with `forbidden`.
  - Can `meetings.update` **only** `title`, `summary`, `noteId`, `taskIds` during a person-started turn (`PERSON_VIAS`). Routine or bot-to-bot turns are rejected with `forbidden`.
  - Cannot call `meetings.append`, `meetings.finish`, or `meetings.remove`.

## Turn-Based Hearing & Echo Suppression (`labib/packages/dictation/src/meetingTurn.ts`)
- Modes: `screen` (pick a browser tab, window, or screen via `getDisplayMedia` with audio + always-on mic), `online` (system audio + mic), `in-person` (mic only), and `composio` (imported finished external transcript).
- Calls `getDisplayMedia` before microphone or RPC requests to preserve the browser user gesture; keeps video tracks disabled while live (speech audio only) and supports switching the shared screen/tab mid-meeting (`Change screen`).
- Desktop Windows/Linux exposes `labib:listScreens` / `labib:pickScreen` so users can choose a specific screen or window for loopback capture; macOS uses `useSystemPicker: true`.
- Mock web preview runs real browser Share Screen + microphone + TinyASR by default; append `?meetings=sim` for simulated bilingual turns.
- Splits audio into 2–25 s speech turns on silence (~900 ms hangover) to avoid TinyASR issue 107 pause drops and bound WASM memory over long meetings.
- Online/screen modes gate `you` turns when `others` RMS energy is loud and drop duplicate `you` text matching recent `others` segments (≥75% token overlap within 6 s).

## Composio Integration
When Zoom, Microsoft Teams, or Google Meet is connected through Composio, any agent can fetch finished cloud transcripts using those toolkit tools and persist them with `meeting_import` (`mode: 'composio'`, `ended: true`), then summarize with `meeting_save_summary`.
