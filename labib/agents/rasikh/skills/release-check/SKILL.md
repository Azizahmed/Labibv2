---
name: release-check
description: Build the Linux AppImage and the Android APK from a commit, check them working, and write the report in builds/<date>-<sha>/ the way earlier rounds did.
---

# Release check

The model is `builds/2026-11-30-b52731b/REPORT.md`. `builds/` is excluded through `.git/info/exclude`, so it is never committed.

## Steps

1. **Pin the commit.** First run `node scripts/free-models.mjs`: it writes the owner's current choice of free model (the admin panel) into the app's built-in list. If the file changed, commit it; if it couldn't read the choice, go on. The tree must be clean. Record `git rev-parse --short HEAD`, the branch, and what was merged since the last check. Pick the version `YYYY.MMDD.n`, with `n` above the last round of the same day. **Done when** the folder `builds/<YYYY-MM-DD>-<sha>/` exists and its version is newer than every installed one.

2. **Tests.** Run the gate from AGENTS.md step 4 and record the pass count for each suite. Re-run a flaky test alone, and record both runs. **Done when** every suite has a number.

3. **Native parts.**
   - If `labib/vmd/dist/lib/labib` is missing or stale, run `labib/vmd/fetch-vm-tools.sh` and `labib/vmd/build.sh`. The AppImage carries `CLOUDHV.fd`, `cloud-hypervisor`, `labib-sleeper`, `labib-vm-guest`, `labib-vmd` and the licences.
   - `build-appimage.sh` finds `cargo` in `~/.cargo/bin`.

   **Done when** the staged list matches the last round, or the differences are noted.

4. **AppImage.** Run `labib/scripts/build-appimage.sh --local <version>`. The output lands in `apps/desktop/release/`; copy it into the builds folder. **Done when** the file exists and its size is recorded.

5. **APK.** In `labib/mobile`, run `npx expo prebuild`, then in `android/` run `./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a`. The APK contains only `lib/arm64-v8a` and no voice models, and it is signed with the debug key. **Done when** the APK is copied in and its size is recorded.

6. **Check the built AppImage, not the dev app.**
   - Run it under a temporary `HOME` on Xvfb. Unset `WAYLAND_DISPLAY` first, or its window opens on the owner's real screen.
   - Drive it through its own gateway (`APPUBOT_DEV_INFO` with `scripts/rpc.mjs`, or `scripts/e2e-smoke.mjs`).
   - Confirm the version it reports, then exercise what this round changed.
   - Screenshot it with `APPUBOT_DEV_CAPTURE` (send `kill -USR2`), saving into `screenshots/`.

   **Done when** each changed feature has an observation or a screenshot.

7. **Checksums.** Run `sha256sum *.AppImage *.apk > SHA256SUMS`.

8. **REPORT.md.** Use the same sections as the model, in plain words:
   - the merge (commit, what came in, conflicts);
   - tests, with numbers;
   - builds: a table of file, size in bytes and sha256, plus how each was built;
   - what was checked in the built app, with timings where they matter;
   - **Not done:** what you could not check, such as phones, macOS or Windows.

   **Done when** the report states what was not checked, and nothing has been pushed.

## A version for some people first

For a risky change, after the owner's yes to publish: `node apps/desktop/scripts/rollout.mjs 10 latest.yml latest-mac.yml latest-linux.yml` on the release's update files, before they are uploaded. Raise it (30, then 100) once a day has passed with no new reports in the panel; each raise is a publish too. `0` stops it for everybody who hasn't updated: whoever has the bad version needs a newer one. The phone apps and the website's download buttons don't follow it.

## A new default model

`pnpm -C apps/desktop model-check <model>` says how many paid requests it would make; run it with `--yes` only once the owner has agreed to the cost. Keep the result with `--save` in the builds folder and compare the next one with `--before`.

Pushing, tagging, uploading the APK or publishing a release waits for the owner's yes.
