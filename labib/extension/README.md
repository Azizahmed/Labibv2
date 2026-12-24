# Labib in Chrome

`@labib/extension`, Manifest V3. A side panel to the person's own computer: their agents, chats, groups and folders, the
pages their agents see and work in, dictation, and their replies on X. Chats and files stay on the computer it connects to.

## Build and load it

```sh
pnpm --filter @labib/extension build   # into labib/extension/dist
```

1. Open `chrome://extensions` and turn on **Developer mode**.
2. **Load unpacked**, and choose `labib/extension/dist`. Its id is `dbcjadlfcllgnbbjmegglnbajehilpkf` (the `key` in
   `static/manifest.json`), which the account server knows as `EXTENSION.id` in `@labib/brand`.
3. Click Labib's icon, or press Alt+L: the side panel opens.

Chrome 120 or newer.

| Command | What it does |
|---|---|
| `pnpm --filter @labib/extension dev` | builds again on each change (reload the extension in `chrome://extensions`) |
| `pnpm --filter @labib/extension zip` | also makes `dist/labib-chrome-<version>.zip` for the store, without `key`: the store gives its own id, which goes in the server's `EXTENSION_IDS` |

| Variable | |
|---|---|
| `LABIB_API` | the account server to use, for example `http://localhost:8080`. Default: `SITE.api` |
| `LABIB_OUT` | the folder to build into. Default: `dist` |

## How it is put together

| Where | What |
|---|---|
| `src/background` | everything that decides or keeps something: the session, the connection to the computer, the shared tabs, the permission gate, the queue of replies. The other parts only ask it |
| `src/panel` | the side panel (React). It talks to the background through one port, and can't call `tabs.*` or `signin.*` on the computer |
| `src/content` | `tab.ts`: the glow, the pill and the page's steps, in Chrome's isolated world. `page.ts`: the page's own WebMCP tools. `x.ts`: replies on X |
| `src/mic` | the page that asks for the microphone, which Chrome doesn't let a side panel do |

It speaks to the computer over the same end-to-end encrypted channel as the phone app (`@labib/mobile`'s core): directly
when it can, else through the relay. `@labib/bridge` holds what the extension, the backend and the computer say to each
other. The three ways to sign in are in `docs/contracts/backend-api.md`, section 2.1.

**What an agent can do in the browser.** Each message to an agent takes the page in front along (`page.attach`; the chip
above the message shows it and switches it off). The agent hears only which site it is on, and reads it once the person
allows that site. It can then read the page, click, type, choose, scroll, press keys and shortcuts, take a picture of the
tab, go back and forward, and, until its turn ends, open more tabs beside it, which stay in the "Labib" group. The tools
are `web_*` in `labib/packages/webmcp/src/spec.ts`; the computer's app has to be as new as the extension for the newer ones. A computer says so in its answer to `tabs.sync`
(`opens`). On one that doesn't, the chip asks to update Labib there and no page goes with the message.

**The mouse, the keyboard and pictures** are the browser's own (`src/background/debug.ts`, `chrome.debugger`), so editors
such as Google Docs and canvas apps take them, in a tab that isn't in front too. Chrome shows a bar ("Labib started
debugging this browser") from the first such step until the agent's turn ends; Cancel on it is the same as Stop sharing.
Where Chrome refuses (another tool holds the tab), clicks and typing fall back to scripted events, and there are no
pictures or shortcuts. Labib never clicks inside another site's frame, never pastes, and shows typed card numbers and
codes as dots in pictures. This permission can't be optional in Chrome, so it is asked for at install.

**Permissions.** `src/background/gate.ts` is the only way to a page. A site the person hasn't answered for is asked about
in the panel: once (for that chat, until its sharing stops), always (listed in Settings, and removable there) or no, which
holds until the person writes again. "Allow on all sites", off until the person turns it on there or in Settings, ends
these questions. A password, a card, a download and a sign-in (`sensitive.ts`) are asked about every time all the same. The manifest asks for
the account server's address alone; each site is asked for when the person allows it.

## Tests

```sh
pnpm --filter @labib/extension test
LABIB_BROWSER="C:/Program Files/Google/Chrome for Testing/chrome.exe" pnpm --filter @labib/extension exec vitest run test/browser.test.ts
```

`test/agent.test.ts` asks a real agent about a live page and checks the answer against its headlines. It needs
`LABIB_BROWSER` and `LABIB_AGENT`, an agent installed and signed in on this machine (`claude-code`, `codex`), and uses that
sign-in for one short question.

The first runs the background against a real account server, core and relay in the same process, with a stand-in for
Chrome. The second builds the extension, loads it in a real Chromium browser and uses it as a person would; it is skipped
without `LABIB_BROWSER`. Use Edge, Chromium or Chrome for Testing. `LABIB_SHOTS=<folder>` keeps a picture of each screen.

The browser test's build already has access to its test sites, so Chrome's own "Allow this extension to…" window is not
covered: check it by hand.

### By hand

1. **Sign in** three ways: from the Labib apps (compare the code on both screens), with run.labib.bot, and with an email
   code (the server needs `OTP_SENDER=email`, or `dev` for a local one, which logs the code).
2. **Computer**: quit Labib on the computer and start it again. The panel says so, and connects by itself.
3. **Share a tab** and ask the agent to read it. The panel asks about the site, Chrome asks too, and the tab goes into the
   "Labib" group with a glow and the agent's name. Press Stop sharing on the page while the agent works.
4. Ask it to fill in a sign-in form on a site set to Always: it still asks before the password and before signing in.
5. **The page in front**: with a page open, ask "what is on this page?". Then ask it to open another site, to write a line in
   a Google Doc, and to describe a map. Press Cancel on Chrome's bar while it works: the sharing ends.
6. **Dictate** a message; refuse the microphone once and see what the panel says.
7. **X**: in Settings turn on replies and choose the name and the agent. Reply to a post naming it, once with the computer
   off: the reply waits in Settings and goes when the computer is back.
8. Change the language in Settings and look at each screen again.
