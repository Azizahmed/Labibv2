---
name: upstream-sync
description: Merge a newer AppuBot release into Labib (PLAN §8.6): update the upstream branch, merge on a sync branch, re-apply the rebrand, fit Labib's seams back in, and record the merge.
---

# Merging a new AppuBot version

Needs the owner's go-ahead, because it touches hundreds of files. The source is `https://github.com/sarthakguptadev/AppuBot` `main`. There is no remote for it, so fetch it by URL.

## Steps

1. **Refresh the pristine branch.** Run `git fetch https://github.com/sarthakguptadev/AppuBot main`, then move `upstream` to `FETCH_HEAD` (`git branch -f upstream FETCH_HEAD`, run while you are not on `upstream`). Nothing is ever committed to `upstream`. **Done when** `git log -1 upstream` shows the release you are bringing in, and you have noted its version (`What's new for <version>`).

2. **Read what's coming.** Run `git log --oneline <last merged>..upstream` (the last merged commit is in `docs/UPSTREAM.md`, "آخر نسخة دُمجت"). For each file in the register (`docs/UPSTREAM.md`), check whether upstream changed it: `git diff <last>..upstream -- <path>`. **Done when** you have a list of the register files upstream touched. Those are where conflicts will be.

3. **Merge on a sync branch.** Run `git switch -c sync/YYYY-MM-DD Azizahmed/Labibv2`, then `git merge upstream`. Resolve each conflict like this:
   - **`pnpm-lock.yaml`:** take AppuBot's version, then run `pnpm install`.
   - **Files with `// LABIB:` markers:** keep AppuBot's new code and put each Labib seam back in. If AppuBot removed what a seam hooked onto, adapt the Labib side (for example, `FaceRing` replaced AppuBot's removed `OutlineRing`).
   - **A test that checks AppuBot's brand** (the robot, store badges, the chief's crown): make it follow Labib's behaviour, or delete it and register the deletion.

   **Done when** `git status` shows no conflicts.

4. **Rebrand and guard.** Run `node labib/scripts/rebrand.mjs`, then `--check`, then `node labib/scripts/upstream-guard.mjs`. Add register rows for new seams and delete rows the guard reports as stale. Update the "آخر نسخة دُمجت" table: commit, version and date. **Done when** both scripts pass.

5. **Verify fully.** Run the gate from AGENTS.md step 4. Add `pnpm -C apps/desktop build`, a launch smoke (`xvfb-run node scripts/launch-smoke.mjs`), and the headless bundle booting to a healthy `/api/health`. Look at the screens upstream changed, in both languages. **Done when** every suite's count is recorded and each failure is either fixed or traced to `docs/BASELINE.md`.

6. **Commit the merge** as `UPSTREAM: merge AppuBot <version> (<n> commits from <old sha>), <what stays Labib's>`. The body has four paragraphs: what it brings, what stays Labib's, the fitting-in list, and what was checked. Commit `c93933f` is the model. Fast-forward `Azizahmed/Labibv2` only with the owner's yes.

## Gotchas

- New upstream features that need AppuBot's cloud (for example per-bot cloud screens, or `BotScreenHost`) may stay off on Labib's computer. Say so in the merge body.
- A new upstream protocol method needs a mock handler (`dev/mockHandlers.ts`). Typecheck will flag a missing one.
- Re-run `rebrand.mjs` on anything you change after it, because the guard accepts only exact rebrand output.
