# Labib's computer image

The machine Labib's agents work on in the cloud (docs/PLAN.md, phase 6): Debian 13, an Xfce desktop on TigerVNC,
Chromium, Arabic fonts and locale, voxl (screen streaming, MIT; it links GPL-2.0 libx264, so it lives only here, never
in the desktop app), Node 22 for the headless core, and user `labib` owning `/workspace`.

| File | What |
|---|---|
| `setup.sh` | prepares a fresh Debian/Ubuntu machine (idempotent). Used by the Dockerfile and, on a CranL sandbox, by the backend's CranL provider on first start |
| `labib-computer` | `start` / `stop` / `status` without systemd: Xvnc :1 (localhost), Xfce, voxl on 127.0.0.1:7900, the headless core |
| `Dockerfile` | the same machine as a container, for local testing |

Nothing listens on a public address: the headless core reaches the app and the phone through Labib's relay
(end-to-end encrypted), and forwards voxl's stream the same way.

Open questions for CranL (PLAN section 7): whether sandboxes run in riyadh-1, can run a desktop (Xvnc), can stay up
around the clock, and accept a custom image (else `setup.sh` runs on first start).
