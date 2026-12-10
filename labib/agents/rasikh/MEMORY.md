# MEMORY

These are durable facts the code and the git log don't state. Each line is dated, and stale lines are replaced, not kept. Secrets, tokens and personal contact details never go here.

## State of the work

- 2026-12-06: `Azizahmed/Labibv2` and `main` are pushed at `40082b8` (the Weavon add-on for `labib-doc`). CranL deploys `labib-api` from `main`.
- 2026-12-06: `labib-computer:latest` on `labib-host1` is `234c22dc3384`, built from `40082b8` (3.48 GB, with `voxl`, Weavon, LibreOffice Writer and `labib-doc`). The owner's computer `lc-c072576a34e6` runs it under gVisor `runsc-net` with the network hold and Level 2. Rollback tags `labib-computer:pre-weavonaddon-20261206` and `pre-docoutput-20261206`; hostd is `3610fa4` and was not redeployed. Report: `builds/2026-12-06-host1-40082b8/REPORT.md`.
- 2026-12-06: The last AppImage check is `builds/2026-12-06-43463b4/` (`2026.1206.4`). Later changes are cloud-computer only.
- 2026-12-06: Agents on the cloud computer make Word files, PDFs and decks with `labib-doc` (`labib/packages/doc-output`). Weavon stays unmodified and pinned; Labib's fixes are a Lua direction filter and an OOXML post-processor. To update Weavon, change the version and hashes in `labib/images/computer/Dockerfile` and run the package's golden test. Weavon's own PDF engine and `weavon extract` on PDFs get Arabic wrong, so they are not used.
- 2026-11-28: Upstream AppuBot was last merged at `19ea88b` (v2026.1128.4).
- 2026-11-28: Phase B.4 is done and verified on host1. The core runs as `labib-core` and the agents run as `labib`. Claude Code and OpenCode install on the first try.

- 2026-12-08: Wave 3 change 3, an agent's reference files (`labib/packages/knowledge`, branch `feat/w3-knowledge`): the agent searches inside the files the person added for it (and the ones sent in its chats) with `file_search`, `file_outline` and `file_read_section`, with no embeddings or outside API. On three measured tasks it read 3,091 tokens instead of 63,087 (20.4×, `bench/measure.ts`). The cloud image gains poppler-utils for PDFs.

## Decisions (the owner's)

- 2026-11-25: Arabic and English only. Full RTL for AppuBot's own screens is postponed until after launch.
- 2026-11-27: The domain is `labib.bot`. The backend and relay stay on CranL. Cloud computers run on Hostinger `host1` during the trial. The computer image is local for now and moves to GHCR when hosting moves.
- 2026-11-27: gVisor before the first outside tester, not before.
- 2026-11-27: Namecheap's API stays off, because its key controls DNS for all of the owner's domains. Certificates are HTTP-01, one per computer.
- 2026-11-28: The phone isn't in the app stores, so the store badges are hidden (`PHONE_IN_STORES` is false).
- 2026-12-08: Reference files: no vector database, embeddings or outside API; Arabic matched by light stemming; PDFs searchable only where a golden test passes (cloud `pdftotext`, not the desktop); `pdftotext` never in the AppImage; no OCR (a scanned PDF is «صور فقط»); the list given to an agent has names, kinds, dates and counts, never text from inside a file.
- 2026-12-10: Voice hours included a month: Starter 2, Pro 5, Max 10, Ultra 20; Team 5, Business 10, Scale 20 (by price). A team's cloud computer spends its team's plan hours, then the team owner's free minutes and bought hours; nobody else's.
- 2026-12-10: Labib's spoken voice speaks natural Saudi white Arabic («اللهجة السعودية البيضاء») when in Arabic, at a brisker, warmer pace with a light sense of humor, like a sharp personal assistant aware of what has been done and what is next; default Gemini voice changes from Kore (Firm) to Sulafat (Warm).
- 2026-11-30: Every bot gets instructions and skills, written or uploaded, through the create-bot wizard. A bot can also have its own working folder.

## Where Rasikh runs

- 2026-11-30: Rasikh is installed in the owner's Labib (bot `Rasikh`, folder `~/Labib/rasikh`, working folder this repository) and shows only for the owner, under Marketplace › Agents › Yours. The owner chose this over adding `starter.md` to the shipped catalogue.
- 2026-11-30: Rasikh is also a PandaCode bot in the `labibv2` project (Claude, Opus, `ask`).
- 2026-11-30: Backups taken before both installs are in `builds/rasikh-install/`.

## Where things are tracked

- Trial notes: the Jadawel table "ملاحظات تجربة لبيب", number 1170. Problems found in testing: table 1171. Commits cite those problems as `#N`, for example `#20`.
- Release checks: `builds/<date>-<sha>/REPORT.md`, which stays local and is never committed.

## Open items

- 2026-12-10 (owner): the free trial is Starter's alone (`TRIAL_PLANS` in `labib/server/src/plans.ts`, sent to the app as the catalog's `trialPlans`); every other plan's button says Subscribe / «اشترك» and pays at once. A trial already running on a bigger plan runs to its end; moving up during a trial to a plan without one charges that plan's price now.
- 2026-12-10 (owner): Starter's pre-launch offer is SAR 44 a month (50% off 89) for a joiner's first 3 billing months, then 89; monthly only, yearly stays 890. Settings (server env, off by default): `STARTER_OFFER`, `STARTER_OFFER_HALALAS`, `STARTER_OFFER_MONTHS`, `STARTER_OFFER_UNTIL`. The promise is kept per subscription in the side table `subscription_offers` (`services/offer.ts`), so it survives switching the offer off; leaving Starter monthly ends it. The site reads the offer in the browser from the server's public catalog (CORS `*` on that one route, no cookies). Never run against EdfaPay or Postgres.
- 2026-12-10: Gotcha: the plan cards share seven subgrid rows (`.pw-cell` in chat-core's `paywall.ts`); an eighth child in one card pushes its list over the others, so extra lines go inside an existing row (the offer sits inside `.pw-sub`).
- 2026-12-10: `feat/plans`, `feat/team-panel`, `feat/biz-panel`, `feat/sources-cards` and `feat/voice` are merged into `Azizahmed/Labibv2` locally, not pushed or deployed; their branches and worktrees (`.worktrees/`) are kept. Check: `builds/2026-12-10-merge/`. Never run live: Gemini Live, `Repo.voiceCharge` on Postgres, the operator panel on CranL, the page tools under gVisor.
- 2026-12-10: Voice call speed (`fix/voice-speed`, not merged, not deployed): measured in a real call on this machine (dev app under Xvfb, fake mic, real Nano, OpenCode's free model, fake cloud): after the pause (now 500 ms, was 900) nearly all the wait is the agent's own first sentence (1.6 to 2 s here); hearing is ready before the pause ends. The streamed reading and the ready-ahead Gemini session were never run against Google: the server's log line per reading (`voice: gemini read …`) and the call's `speech …` line give the real numbers once deployed. The server must be deployed for streaming; until then the app falls back to whole readings by itself. Gotcha: `xvfb-run` inherits `WAYLAND_DISPLAY`, so an Electron started under it opens on the owner's real screen unless it is unset and `--ozone-platform=x11` is passed. Check: `builds/2026-12-10-voice-speed/`.
- 2026-12-10 (owner, item 83, Option A): calls are native Gemini 4 Live speech to speech through Labib's server (`/v1/voice/live`, `feat/voice-live-s2s`, not merged, not deployed); the agent's real work is the voice's `ask_agent` tool, run as a chat turn and answered when the voice is idle. Cohere Transcribe 2 Nano is for dictation only, an optional download, and the core no longer fetches it in the background. Only the voice's audio is metered, on the server. The phone's call and `/voice/speak*` are unchanged. Never run against Google (no key here): the adapter is tested on a fake socket only.
- 2026-12-10: Gotcha: the window must read a computer's answer through the protocol's schema before looping over it (`heldNow` for `outward.list`); a packaged core never validates what it answers, and a throw inside `.then(onAnswer, onRefusal)` is an unhandled rejection that ends the whole vitest run with exit 1.
- 2026-12-09 (item 75): how agents get web facts and when they answer with cards is told once in `bots.ts` (`FACTS_AND_CARDS_PARAGRAPH`), never per agent; changing that text restarts every agent's session at its next turn. An agent starts a routine now with `run_routine` (`agent.routines.run`: not from the routine's own run, once a minute). The cloud computer's page tools (`@labib/webmcp/cdp`) use the image's own `/usr/bin/chromium` (setup.sh installs it; the Dockerfile checks it). Proven 2026-12-09 in a container from a local scratch build under runc with hostd's capabilities and limits: without namespaces Chromium has no sandbox and needs hostd's `CHROMIUM_NO_SANDBOX=1` (`/run/labib/chromium-no-sandbox`), with namespaces its own sandbox works. Not proven under gVisor itself, nor on host1. Gotcha: the headless pack's esbuild `keepNames` wraps functions in `__name(…)`, so any function text sent into a page (`pageToolsCode`) must bring its own `__name` (apps/headless/test/bundle.test.ts). This machine's default Docker is a snap (no `no-new-privileges`, no mounts from /tmp: use `docker cp`), and builds need `--context default buildx build --builder default`. What's new has no note for item 75: 2026.1209.1 already holds its five.

- 2026-12-10 (cards in real answers): on Claude Code the bridge's tools sit behind its tool search unless marked `anthropic/alwaysLoad`; the card tools were not (the page tools were), so agents read the pages and answered in paragraphs. A tool an agent must reach for unprompted needs the mark. OpenCode's free model showed the cards before and after (real turns through `apps/headless`, harness and results in `builds/2026-12-10-cards-fix/`). Not run on Claude Code itself (no run without the owner's sign-in), nor on host1. Sites measured the same day with the page tools, desktop and cloud: kooora.com, spl.com.sa, alhilal.com, arriyadiyah.com and okaz.com.sa open and read; alyaum.com answers 403 to every automated client (Cloudflare) and is reported to the person as not readable, never worked around. Names in the chat's language and old news apart are rules in `FACTS_AND_CARDS_PARAGRAPH` and in `show_component`'s description; the chips are the agent's own `<followups>` lines, ruled in `FOLLOW_UPS_PARAGRAPH` (no filter in code: «الـPDF» is ordinary Arabic).

- 2026-12-01: Open decisions from round 1130 (`builds/features/REVIEW-NOTES.md`): whether Personal's name/mark should stay editable (#6); whether to scope `own`-login profiles per member on team computers (#19); cloud computers (`apps/headless`) still lack an Office manager / per-member manager (#12); an earlier 2A run may have left test sessions in `~/.local/share/opencode/opencode.db` (#11).
- 2026-12-01: Gotcha: any workspace package in `apps/desktop/package.json` `dependencies` that is imported from Electron's main process (like `@labib/ui/accountsStrings` via `@labib/accounts`) must be in `externalizeDepsPlugin.exclude` in `apps/desktop/electron.vite.config.ts`, or packaged builds crash on launch with `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`.
- 2026-11-30: Agents run with worktree isolation start from `main` (`fda5aaa`), not from `Azizahmed/Labibv2`. Their first step must be `git reset --hard Azizahmed/Labibv2`.
- `.claude/` is excluded locally through `.git/info/exclude`, so `.claude/agents/rasikh.md` exists only on the owner's machine.
- The VM is not wired into the desktop app: `createLabibVm` is never called from `index.ts`.
- There is no real OTP sender (SMS or email), and no EdfaPay or CranL keys yet.
- `safety_rule_*` and hidden work during calls (PLAN 4.4) are not built.
- Antigravity won't run on a cloud computer, because of its home folder's mode 0700.
- `scripts/stamp-version.mjs`, `scripts/version-policy.mjs` and `version-policy.json` still point at AppuBot's release repo.
- As of 2026-11-25 (PLAN §10, check it again before relying on it): GitHub Actions was not yet enabled for this private repo, though `labib-ci.yml` is ready.
- As of 2026-11-25 (PLAN §7 and §10): the logo still needed a dark-lettered version for light backgrounds and an icon at 1024 px or larger.
