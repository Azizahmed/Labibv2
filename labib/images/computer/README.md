# Labib's computer image

The machine Labib's agents work on in the cloud (docs/PLAN.md, phase 6): Debian 13, an Xfce desktop on TigerVNC,
Chromium, Arabic fonts and locale, voxl (screen streaming, MIT; it links GPL-2.0 libx264, so it lives only here, never
in the desktop app), Node 22 for the headless core, and two users: `labib`, owning `/workspace` and `/data/home`, runs the screen, voxl and every
program the core starts (agents, terminals, sign-ins, installs) with no capabilities; `labib-core` runs the core, whose data
(`/data/core`, 0700) the agents cannot open. The core gets six capabilities and no more (`labib-computer`, and
`apps/headless/src/agentUser.ts` for how its children are started; tested on real Docker by
`LABIB_HEADLESS_DOCKER=1 pnpm --filter @labib/headless test`).

| File | What |
|---|---|
| `setup.sh` | prepares a fresh Debian/Ubuntu machine (idempotent). Used by the Dockerfile and, on a CranL sandbox, by the backend's CranL provider on first start |
| `labib-computer` | `start` / `stop` / `status` without systemd: Xvnc :1 (localhost), Xfce, voxl on 127.0.0.1:7900, the headless core |
| `Dockerfile` | the same machine as a container, with the headless core packed in by a first stage (`apps/headless/scripts/pack.mjs`) at `/opt/labib/headless` |

Documents: the Dockerfile (not `setup.sh`, so a CranL sandbox prepared in place does not get them) adds `labib-doc`
(`labib/packages/doc-output`, at `/opt/labib/doc`), Weavon v0.3.1 (pinned by SHA-256, at `/opt/labib/weavon`) and Debian's
LibreOffice Writer without a GUI. `labib-doc report.md --to docx|pdf|pptx [--lang ar|en]` writes a Word file in Labib's
Arabic (right to left) or English style, a PDF of it, or a PowerPoint deck; it runs as `labib`, offline, with LibreOffice's
profile in a temporary folder. Weavon is used unmodified; labib-doc's add-on (`filters/labib-direction.lua` and
`src/ooxml.mjs`, at `/opt/labib/doc`) fixes its Arabic direction. Decks need no LibreOffice, so Impress is not installed.
`labib-doc report.md --to html` makes a one-file web page (`templates/labib.html`), and `labib-doc read <file>` turns a
Word, PowerPoint or Excel file the person sends into Markdown for the agent (`filters/labib-read.lua`). `read` refuses
PDFs, because Weavon gives their Arabic in reverse order; poppler-utils' `pdftotext` (GPL, in this image only) reads them
for an agent's reference files (`labib/packages/knowledge`), whose golden test checks the Arabic comes out in order.

Build from the repository root: `docker build -f labib/images/computer/Dockerfile -t labib-computer .`; add
`--build-arg WITH_VOXL=0` to skip voxl's Rust compile (many minutes on a small machine).

The one port the sandbox publishes is the headless core's (`LABIB_CLOUD_PORT`): the end-to-end channel (`/secure`), Telegram's
webhooks, `/api/health`, the backend's `/control/*` (token-checked) and the desktop's screen socket (`/websockify`, signed link).
The screen has no open door inside the machine either, because a company's people share it: the X display takes `labib` and
`labib-core` alone (a cookie file, then `xhost` by name), its VNC side is a socket file (`/run/labib/vnc.sock`, 0600), and
voxl asks for a key made at every start (`/run/labib/screen.key`) that the core adds. `labib-computer` gives the `LABIB_*` variables (the control and backend tokens) to the headless
core alone, which then removes the tokens from its own environment so the agents never inherit them.

Open questions for CranL (PLAN section 7): whether sandboxes run in riyadh-1, can run a desktop (Xvnc), can stay up
around the clock, and accept a custom image (else `setup.sh` runs on first start).
