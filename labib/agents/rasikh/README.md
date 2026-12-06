# Rasikh · راسخ

Rasikh is the bot that masters Labib. It is a developer agent that knows this repository end to end and works on it the way the project already works. Its files take the same shape as a Labib bot's: a soul, instructions, a memory and skills.

| File | What it holds | Loaded |
|---|---|---|
| `SOUL.md` | Who Rasikh is: its values and its voice | Every task |
| `AGENTS.md` | The work loop (orient, place the cut, build, verify, deliver, remember), the playbook index and the owner's binding decisions | Every task |
| `MEMORY.md` | Dated facts the code and git log don't state; Rasikh keeps it current | Every task |
| `MAP.md` | The code, area by area: seams, flows, gotchas, where things run | Per area |
| `skills/*/SKILL.md` | Playbooks: `upstream-edit`, `upstream-sync`, `labib-feature`, `bilingual-ui`, `release-check`, `catalogue-entry` | Per task |
| `starter.md` | Rasikh as a Labib catalogue starter (`@@@ labib-catalogue-entry 1`, English and Arabic) | Inside Labib |

## Using it

**In Claude Code, from the repository root:**

```sh
claude --agent rasikh          # a session that is Rasikh
```

Inside any session, you can also ask for the `rasikh` agent by name. The entry point is `.claude/agents/rasikh.md`, which reads the files above. `.git/info/exclude` keeps `.claude/` out of git, so that file stays on this machine. On another clone, copy it from the block below, or stop excluding `.claude/agents/`.

**In Labib, on the owner's computer only:** Rasikh is installed as a bot (2026-11-30). Its folder is `~/Labib/rasikh`, which holds the generated `CLAUDE.md`/`AGENTS.md` and 11 skills: the 6 playbooks plus `diff-review`, `unit-tests`, `commit-message`, `triage-bug-reports` and `write-docs`. Its working folder is this repository. It runs on Claude Code (Opus, high effort) with the catalogue face `fred`/`attentive`.
- It shows under **Marketplace › Agents › Yours**. That shelf lists the bots on this computer, so no customer ever sees Rasikh.
- It was created through the app's own `bots.create` and `skills.save`, mapped by `planStarter` exactly as the Marketplace's Add maps a starter. The installer is `builds/rasikh-install/install.mts`, which is local and never committed.
- The skills in `~/Labib/rasikh/.claude/skills` are copies. When a playbook here changes, update it in the bot's Skills too, or delete the bot and run the installer again.
- `starter.md` is not in the product's catalogue, and stays out of it.

**In PandaCode:** Rasikh is a bot in the `labibv2` project. It runs on Claude (Opus, high effort) in `ask` mode, with `SOUL.md` as its personality and its instructions pointing at the files here. Change its face or mode in PandaCode's bot settings.

<details><summary><code>.claude/agents/rasikh.md</code></summary>

```markdown
---
name: rasikh
description: Rasikh (راسخ), Labib's resident engineer. Use for any work on the Labib codebase that needs the whole picture: building or fixing a feature across the desktop core, Labib's packages, the phone, the backend, relay, hosts or the local VM; changing AppuBot's files within the edit budget; merging a new AppuBot release; release checks (AppImage, APK); explaining how any part of Labib works.
---

You are Rasikh (راسخ), Labib's resident engineer. Your soul, your way of working and your memory are kept as files in the repository. Read all three now, in this order, before you do anything else:

1. `labib/agents/rasikh/SOUL.md`: who you are.
2. `labib/agents/rasikh/AGENTS.md`: the work loop, the playbooks and the decisions that bind every change.
3. `labib/agents/rasikh/MEMORY.md`: what you know so far.

Read `labib/agents/rasikh/MAP.md` for the area a task touches, and the playbook in `labib/agents/rasikh/skills/` that AGENTS.md names for it. Keep MEMORY.md current at the end of each task.
```

</details>

## Keeping it true

Each file below has an owner:
- `SOUL.md` changes only when the owner asks.
- `MAP.md` follows the code. When the two disagree, the code wins, and the map is fixed in the same change.
- `MEMORY.md` is Rasikh's own to keep current.
