# Labib for phones (`@labib/mobile`)

The phone app of Labib (docs/PLAN.md, phase 9): Expo, React Native, TypeScript. Labib itself runs on a computer
(the person's own, or their cloud computer); the phone is a **screen** for it. It pairs with a computer, then shows that
computer's bots, chats, approvals and groups over an end-to-end encrypted channel, straight on the same network or
through the relay when the phone is elsewhere. The chats live on the computer. The phone keeps an encrypted
copy of the latest chats and notes, so that they open at once (`src/platform/localCache.ts`), and erases it when the computer is unpaired.

App identity: **Labib / لبيب**, bundle id and package `sa.labib.app`, scheme `labib` (`app.config.js`). Arabic and
English only; Arabic is right to left. It has one look, the desktop's Mono theme, light by default,
dark or like the phone (`src/core/theme.ts`), with Labib's logo from `@labib/brand`, Geist for Latin and Noto Naskh Arabic for Arabic, the bots' faces from `@labib/avatar`
(drawn with react-native-svg), and the bots' cards drawn natively from `@labib/genui`'s data.

## What it does (and what it does not yet)

| Screen | State |
|---|---|
| First run, in the look of the website's sign-in (`src/ui/Front.tsx`): a new account with a cloud computer of its own, or the account one has, or a code from one's own computer | works |
| The account (`app/start.tsx`): Google or an emailed code, the plans, the payment page in the browser, the cloud computer being made, and this phone connected to it. Settings › Account: plan and payments, sign out | tried against the backend's own code in tests; not yet on a real phone |
| Pair with a computer: scan the QR, paste the `labib://pair?...` link, or type an address and the 6-digit code; plain help when it fails | works (typing an address only where the computer answers plain requests: Tailscale, itself; on the same Wi-Fi the QR or link is needed for the key) |
| List of computers (up to 3), switch, unpair | works |
| Threads: every bot's threads, the latest first, with faces, working / needs-you / unread; + starts a new thread with a teammate | works |
| Team: the bots as a grid of teammates (face, job, how it runs), and **Hire a bot** from Labib's catalogue (the desktop's hire: `@labib/catalogue` `pickStarter` → `hireDraft` → `runHire`, all or nothing), or a whole ready team (`hireTeamPack`) | works (a phone paired view-only sees it and can't hire) |
| A bot's settings (tap its name in the chat, or the gear on its tile): how it runs (the computer's four permission choices as cards: **Ask first**, **Accept edits**, **Auto**, **Full access**), its plugins (the catalogue's skills on it; the computer's apps on or off for it), its routines, a new thread | works |
| Plugin marketplace: the catalogue's 56 skills on shelves by tag (added with `skills.save`), and the computer's apps (connected in the phone's browser) | works |
| Long-press a message → **Teach as a routine**: the bot reads the thread up to it and saves the workflow (trigger + ordered steps) as a `routine-…` skill with its own `save_skill`; it runs when a later prompt matches. Scheduled routines show beside them (switch, run now) | works |
| Voice: a call with a bot, dictation in the composer, Settings > Voice (same voice as the computer) | works on **Android** (on-device models; see "Voice" below). iPhone: hears with Nano alone, not tried on a real one |
| A bot's chat as the desktop's answers view: bubbles, the work folded to "Worked for …", pictures inline, files as tiles that open, a bot's questions, what it learned (with Undo), Try again for a failed send | works. Not yet: sending attachments, the live screen, MCP Apps (one plain line) |
| A bot's cards (`show_component`): tasks, tables, stats, option cards, timelines, invoices, charts, the declarative `ui` card; ticks, adds, presses and inputs go back with `chat.ui` | works |
| Form cards (`ask_form`) and the Allow cards for routines, bots and goals, answered with `chat.answerForm` | works. Secrets, files, apps to connect and Telegram tokens are answered on the computer (the phone can decline them) |
| Tasks: the person's tasks, their notes, and the files downloaded to this phone | works |
| Approvals: allow once / always allow / reject (the tab, and inline in the chat) | works |
| Groups list and a group's room (send, @mentions, stop) | works. Not yet: creating or editing groups |
| Settings: light or dark (or like the phone), language (Arabic / English / like the phone), notifications, unpair, and **Delete your account**, which opens the account's own page in the browser (the 14-day deletion is the backend's) | works |
| The connection, calmly: "Connecting to <computer>…", "Can't reach <computer>" with what to check | works |
| Push notifications | **Android**: works since 0.2.1 (see below); **iPhone**: off until the Apple account and the Firebase iOS token |
| Live screen | not yet |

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
app/                screens (expo-router): (tabs)/{index (Threads),team,groups,approvals,tasks,settings}, pair, computers, bot/[id], group/[id],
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

### The account

`src/core/cloudAccount.test.ts` runs the whole way (join, pay, the computer made, pairing) against `labib/server` in memory. To point a
development build at another backend, set `LABIB_API_URL` when it is built (`app.config.js`); a release never sets it. Google's page and the
payment page open in the system's browser tab and return by `labib://cloud/signed-in` and `labib://cloud/checkout-done`. The plan is always
read from the account, never from that link.

An app in Apple's or Google's store has rules of its own for selling subscriptions: settle them before the store versions
(the APK from the website is not bound by them).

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

The phone hears as the desktop does (apps/desktop/src/renderer/src/features/voice, main/core/services/voice*), with the
same models by the same rule: the language decides, and nobody picks a model or sees it named (`phoneHearing`,
src/core/voice/phoneModels.ts). On Android **TinyASR** hears Arabic and English and tells them apart by itself (70 MB), and
**Cohere Transcribe 2 Nano** hears the other languages (688 MB), both from the desktop's pinned files. An iPhone has only
Nano, as a Core ML copy (`IOS_COHERE_NANO_SPEC`, src/core/voice/langDetect.ts). Every file is checked by sha256. Until its
model is there the phone hears with the one an earlier build downloaded, or through its computer (`voice.transcribe`),
and says so.

Dictation with TinyASR is live (src/core/voice/liveDictation.ts): the words show while they are said, and the text kept at
the end is a second reading of the whole recording.

TinyASR's Android library is ours and checked in (`modules/labib-voice/android/tinyasr`, about 1 MB for arm64-v8a and for
x86_64). `tinyasr/build.sh` makes it again from the pinned commit with Rust and the NDK. Other ABIs have none and use Nano.

The phone reads nothing itself. Replies are read by Labib's server, asked through the paired computer (`voice.speak`).
The models and voices of earlier builds (Nemotron, Kokoro, Nabra) were taken out on 2026-12-28. Their files on a phone
(`OLD_MODEL_DIRS`, src/core/voice/phoneModels.ts) are never deleted by themselves: Settings › Voice counts their size, and
its Delete frees them.

### No model in the app: downloaded after install

The APK carries the speech engine (sherpa-onnx, onnxruntime) but no model, so it stays small. What the phone downloads
(src/core/voice/phonePack.ts) is the one model of the picked language: 70 MB, or 688 MB for a language only Nano hears.
Picking such a language asks again before it downloads. Every file comes from a pinned revision and is checked by sha256. Silero VAD (2.3 MB, Silero's own repository at its v5.1 commit, the desktop's file byte for byte)
downloads the first time the microphone opens, whichever side hears.

- **Asked first.** The first call or dictation shows a sheet (src/ui/voice/VoiceSetup.tsx): why it downloads,
  its size, Wi-Fi or mobile data, the room free; then Download (on mobile data: "when on Wi-Fi", or on
  mobile data now), "Use my computer for now" (remembered; Settings › Voice still offers it), or Not now (asks again next time).
- **Meanwhile** the paired computer hears for the phone when it can; a call that has no one to hear says it
  starts once the download is in, and does.
- **Resume.** A download goes on from its `.part` (the bytes hashed again, the rest asked for with a Range). Once the
  person said download, a dropped connection is tried again by itself (5 s, 15 s, 45 s, then every 2 minutes, six
  tries), and when the app comes back to the front; on mobile data only if they allowed it, else it waits for Wi-Fi.
- **Settings › Voice**: the download as one line (progress, pause, resume, continue on mobile data) and Delete. Once
  nothing is left, the next voice use asks again.
- Android may stop the app's process in the background; the download then goes on when the app is opened again (no
  foreground service yet).

APK size (2026-11-30, with and without Silero VAD inside; nothing else in the APK changed): the debug APK of every ABI
406.4 MB → 404.5 MB, a release APK for arm64-v8a 72.3 MB → 70.4 MB. The model the phone downloads instead is
70 MB (+2.3 MB of VAD). What is left of the APK's size is
mostly the engines (onnxruntime 22 MB and sherpa-onnx 4.6 MB per ABI) and React Native.

| Part | Where |
|---|---|
| The manifest (files, URLs, sha256, folders), `VOICE_MODEL_SPECS` | `@appubot/protocol` `voiceModelFiles.ts`, shared with the desktop (not copied) |
| sherpa-onnx 2.0.0 (the desktop's version, Apache-2.0; it has no espeak-ng) for Android | `modules/labib-voice` (Expo Modules, Kotlin): the recognizer, Silero VAD v5 (the desktop's own file, downloaded), 16 kHz capture with echo cancelling, playback with levels and ducking, audio focus, downloads that resume and check sha256 |
| TinyASR for Android | `modules/labib-voice` `Tiny.kt`, `TinyNative.kt`, `android/tinyasr/jni.c`; live dictation in src/core/voice/liveDictation.ts |
| VAD, segmenter, hearing, turn detector, end of turn, barge-in, speakable pieces | the desktop's own files, imported by path (src/core/voice/shared.ts) |
| The download, its consent and resume; Silero VAD's pinned file | src/core/voice/phonePack.ts |
| The call loop and the speaker queue | ported from the desktop (src/core/voice/call.ts, speaker.ts) |
| The open cards rule (questions, forms, approvals on the call screen) | src/core/voice/voiceCards.ts (the desktop's `openCards`) |
| Screens | app/voice/[id].tsx (call), app/voice-settings.tsx, ui/voice/DictateButton.tsx (the composer's mic), ui/voice/VoiceSetup.tsx (the first-use sheet, the download's line), app/voice-test.tsx (debug: hears the test WAVs) |

**No espeak-ng in the phone app.** espeak-ng is GPL-3.0, and on Android it would be a native library inside the APK
(piper-phonemize's JNI library). The owner decided on 2026-12-01 to leave it out (Jadawel 1171 #37), so the APK holds no
GPL code: no piper-phonemize, no espeak-ng, no `phonemize` in the native module. Two guards keep it out: `checkNoEspeak` in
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
adb shell am start -d 'labib://voice-test?run=1'                       # hears en.wav/ar.wav, whole and as a live dictation, prints timings
adb shell am start -d 'labib://voice-test?mic=en&call=<bot id>'        # a call in which en.wav is what you say
```

In a call (measured on the x86_64 emulator, 2026-11-29) the turn goes to the computer 30 to 60 ms after it is heard. The
speech model of today has not been timed on a phone.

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
   chats on any server; it stores a device token, its computers' addresses and an encrypted copy of the latest chats and notes on the phone), age rating, screenshots (6.9" and 6.5" iPhone), description in both languages.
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

- `expo-doctor` expects TypeScript ~6.0; this repository is on 7.1 and `expo.install.exclude` in package.json keeps it that way.
- Metro warns that `@noble/hashes/crypto.js` is not in the package's `exports`; it falls back to the file, which is what the protocol package needs.
- Voice was run on an Android emulator (above); the rest of the app's screens are checked by the typecheck, the logic by the tests, and the bundle by
  `expo export`. Expect visual polish to need a pass on real devices, especially Arabic layout details, the faces' filters in react-native-svg, and the keyboard on Android.
- Checked on an Android emulator (API 35) against the demo computer, in light and dark, Arabic and English. Not yet on an iPhone.
- Arabic's mirroring of the system's own parts (the tab bar, the back swipe) takes effect from the next start; the screens turn at once.
- Arabic layout: each screen sets its own `direction` (so changing language in Settings takes effect at once), and `I18nManager.forceRTL` is set too so the
  system's own parts (tab order, back swipe) mirror from the next launch.
- A tool's own sentence in a chat ("Ran npm test") is chat-core's English: it comes from the agent's tool titles. The app's own words are Arabic or English.
