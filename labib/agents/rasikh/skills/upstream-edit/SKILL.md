---
name: upstream-edit
description: Change, add beside or delete a file AppuBot owns (anything outside labib/, apps/headless/ and docs/) so the edit budget stays clean and the next upstream merge meets no surprise.
---

# Editing a file AppuBot owns

Every change to AppuBot's files costs something on the next merge. Spend as little as possible, and record every change.

## Steps

1. **Look for a seam first.** Can this live in a Labib package behind an existing `CoreDeps` host, a `@labib/ui` component or a bridge registration? See `MAP.md` §2. If it can, use `skills/labib-feature` and stop here. **Done when** you can name the seam, or say why none fits.

2. **Make the smallest edit.** Prefer one line that calls into Labib code over logic written in AppuBot's file. Keep AppuBot's formatting so the diff stays narrow. **Done when** the AppuBot file carries no logic that could live in a Labib package.

3. **Mark it.** Put a `// LABIB: <why>` comment on or above each changed spot. For JSX use `{/* LABIB: … */}`, and in YAML or shell use `# LABIB:`. The reason says what Labib needs, for example `// LABIB: the Office manager (a built-in bot, made once) stands after the default bot, which it must not replace`. **Done when** each changed spot has a marker.

4. **Register it** in `docs/UPSTREAM.md`, in the register table, written in Arabic like the other rows:
   `| \`path\` | التعديل | السبب | المرحلة |`
   - The guard reads the path in backticks at the start of the row.
   - If the file already has a row, add to that row in parentheses, as earlier changes did (`(و…: …)`), instead of adding a second row.
   - A deleted file gets a row too, with `حُذف` as the change.
   - Test files added beside AppuBot's tests (for example `*.test.ts` under `apps/desktop/src/main/core/services/`) need rows as well.

   **Done when** `node labib/scripts/upstream-guard.mjs` prints `upstream-guard: ok` and reports no stale rows.

5. **Keep the brand.** If the edit touches text a person sees, run `node labib/scripts/rebrand.mjs --check`. **Done when** it passes.

6. **Commit.** Use the area prefix for the feature (`Desktop:`, `Phone:`, …). For a batch of register-only fixes, use `UPSTREAM: …`.

## When the guard fails

- **`not in docs/UPSTREAM.md`:** add the missing row. Weakening the guard or adding to `OWN_PREFIXES` is not the fix.
- **`registered but no longer differs`:** the file is back to AppuBot's version, so delete its row.
- **`git … failed`:** the local `upstream` branch is missing. Fetch it with `git fetch origin upstream:upstream`.
