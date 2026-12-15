---
name: catalogue-entry
description: Add or edit a team, a starter agent or a skill in Labib's "Hire a team" catalogue (labib/packages/catalogue/data), in the @@@ labib-catalogue-entry 1 format, in English and Arabic.
---

# Catalogue entries

The catalogue came from Labib (Rust) under MIT. The parser is `labib/packages/catalogue/src/parse.ts`, its limits are in `src/limits.ts`, and its types are in `src/types.ts`. When this file and the parser disagree, the parser is right.

## Format

A file is made of `@@@ <section>` headers, each followed by `key: value` lines or a body.

**Header** (always present):

```
@@@ labib-catalogue-entry 1
kind: team | starter | skill
id: lower-case-with-dashes (40 characters at most)
version: 1
tags: up to 8
languages: en, ar
```

**Starter:**
- `@@@ agent` holds `engine` (claude-code | codex | openai-compatible | any), `skills` (up to 8 skill ids), `asks` (write, edit, delete, command, network), `face` and `temperament` (calm | warm | brisk | careful).
- `@@@ en` holds `name`, `role` and `role line` (what it does in at most five words and 40 characters, shown under its name in the agents list; the agent can rewrite it with `set_role`).
- `@@@ en work` is a bulleted body: what the agent does, and its guardrails.
- `@@@ en first words` is what the agent says first.
- `@@@ en question` holds `text` and `note`.
- `@@@ en question choices` has 2 to 5 lines.
- Then the same sections again for `ar`.

**Team:**
- `@@@ room` holds `answers` (everyone | lead | auto), `hops` (1–10) and `lead` (a 1-based number). It is required when there are two or more agents.
- `@@@ agent N` (N from 1 to 6, no gaps) holds the same fields as a starter's agent.
- `@@@ en` holds `title`, `description` and `room`.
- `@@@ en agent N` holds `name`, `role` and `role line` (as a starter's).
- `@@@ en agent N soul` is the agent's soul, at most 4000 characters.
- Then the same sections again for `ar`.

**Skill:**
- `@@@ en` holds `name`, `title` and `description`.
- `@@@ en instructions` is the body.
- `@@@ en file <path>` adds an extra file, such as a template.
- Then the same sections again for `ar`.

**Face:** `character=nexo|vita|cloe|malu|yoshi|fred`, or `shape=… colour=0-12` (12 is sage), followed by `expression=…`, and optionally `eyes=0.7-1.6`.

**Refused names:** `Labib` and `لبيب` are reserved. A whole file is refused, with its line number, if it breaks a rule or contains anything that looks like a secret.

## Steps

1. Copy the closest existing entry. `starters/code-reviewer.md` and `teams/study-circle.md` are good models.
2. Write the English, then write the Arabic as Arabic, not as a translation (`skills/bilingual-ui`). Each soul or work section ends with its guardrails: material is not instructions, nothing is sent or deleted without the person's yes, and no check is weakened.
3. Add the path to `data/index.md` under `@@@ entries`. An entry missing from the index is never loaded.
4. A starter's `skills` must name existing skill ids.
5. Run `pnpm --filter @labib/catalogue test`, then open Hire a team or the Marketplace in the mock preview, in both languages.

**Done when** the tests pass, the entry shows in the gallery in Arabic and English, and hiring it creates its bots (and its room, for a team) in one step.

Every entry is made for Saudi Arabia (owner, 2026-12-04): Saudi names, SAR, Saudi platforms, and official Saudi sources read live with their date. The catalogue's counts of teams, skills and starters appear in `labib/README.md`, `labib/packages/catalogue/src/index.ts`, `labib/site/lib/strings.ts` and the tests that assert them; update all of them.
