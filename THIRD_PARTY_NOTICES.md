# Third-party notices

AppuBot contains code adapted from the projects below. Each ported file names its source in a comment at the top. The full list, with what each one was used for, is `packages/chat-core/src/credits.json` (shown on the website's Licences page). The licences of npm packages, fonts, icons and speech models are in the built app's THIRD_PARTY_NOTICES.txt (`apps/desktop/scripts/notices.mjs`).

## Synara

https://github.com/emanuele-web04/synara

Used for: The chat transcript (turn layout, tool rows, streaming text, durations, table repair), sign-in checks, the Claude model catalog, settings layout and styles, the empty chat's animated ASCII background.

```text
MIT License

Copyright (c) 2026 T3 Tools Inc.
Copyright (c) 2026 Emanuele Di Pietro

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## T3 Code

https://github.com/pingdotgg/t3code

Used for: Through Synara and Akeru Bot, both built on it; directly: how the Usage page reads Claude Code, Codex, Grok, OpenCode and Pi history and prices it, and how the ⌘K palette matches and ranks what you type.

```text
MIT License

Copyright (c) 2026 T3 Tools Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Akeru Bot

https://github.com/opencoredev/akeru-bot

Used for: Conversation history and priming, the bot roster, question cards.

```text
MIT License

Copyright (c) 2026 T3 Tools Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## MonoCode

https://github.com/hardbeat920/monocode

Used for: The work view (how a bot's steps are grouped, summed up in a line and folded away in the chat), and how plan limits read their windows and reset times.

```text
MIT License

Copyright (c) 2026 Nick

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## shadcn/ui

https://github.com/shadcn-ui/ui

Used for: The text shimmer.

```text
MIT License

Copyright (c) 2023 shadcn

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Silero VAD

https://github.com/snakers4/silero-vad

Used for: The voice activity model voice mode ships (silero_vad_v5.onnx).

```text
MIT License

Copyright (c) 2020-present Silero Team

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Rare UI

https://rareui.com

Used for: Animated components by Swami Malode (https://github.com/swamimalode07/rare-ui), ported into src/renderer/src/components/rare: voice mode's orb (FluidOrb), voice notes (VoiceNote), pictures and files appearing (GridReveal), the time and date wheels (DurationPicker), secret fields on Vault cards (PasswordInput), one-time codes (OTPInput), notices (Toast), reactions (EmojiReaction), the Usage page's activity grid (GitHubActivity) and rolling numbers (AnimatedCounter), code blocks (CodeBlock), the chat's working line (AiStatus), ticks and checkboxes (the task list's check) and the delete button that asks in place (DeleteButton). The app's own controls, cards and motion follow Rare UI's design language since the 2026-11-14 overhaul.

```text
MIT + Commons Clause License Condition v1.0 + Attribution

Copyright (c) 2026 Swami Malode

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, and distribute the Software as part of an
application, website, or product, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

Attribution Requirement

Any project that ships any part of the Software must credit Rare UI with a
visible link to https://rareui.com, placed where a visitor or user can find it,
such as a site footer, an about page, a credits screen or a README. The credit
and the copyright notice above must not be removed from the source you copied.

Commons Clause Restriction

You may use this Software, including for any commercial purpose, so long as you
do not sell, sublicense, or redistribute the components themselves, whether
alone, in a bundle, or as a ported version.

No Warranty

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## The store badges

`apps/desktop/src/renderer/src/assets/store-badges`, shown in the app's Get AppuBot for mobile window, each linking to AppuBot's page in its store, unaltered.

- `app-store.svg`: Apple's "Download on the App Store" badge (black, US-UK), from https://developer.apple.com/app-store/marketing/guidelines/. App Store and the Apple logo are trademarks of Apple Inc., registered in the U.S. and other countries.
- `google-play.png`: Google's "Get it on Google Play" badge, from https://play.google.com/intl/en_us/badges/. Google Play and the Google Play logo are trademarks of Google LLC.

## The README's logos

`assets/readme/logos`, used in the README only (the download buttons and the Telegram section); nothing in the app uses them.

- `tux.svg`: Tux by Larry Ewing (lewing@isc.tamu.edu), made with The GIMP. Free to use and change if you credit Larry Ewing and The GIMP. Source: https://commons.wikimedia.org/wiki/File:Tux.svg
- `apple.svg`, `app-store.svg`, `windows.svg`, `google-play.svg`: the Apple, App Store, Windows and Google Play logos, trademarks of Apple Inc., Microsoft Corporation and Google LLC, used only to say where AppuBot can be downloaded. Sources: https://commons.wikimedia.org/wiki/File:Apple_logo_black.svg, https://commons.wikimedia.org/wiki/File:App_Store_(iOS).svg, https://commons.wikimedia.org/wiki/File:Windows_logo_-_2021.svg, https://commons.wikimedia.org/wiki/File:Google_Play_2022_icon.svg
- `telegram.svg`: the Telegram logo, unchanged, from Telegram's own logo pack (https://telegram.org/tour/screenshots), shown beside the README's Telegram section only. It belongs to Telegram, and AppuBot doesn't represent Telegram.

<!-- LABIB: what Labib adds or ships beside AppuBot's code (Jadawel 1171 #36): each part, where it goes and its licence -->
## Labib's parts

Labib is built on AppuBot (see `NOTICE`). These are the parts Labib adds, where each one ships, and its licence. Long licence texts are kept in full beside the part, at the path given.

### Cloud Hypervisor

https://github.com/cloud-hypervisor/cloud-hypervisor (v54.1, static x86_64 binary, pinned by sha256 in `labib/vmd/fetch-vm-tools.sh`)

Ships in: the Linux desktop app, as `lib/labib/cloud-hypervisor`, the local computer's hypervisor (`labib/vmd`).

Licence: Apache-2.0 OR BSD-3-Clause. Full texts: `labib/vmd/licenses/cloud-hypervisor-LICENSE-APACHE` and `cloud-hypervisor-LICENSE-BSD-3-Clause`, shipped beside the binary in `lib/labib/licenses/`.

### EDK II firmware (CLOUDHV.fd)

https://github.com/cloud-hypervisor/edk2 (release `ch-97eeb7b09`, pinned by sha256)

Ships in: the Linux desktop app, as `lib/labib/CLOUDHV.fd`, the local computer's firmware.

Licence: BSD-2-Clause-Patent, Copyright (c) 2019, TianoCore and contributors. Full text: `labib/vmd/licenses/edk2-License.txt`, shipped in `lib/labib/licenses/`.

### musl libc

https://musl.libc.org

Ships in: `labib-vm-guest` and `labib-sleeper`, statically linked (the Linux desktop app's `lib/labib/`).

Licence: MIT. Full text: `labib/vmd/licenses/musl-COPYRIGHT`, shipped in `lib/labib/licenses/`.

### voxl and libx264 (cloud computer image only)

https://crates.io/crates/voxl-server (voxl-server 0.4.1) and https://code.videolan.org/videolan/x264

Ships in: the cloud computer's image only (`labib/images/computer/setup.sh`), to stream its screen. voxl is built there from source and links Debian's `libx264`. Neither is in the desktop app or the phone app.

Licence: voxl is MIT. libx264 is GPL-2.0-or-later; its source is Debian's `x264` source package, from the same Debian release the image is built on (https://sources.debian.org/src/x264/).

### Weavon (cloud computer image only)

https://github.com/weavon/weavon (v0.3.1, the release's Linux x86_64 and arm64 binaries, pinned by SHA-256 in `labib/images/computer/Dockerfile`)

Ships in: the cloud computer's image only, as `/opt/labib/weavon/weavon`, which `labib-doc` (`labib/packages/doc-output`) runs, unmodified, to turn Markdown into Word files and PowerPoint decks. It is not in the desktop app or the phone app.

Licence: MIT OR Apache-2.0; Labib uses it under MIT. Copyright (c) 2026 The Weavon contributors. Full text: `LICENSE-MIT`, with Weavon's own `THIRD_PARTY_NOTICES.md` for what its binary contains, shipped beside it in `/opt/labib/weavon/`.

### LibreOffice Writer (cloud computer image only)

https://www.libreoffice.org (Debian's `libreoffice-writer-nogui` package and what it depends on, from the Debian release the image is built on)

Ships in: the cloud computer's image only, installed from Debian, unmodified. `labib-doc` runs it headless to print Word files to PDF.

Licence: MPL-2.0, with parts under other licences listed in the packages' `/usr/share/doc/libreoffice-*/copyright`. Its source is Debian's `libreoffice` source package (https://sources.debian.org/src/libreoffice/).

### poppler-utils (cloud computer image only)

https://poppler.freedesktop.org (Debian's `poppler-utils` package, from the Debian release the image is built on)

Ships in: the cloud computer's image only, installed from Debian, unmodified. Labib runs its `pdftotext` as a separate program, as the agents' user, to read the text of PDFs an agent keeps as reference files (`labib/packages/knowledge`). It is not in the desktop app or the phone app: there Labib reads Word, PowerPoint, Excel, OpenDocument, HTML and RTF files with its own code, and lists PDFs without searching them.

Licence: GPL-2.0-or-later (poppler) and GPL-2.0 parts from xpdf. Its source is Debian's `poppler` source package (https://sources.debian.org/src/poppler/); the copyright file is `/usr/share/doc/poppler-utils/copyright` in the image.

### Chromium (cloud computer image only)

https://www.chromium.org (Debian's `chromium` package and what it depends on, from the Debian release the image is built on)

Ships in: the cloud computer's image only, installed from Debian, unmodified (`labib/images/computer/setup.sh`). It is the desktop's browser there, and Labib starts the same program without a window, as the agents' user, for the agents' page tools (`labib/packages/webmcp/src/cdp.ts`). It is not in the desktop app or the phone app, which use the browser engine Electron and the phone already have.

Licence: BSD-3-Clause (The Chromium Authors), with parts under other licences (MIT, Apache-2.0, LGPL-2.1-or-later for FFmpeg, and others) listed in `/usr/share/doc/chromium/copyright` in the image. Its source is Debian's `chromium` source package (https://sources.debian.org/src/chromium/).

### Noto fonts (cloud computer image only)

https://notofonts.github.io (Debian's `fonts-noto-core`: Noto Naskh Arabic, Noto Sans Arabic, Noto Sans, Noto Serif and Noto Sans Mono among others)

Ships in: the cloud computer's image only, installed from Debian. Labib's reference documents for Word files (`labib/packages/doc-output/reference/`) name these fonts but do not contain them.

Licence: SIL Open Font License 1.1. Copyright 2012 Google Inc. and the Noto project authors. Full text: `/usr/share/doc/fonts-noto-core/copyright` in the image, and https://openfontlicense.org.

### Noto Naskh Arabic

https://github.com/notofonts/arabic

Ships in: the desktop app (`labib/packages/brand/assets/fonts/NotoNaskhArabic-Variable.ttf`, the variable font, weights 400 to 700) and the phone app (`labib/mobile/assets/fonts`, Regular, Medium, SemiBold and Bold), unmodified. Labib's typeface for all Arabic text.

Licence: SIL Open Font License 1.1. Copyright 2022 The Noto Project Authors. Full text: `labib/packages/brand/assets/fonts/NotoNaskhArabic-OFL.txt`.

### IBM Plex Sans Arabic

https://github.com/IBM/plex

Ships in: the desktop app (`labib/packages/brand/assets/fonts`), the phone app, the website and the web version: the Labib theme's Latin text, and every word of the website, the server's pages and the web version (as woff2, otherwise unmodified).

Licence: SIL Open Font License 1.1. Copyright © 2017 IBM Corp. with Reserved Font Name "Plex". Full text: `labib/packages/brand/assets/fonts/IBMPlexSansArabic-OFL.txt`.

### Barlow Condensed

https://github.com/jpt/barlow

Ships in: the Chrome extension (`labib/packages/brand/assets/fonts`, SemiBold), its headings, and the LABIB wordmark (Bold, drawn as outlines in `labib/packages/brand/assets/logo`).

Licence: SIL Open Font License 1.1. Copyright 2017 The Barlow Project Authors. Full text: `labib/packages/brand/assets/fonts/BarlowCondensed-OFL.txt`.

### Caveat

https://github.com/googlefonts/caveat

Ships in: the desktop app and the web version (`apps/desktop/src/renderer/src/assets/fonts/caveat-latin-wght-normal.woff2`, the Latin letters), the handwriting on the empty planning board.

Licence: SIL Open Font License 1.1. Copyright 2014 The Caveat Project Authors. Full text: https://github.com/googlefonts/caveat/blob/main/OFL.txt.

### Thmanyah

https://thmanyah.com

Ships in: the desktop app (`labib/packages/brand/assets/fonts`, Sans, Serif Text and Serif Display), the website, the server's pages and the titles of the web version, unmodified.

Licence: Thmanyah's own font licence, Copyright 2026 Thmanyah Publishing and Distribution, with the Reserved Font Name "thmanyah": `labib/packages/brand/assets/fonts/Thmanyah-LICENSE.pdf`. The font files may not be passed on by themselves.

### Geist

https://github.com/vercel/geist-font (`@fontsource-variable/geist` 5.3.0)

Ships in: the desktop app (`apps/desktop/src/renderer/src/assets/fonts/geist-latin-wght-normal.woff2`), the window's Latin typeface and the plan cards'.

Licence: SIL Open Font License 1.1. Copyright 2024 The Geist Project Authors. Full text: https://github.com/vercel/geist-font/blob/main/OFL.txt, and in the built app's THIRD_PARTY_NOTICES.txt.

### Fluffy Avatars

The Fluffy Avatars kit from AgenticOS, ported to Rust (labib-avatar) and from there to TypeScript (`labib/packages/avatar`).

Ships in: the desktop app and the phone app (the bots' faces, the agent cursor, Telegram profile pictures).

Licence: Apache-2.0. Full notice: `labib/packages/avatar/NOTICE`.

```text
labib-avatar is a Rust port of the Fluffy Avatars kit from AgenticOS
(source/frontend/catalog.ts, derive.ts, render.ts and fluffy.css).

Copyright Aziz Ahmed (AgenticOS, Alfareeq)

Licensed under the Apache License, Version 2.0 (the "License");
you may not use these files except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
```

### Labib's catalogue

The teams, skills and starters in `labib/packages/catalogue/data`, copied from Labib (Rust).

Ships in: the desktop app (Hire a team, the Marketplace, and `resources/catalogue` for the Office manager) and the phone app's Marketplace.

Licence: MIT. Full notice: `labib/packages/catalogue/data/NOTICE`.

```text
MIT License

Copyright (c) 2026 Aziz Ahmed

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

### sherpa-onnx and ONNX Runtime

https://github.com/k2-fsa/sherpa-onnx and https://github.com/microsoft/onnxruntime

Ships in: the desktop app (the `sherpa-onnx-*` npm packages, whose licences are also in the built app's THIRD_PARTY_NOTICES.txt) and the phone app (`labib/mobile/modules/labib-voice`: sherpa-onnx 2.0.0's Android library, with ONNX Runtime inside it), for hearing on the device.

Licence: sherpa-onnx is Apache-2.0 (Copyright Xiaomi Corporation and the k2-fsa authors; full text https://github.com/k2-fsa/sherpa-onnx/blob/master/LICENSE). ONNX Runtime is MIT (Copyright (c) Microsoft Corporation; full text https://github.com/microsoft/onnxruntime/blob/main/LICENSE).

### Lucide icons

https://github.com/lucide-icons/lucide

Ships in: the desktop app (`labib/packages/ui/src/notes/editor/icons.ts`), the shapes of the Notes editor's slash-menu and callout icons, as the owner's gonote drew them.

Licence: ISC. Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT). All other copyright (c) for Lucide are held by Lucide Contributors 2022. Full text: https://github.com/lucide-icons/lucide/blob/main/LICENSE
