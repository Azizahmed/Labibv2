# Labib for phones (`@labib/mobile`)

The phone app of Labib (docs/PLAN.md, phase 9): Expo, React Native, TypeScript. Labib itself runs on a computer
(the person's own, or their cloud computer); the phone is a **screen** for it. It pairs with a computer, then shows that
computer's bots, chats, approvals and groups over an end-to-end encrypted channel, straight on the same network or
through the relay when the phone is elsewhere. No chat is stored anywhere but on the computer.

App identity: **Labib / لبيب**, bundle id and package `sa.labib.app`, scheme `labib` (`app.config.js`). Arabic and
English only; Arabic is right to left. It has one look, the desktop's Mono theme, light by default,
dark or like the phone (`src/core/theme.ts`), with Labib's logo from `@labib/brand`, Geist for Latin and Noto Naskh Arabic for Arabic, the bots' faces from `@labib/avatar`
(drawn with react-native-svg), and the bots' cards drawn natively from `@labib/genui`'s data.

## What it does (and what it does not yet)

| Screen | State |
|---|---|
| First run: what Labib is, then pairing, in the look of the website's sign-in (`src/ui/Front.tsx`: the face on the card's edge, the six-box code) | works |
| Pair with a computer: scan the QR, paste the `labib://pair?...` link, or type an address and the 6-digit code; plain help when it fails | works (typing an address only where the computer answers plain requests: Tailscale, itself; on the same Wi-Fi the QR or link is needed for the key) |
| List of computers (up to 3), switch, unpair | works |
| Threads: every bot's threads, the latest first, with faces, working / needs-you / unread; + starts a new thread with a teammate | works |
| Team: the bots as a grid of teammates (face, job, how it runs), and **Hire a bot** from Labib's catalogue (the desktop's hire: `@labib/catalogue` `pickStarter` → `hireDraft` → `runHire`, all or nothing) | works (a phone paired view-only sees it and can't hire) |
| A bot's settings (tap its name in the chat, or the gear on its tile): how it runs (the computer's four permission choices as cards: **Ask first**, **Accept edits**, **Auto**, **Full access**), its plugins (the catalogue's skills on it; the computer's apps on or off for it), its routines, a new thread | works |
| Plugin marketplace: the catalogue's 41 skills on shelves by tag (added with `skills.save`), and the computer's apps (connected in the phone's browser) | works |
| Long-press a message → **Teach as a routine**: the bot reads the thread up to it and saves the workflow (trigger + ordered steps) as a `routine-…` skill with its own `save_skill`; it runs when a later prompt matches. Scheduled routines show beside them (switch, run now) | works |
| Voice: a call with a bot, dictation in the composer, Settings > Voice (same voice as the computer) | works on **Android** (on-device models; see "Voice" below). iPhone: hears and reads through the paired computer |
| A bot's chat as the desktop's answers view: bubbles, the work folded to "Worked for …", pictures inline, files as tiles that open, a bot's questions, what it learned (with Undo), Try again for a failed send | works. Not yet: sending attachments, the live screen, MCP Apps (one plain line) |
| A bot's cards (`show_component`): tasks, tables, stats, option cards, timelines, invoices, charts, the declarative `ui` card; ticks, adds, presses and inputs go back with `chat.ui` | works |
| Form cards (`ask_form`) and the Allow cards for routines, bots and goals, answered with `chat.answerForm` | works. Secrets, files, apps to connect and Telegram tokens are answered on the computer (the phone can decline them) |
| Approvals: allow once / always allow / reject (the tab, and inline in the chat) | works |
| Groups list and a group's room (send, @mentions, stop) | works. Not yet: creating or editing groups |
| Settings: light or dark (or like the phone), language (Arabic / English / like the phone), notifications, unpair, and **Delete your account**, which opens the account's own page in the browser (the 14-day deletion is the backend's) | works |
| The connection, calmly: "Connecting to <computer>…", "Can't reach <computer>" with what to check | works |
| Push notifications | **Android**: built end to end, waiting for the owner's Firebase project (see below); **iPhone**: off until the Apple account and the Firebase iOS token |
| Hire a whole team, live screen | not in this MVP |

## Run it

```sh
# from the repository root, once
ELECTRON_SKIP_BINARY_DOWNLOAD=1 pnpm install

cd labib/mobile
npx expo start            # then press a (Android emulator), i (iOS simulator), or scan the QR with Expo Go
```

Expo Go is enough for the screens, the camera and the encrypted connection. Notifications need a real phone and a
development build (`eas build --profile development`, below).

### Against a real computer without the desktop app

`pnpm -C labib/mobile demo` starts a real Labib core (AppuBot's gateway, chats and the cards' host) with a scripted fake
agent, and prints a `labib://pair?...` link for an Android emulator (it reaches this machine at 10.0.2.2; `--host` for
another address, `--data <folder>` to keep the computer between runs). Open the link on the phone
(`adb shell am start -d '<link>'`). The bot shows every kind of card at once; send it `form`, `question`, `routine`,
`files` or `approve` for the rest (scripts/demo-computer.ts).

### A development build on an emulator

```sh
cd labib/mobile
npx expo prebuild --platform android                       # android/ (not committed: made from app.config.js)
(cd android && ./gradlew assembleDebug -PreactNativeArchitectures=x86_64)
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
npx expo start --port 8233                                 # Metro
```

On an emulator `adb reverse` may not reach Metro; point the app at the host instead: open its developer menu
(`adb shell input keyevent 82`), Settings, "Debug server host & port for device": `10.0.2.2:8233`.
`./gradlew assembleRelease` makes an APK with the JavaScript inside (signed with the debug key: for trying, not for the store).

```sh
pnpm --filter @labib/mobile typecheck     # tsc
pnpm --filter @labib/mobile test          # vitest: pairing, stores, i18n, cipher, route choice, approvals, chat rows...
npx expo-doctor                           # project health (19 of 20 checks pass; see "Known notes")
npx expo export --platform android --output-dir /tmp/labib-export   # a production bundle: proves it bundles
```

## How it is built

The phone does not reimplement the protocol. It uses the packages the desktop app shares with phones:

- `@appubot/protocol`: the entities, `Methods`/`Events`, the pairing link (`parsePairUrl`), the channel's handshake and cipher
  contract, the push contract (`push.ts`).
- `@appubot/client`: `GatewayClient` (typed calls, events, reconnect with resume), `pairWithCode`, `probeHosts`, and the
  encrypted channel: `directSession` (same Wi-Fi, Tailscale), `relaySession` (through the relay), `relayFetch`,
  `RelaySession.openSocket`.
- `@labib/catalogue`: the hiring catalogue (its Markdown is bundled as text: `metro.md-transformer.js`, src/platform/catalogue.ts).
- `@appubot/chat-core`: the transcript logic (`localMessages`/`settleLocal`/`absorbLocals` for sending without waiting,
  `buildRoster`, `toolSentence`, `openQuestion`, group helpers).

Layout:

```
index.js            entry: polyfills first, then expo-router
app/                screens (expo-router): (tabs)/{index (Threads),team,groups,approvals,settings}, pair, computers, bot/[id], group/[id],
                    hire, bot-settings/[id], plugins/[id]
src/core/           pure logic, no React and no Expo: everything the tests cover
  theme.ts          the desktop's Mono theme, light and dark; which scheme; fonts by language
  cards.ts          a bot's cards: state, events (@labib/genui), charts' geometry, numbers
  forms.ts          form cards: what the phone may answer, values, dates and times, open forms
  pairing.ts        the QR / link / typed address -> PairUrlInfo
  computers.ts      the paired computers (what is kept; the token is not, it is in the secure store)
  route.ts          which route reaches a computer now: an address that answers, else the relay
  store.ts          the computer's snapshot and events -> the phone's lists, messages, approvals
  chatView.ts       messages -> rows (words, folded steps, questions); a room's rows
  approvals.ts      requests -> cards with three answers
  push.ts           registration and where a tap on a notification goes
  team.ts           the team screens: threads' rows, approval levels, hiring a starter, plugins, routines, Teach as a routine
  cipher.ts         the native AES-256-GCM as the channel's cipher
  leaderStar.ts     who wears the golden star (Labib, a chief, a team's lead) and how it is cut into the face
  mark.ts           the face on the first screens' card (src/ui/Front.tsx)
  i18n.ts strings.ts  Arabic and English
src/platform/       the parts that touch the phone: storage (secure store), link (the connection), app (the model),
                    push (expo-notifications), cipher (expo-crypto), polyfills
src/ui/             components: kit.tsx (the building blocks), theme.ts (useTheme, makeStyles), Bubbles.tsx (the chat),
                    cards/ (the bots' cards), forms/ (FormCard, QuestionCard: the voice call reuses them), Media.tsx
```

### Pairing and connecting

1. The computer shows a QR and a 6-digit code (Settings > Devices). The QR is `labib://pair?h=<addresses>&p=<port>&c=<code>&n=<name>&k=<key>&r=<room>`:
   its addresses, the computer's X25519 public key (`k`: pinned, so only the real computer can open the channel) and its Labib Connect
   room (`r`).
2. `findRoute` (src/core/route.ts) probes the addresses through `probeHosts` (each one inside its own encrypted `directSession`: the
   same Wi-Fi before Tailscale), else joins the room with `relaySession`.
3. `pairWithCode` posts the code through that route's `relayFetch`: inside the encrypted channel, so neither the code nor
   the device token ever crosses the network in the clear. The computer answers with a token; the token goes to the secure
   store (iOS Keychain, Android Keystore), the rest to app storage.
4. `ComputerLink` (src/platform/link.ts) drives a `GatewayClient` over that route: hello (the snapshot), events, calls. When the line
   stays down it looks for the route again and `retarget`s the same client (keeping its place in the event stream); coming back to the front
   reconnects at once and says `devices.presence`.
5. The channel's cipher on the phone is expo-crypto's native AES-256-GCM (`setChannelCipher`), held to the computer's own cipher byte for
   byte by a test.

A link opened by the system (`labib://pair?...`) opens the pairing screen and asks before pairing (anyone can send a link).

#### A Labib cloud computer

The phone has no account sign-in; a cloud computer is paired the same way, from a QR. In Labib on the desktop, with the cloud computer
on screen, Settings > Devices > Pair a phone shows a QR (and a link to copy) for **that** computer: the desktop asks the account's
backend for a pairing (`cloudAccount.pairPhone`, which uses the same control API as the desktop's own pairing) and the link is
`labib://pair?h=<id>.c.labib.bot&p=443&c=<code>&n=<name>&k=<key>&d=<phone id>`: the computer's public address, its pinned public key
(`k`), a one-time code that expires in minutes, and `d`, the id the phone pairs as (the backend knows a device by it). No token is in it.

`findRoute` takes an address of Labib's own cloud hosts (`cloudAddress`, `isCloudUrl`) with a key as a **cloud** route: straight to
`wss://<id>.c.labib.bot/secure` over the same end-to-end channel (`directSession` with `cloud: true`), no probing and no relay. A
sleeping cloud computer wakes on the connection, so pairing and the connection wait up to `CLOUD_READY_TIMEOUT_MS`. Typing an address
cannot pair a cloud computer (the key is only in the QR or link).

#### Where Labib works

An account's Labib works in one place (docs/HOME-DESIGN.md), and the phone follows it by itself (src/core/home.ts, tests
beside it). With the home in the cloud, a phone paired only with the computer asks it for the cloud computer's link
(`cloudAccount.pairPhone`) and pairs itself; a computer that doesn't let a phone ask leaves one card with a button to scan
the code. With the home on the computer, a computer that is off reads "Your agents work while … is on". A computer that
never said `home` is shown as before.

## Voice

The phone does voice as the desktop does (apps/desktop/src/renderer/src/features/voice, main/core/services/voice*), with
**the same voice as its computer**: Settings > Voice > "Same voice as <computer>" reads the computer's `settings.voice`
(`settings.get`) and installs that pair on the phone, the same files from the same pinned URLs, checked by the same
sha256, in the same folders (`<files>/voice-models/<dir>`, and the same `.ok` marker), then uses the same model ids,
language and voice. When the computer's picks change the screen offers to follow. Until the phone's models are there
it hears and reads through the computer (`voice.transcribe` / `voice.speak`) and says so.

Today the phone itself runs **Nemotron 3.5 ASR** (speech to text, the "nemo-streaming" engine) and **Kokoro** (English
voice). **Nabra Saudi** (both sizes), the Arabic voice, reads through the paired computer: it needs espeak-ng's
phonemes, and the app carries no espeak-ng (see below). With the user's pair (Nemotron hears, Nabra reads) the phone
hears by itself and the computer reads every reply, Arabic and English, with its own Nabra or its cloud voice; Settings ›
Voice says "Reads through your computer". Another model picked on the computer is shown as "not supported on phones
yet" (`PHONE_MODELS`, src/core/voice/phoneModels.ts); the native module already has the desktop's other engines,
untested on phones.

### No model in the app: downloaded after install

The APK carries the speech engines (sherpa-onnx, onnxruntime) but no model, so it stays small. The phone's voice is one
download (src/core/voice/phonePack.ts): the speech model, the voice when the phone reads it, and a reader for whichever
of Arabic and English that voice doesn't read and the phone can run (`READERS`). With the default pair that is Nemotron
alone (682 MB); with Kokoro as the voice, Nemotron and Kokoro. Every file comes from a pinned Hugging Face revision and
is checked by sha256. No Nabra model, and so none of espeak-ng's data, is downloaded to the phone. Silero VAD (2.3 MB, Silero's own repository at its v5.1 commit, the desktop's file byte for byte) downloads the
first time the microphone opens, whichever side hears.

- **Asked first.** The first call or dictation shows a sheet (src/ui/voice/VoiceSetup.tsx): why it downloads, each model
  and its size, the total, Wi-Fi or mobile data, the room free; then Download (on mobile data: "when on Wi-Fi", or on
  mobile data now), "Use my computer for now" (remembered; Settings › Voice still offers it), or Not now (asks again next time).
- **Meanwhile** the paired computer hears and reads for the phone when it can; a call that has no one to hear says it
  starts once the voice is in, and does.
- **Resume.** A download goes on from its `.part` (the bytes hashed again, the rest asked for with a Range). Once the
  person said download, a dropped connection is tried again by itself (5 s, 15 s, 45 s, then every 2 minutes, six
  tries), and when the app comes back to the front; on mobile data only if they allowed it, else it waits for Wi-Fi.
- **Reading.** Each piece of a reply goes to the voice for its language when that is downloaded (`readerFor`), else to
  the main voice. Kokoro's text is the desktop's `kokoroText` (numbers as words, unknown words spelled or split).
- **Settings › Voice**: the download as one line (progress, pause, resume, continue on mobile data), a row per model
  (size, download, cancel, resume, download again, delete), and Delete all. A deleted model isn't downloaded again by
  itself (`skip`); once nothing is left, the next voice use asks again.
- Android may stop the app's process in the background; the download then goes on when the app is opened again (no
  foreground service yet).

APK size (2026-11-30, with and without Silero VAD inside; nothing else in the APK changed): the debug APK of every ABI
406.4 MB → 404.5 MB, a release APK for arm64-v8a 72.3 MB → 70.4 MB. The voice the phone downloads instead is about
1.38 GB (+2.3 MB of VAD); in the APK it would make a 70 MB app a 1.4 GB one. What is left of the APK's size is
mostly the engines (onnxruntime 22 MB and sherpa-onnx 4.6 MB per ABI) and React Native.

| Part | Where |
|---|---|
| The manifest (files, URLs, sha256, folders), `VOICE_STT_ENGINES`, `voiceTtsVoice` | `@appubot/protocol` `voiceModelFiles.ts`, shared with the desktop (not copied) |
| sherpa-onnx 2.0.0 (the desktop's version, Apache-2.0; it has no espeak-ng) for Android | `modules/labib-voice` (Expo Modules, Kotlin): recognizers, voices, Silero VAD v5 (the desktop's own file, downloaded), 16 kHz capture with echo cancelling, playback with levels and ducking, audio focus, downloads that resume and check sha256 |
| VAD, segmenter, hearing, turn detector, end of turn, barge-in, speakable pieces, Kokoro's text | the desktop's own files, imported by path (src/core/voice/shared.ts) |
| The pack, its consent, resume and the reader per language; Silero VAD's pinned file | src/core/voice/phonePack.ts |
| The call loop and the speaker queue | ported from the desktop (src/core/voice/call.ts, speaker.ts) |
| The open cards rule (questions, forms, approvals on the call screen) | src/core/voice/voiceCards.ts (the desktop's `openCards`) |
| Screens | app/voice/[id].tsx (call), app/voice-settings.tsx, ui/voice/DictateButton.tsx (the composer's mic), ui/voice/VoiceSetup.tsx (the first-use sheet, the download's line), app/voice-test.tsx (debug: also reads English and Arabic in their own voices and hears them back) |

**No espeak-ng in the phone app.** espeak-ng is GPL-3.0, and on Android it would be a native library inside the APK
(piper-phonemize's JNI library). The owner decided on 2026-12-01 to leave it out (Jadawel 1171 #37), so the APK holds no
GPL code: no piper-phonemize, no espeak-ng, no `phonemize` in the native module. What stops working on the phone itself
is Nabra Saudi (82M and small and fast 7M), the only voices that need espeak-ng's phonemes; they read through the
computer instead (`computer-reads`). Hearing (Nemotron) and English reading (Kokoro) are unchanged. The desktop still
downloads espeak-ng with its Nabra model. Two guards keep it out: `checkNoEspeak` in
modules/labib-voice/android/build.gradle fails the build when a JNI library exports espeak-ng's functions, and
src/core/voice/noEspeak.test.ts fails when the sources, the build script or the pack bring it back.

### Build the Android APK

```sh
pnpm install                                   # at the repository root
labib/mobile/scripts/build-android.sh          # all ABIs; ABIS=x86_64 for an emulator only (faster, smaller)
# -> labib/mobile/android/app/build/outputs/apk/debug/app-debug.apk  (a debug build with its JS inside: no Metro needed)
adb install -r labib/mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

`android/` is generated by `expo prebuild` and not committed (Expo's CNG; app.config.js and plugins/ are the source).
The first build fetches sherpa-onnx's Android release (pinned by sha256) into
`modules/labib-voice/android/libs/`. `METRO=1` builds a debug APK that loads its JS from Metro instead.

`RELEASE=1 labib/mobile/scripts/build-android.sh` builds the APK people download (`Labib-arm64-v8a.apk` in the releases):
`app/build/outputs/apk/release/app-release.apk`, arm64-v8a only. Raise `versionCode` and `version` in `app.config.js` first.
It is signed with Labib's own private key since 0.2.1 (`plugins/withReleaseSigning.js`), read from `~/labib-keys` (or
`LABIB_KEYS`), never from the repository. The versions before it had the public key of Expo's template: an APK with another
key can't update an installed one, so 0.2.1 is installed after removing the older app. Losing the key means that again for everyone.

### Trying voice on an emulator

An emulator has no voice to hear, so a debug build can take a WAV file as its microphone:

```sh
adb push en.wav /data/local/tmp/ && adb shell "run-as sa.labib.app sh -c 'mkdir -p files/voice-test && cp /data/local/tmp/en.wav files/voice-test/'"
adb shell am start -d 'labib://voice-test?run=1'                       # hears en.wav/ar.wav, reads each language, prints timings
adb shell am start -d 'labib://voice-test?mic=en&call=<bot id>'        # a call in which en.wav is what you say
```

Measured on the x86_64 emulator (4 cores, 6 GB, 2026-11-29): Nemotron loads in 1.4 s and hears 7.2 s of English in
1.5 s (4.8x real time) and 6.5 s of Arabic in 1.3 s (5.2x). Both transcripts are the desktop's word for word (one
Arabic word differs). (Nabra on the phone, measured then at 0.9 s to load and 4.6x real time, was removed with
espeak-ng on 2026-12-01.) Nemotron (682 MB) downloads in about 55 s.
In a call the turn goes to the computer 30 to 60 ms after it is heard, and the first words are read about 1.1 to 1.5 s
after that (with a fake agent that answers at once).

## Push notifications

Contract: the computer asks the relay (`POST /push`, [labib/relay/README.md](../relay/README.md)) to send through Firebase Cloud Messaging; the phone gives
each computer its FCM token (`devices.setPush`). A tap carries `{nid, kind, deviceId, threadId, botId}` and opens that bot's chat (or Approvals).
While the app is open the notification shows as a banner, except one about the chat on screen.

The token ends (`forgetPushToken`) when the person unpairs a computer or switches notifications off: a computer that kept it can't notify the phone
any more. The computer on screen is told the new one at once; another paired computer when the phone next opens it, so it is quiet until then.

**What the owner does** (the relay's half, with the service account, is in its README):

1. In the Firebase project add an **Android** app with the package `sa.labib.app` and download **`google-services.json`**.
2. A build on this computer: put it at **`labib/mobile/google-services.json`** and run `scripts/build-android.sh`; it says whether notifications are in.
   Git ignores the file. Or keep it elsewhere and point `GOOGLE_SERVICES_JSON` at its full path.
   A build on EAS doesn't see an ignored file: add it to the EAS project's environment variables as a secret **file** named `GOOGLE_SERVICES_JSON`.
3. The app must be **built again and installed**: one built without the file can't get a token, and nothing on the relay changes that.
   Without the file the app builds and works; only notifications are missing.
4. On the phone, after the relay has its key: open Labib, Settings, Notifications on (Android asks once). Close the app and let a bot finish something.

- Done: permission, token, registration per computer, language of the settings, tap routing (src/core/push.ts, src/platform/push.ts).
- **TODO(iOS)**: the relay sends through FCM, whose iOS token is not the raw APNs token `expo-notifications` returns. It takes the
  Firebase iOS SDK (`@react-native-firebase/messaging`, with a development build). `IOS_FCM_READY` in src/platform/push.ts stays `false`
  until that is added, so an iPhone says notifications are not available yet instead of registering a token Firebase would refuse.

## Build and ship (EAS)

`eas.json` has `development`, `preview` (an installable APK) and `production` profiles.

```sh
npm i -g eas-cli
eas login
cd labib/mobile
eas init                                   # creates the project; put its id in EAS_PROJECT_ID (or app.config.js)
eas build --profile development --platform android     # a dev build (notifications, dev tools)
eas build --profile preview --platform android         # an APK to hand to testers
eas build --profile production --platform all          # the store builds
eas submit --profile production --platform ios         # and --platform android
```

EAS uploads the whole repository (it is a monorepo; the build runs `pnpm install` at the root). Set `ELECTRON_SKIP_BINARY_DOWNLOAD=1`
in the profile's `env` so the install does not fetch Electron.

### What the owner has to do (accounts and decisions only a person can make)

**Apple (App Store)**
1. Join the Apple Developer Program (a yearly fee; as a business it needs a D-U-N-S number and takes days). The seller name on the store is that account's.
2. In App Store Connect create the app: bundle id `sa.labib.app`, name Labib, primary language Arabic (add English). Put its numeric id in `eas.json` (`ascAppId`).
3. Fill in what the store asks: a privacy policy URL (docs/PLAN.md phase 10 writes it; PDPL wording), the App Privacy answers (the app keeps no
   chats on any server; it stores a device token and its computers' addresses on the phone), age rating, screenshots (6.9" and 6.5" iPhone), description in both languages.
4. Export compliance: the app uses standard encryption (AES-256-GCM, X25519) for its own traffic. Answer the questions honestly; `ITSAppUsesNonExemptEncryption`
   is deliberately not set in `app.config.js`, so Apple asks at each upload. Decide with whoever handles the commercial registration whether the exemption applies.
5. Review notes: the reviewers need a computer to pair with. Give them a ready computer (a cloud computer of a demo account) and its pairing link, or a demo video.
6. Push: an APNs key in the Apple account, uploaded to the Firebase project; the Firebase iOS step above; the rest is in labib/relay/README.md, "Left for the iPhone".
7. `eas credentials` creates the certificates and profiles once you sign in with the Apple account.

**Google (Play Store)**
1. Create a Google Play Console developer account (one-time fee; an organisation account needs the D-U-N-S number too). Personal accounts created after Nov 2023 must run a closed test with 12+ testers for 14 days before production.
2. Create the app: package `sa.labib.app`, default language Arabic. Use Play App Signing (EAS can make the upload key).
3. Fill in Data safety, content rating, target audience, privacy policy URL, store listing and screenshots.
4. The first upload to Play must be done by hand (`eas build --profile production --platform android`, then upload the `.aab` in the Console); after that `eas submit` works with a service-account key.
5. Push: the Firebase project, `google-services.json` for the build and the service account for the relay ("Push notifications", above).

**Both**: the final domain (docs/PLAN.md phase 10) changes `SITE_ROOT` in `@labib/brand`; the relay address in the protocol package follows it.

## Known notes

- `expo-doctor` expects TypeScript ~6.0; this repository is on 5.9 and `expo.install.exclude` in package.json keeps it that way.
- Metro warns that `@noble/hashes/crypto.js` is not in the package's `exports`; it falls back to the file, which is what the protocol package needs.
- Voice was run on an Android emulator (above); the rest of the app's screens are checked by the typecheck, the logic by the tests, and the bundle by
  `expo export`. Expect visual polish to need a pass on real devices, especially Arabic layout details, the faces' filters in react-native-svg, and the keyboard on Android.
- Checked on an Android emulator (API 35) against the demo computer, in light and dark, Arabic and English. Not yet on an iPhone.
- Arabic's mirroring of the system's own parts (the tab bar, the back swipe) takes effect from the next start; the screens turn at once.
- Arabic layout: each screen sets its own `direction` (so changing language in Settings takes effect at once), and `I18nManager.forceRTL` is set too so the
  system's own parts (tab order, back swipe) mirror from the next launch.
- A tool's own sentence in a chat ("Ran npm test") is chat-core's English: it comes from the agent's tool titles. The app's own words are Arabic or English.
