# Design skills for building Labib's screens

Claude Code skills for working on this repository (issue #6, item 6). They are for development only. Labib's agents get their own design skills from `labib/packages/doc-output/skills`.

| Skill | Source, pinned | License |
|---|---|---|
| `frontend-design` | [anthropics/skills](https://github.com/anthropics/skills/tree/c82f95bc9d46711013adb11f692bcd915f559ce0/skills/frontend-design) at `c82f95bc` | Apache-2.0 (`frontend-design/LICENSE.txt`) |
| `impeccable` | [pbakaus/impeccable](https://github.com/pbakaus/impeccable/tree/cd6468b3fa292d0c1625ebf275e0221d14858b77/.claude/skills/impeccable) at `cd6468b3`, the `.claude/skills/impeccable` folder only | Apache-2.0 (`impeccable/LICENSE`) |

Both are copied unchanged. To update one, copy the folder again from a newer commit you have read, and change the pin here.

## What was left out

- **Impeccable's hooks.** `npx impeccable install` would add hooks that run on every edit and turn end. They aren't installed. Read `impeccable/reference/hooks.md` before adding them.
- **Impeccable's engine.** `impeccable/scripts/impeccable` (and `impeccable.cmd` on Windows) downloads the engine for this machine from impeccable's GitHub releases the first time a command needs it, and checks it against `scripts/engine-checksums.txt`. Nothing is downloaded until then.

## Using them on Labib

- Pair them with Rasikh's `bilingual-ui` rules (`labib/agents/rasikh/skills/bilingual-ui/SKILL.md`). Their type and layout advice assumes English: every screen still needs logical CSS, `<bdi>` for Latin text inside Arabic, Latin digits, and a look in Arabic and in English.
- Start with Labib's own screens in `labib/packages/ui` and the `features/` folders that already carry `LABIB:` changes. Restyling AppuBot's original screens makes merges from it harder.
- Check the open items in `docs/FEEDBACK.md` with impeccable's `audit` and `critique`, and finish with `polish`.
