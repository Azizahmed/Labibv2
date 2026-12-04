# Network hold: the countdown with Undo for what agents send over the network

Status: phase 0 (the gVisor spike, `network-hold-spike.md`) said go with REDIRECT; phase 1 (the core's side) is merged;
phase 2 (Level 1 on the cloud computer) is built on `Azizahmed/nh-egress` and live on no computer yet (§10 says what
it does and where it differs from this design); phase 3 (Level 2 for the listed services) is built on
`Azizahmed/nh-level2` and live on no computer yet (§11). Written 2026-12-04 on `Azizahmed/network-hold` from `1590f2c`.
Decision it follows: the owner's, 2026-12-04. Engines Labib can't hold at the tool level (Codex, Cursor, Grok,
Copilot and Gemini on Full access, and scripts an agent writes) get a warning now, which is done (`fullAccessWarns`,
`FullAccessNote`). A real hold at the network level comes later, built together with the gVisor sandbox that DEV-PLAN §3
requires before any outside tester.

## ملخص بالعربية

**المشكلة:** العدّ التنازلي مع "تراجع" يعمل اليوم حين يمرّ الفعل عبر نواة لبيب: التطبيقات المتصلة، وMCP المخصص، وأوامر
Claude Code وOpenCode، وصفحات الويب، ومجموعات تيليجرام. أما Codex وCursor وGrok وCopilot وGemini في وضع الوصول الكامل،
والسكربتات التي يكتبها الوكيل، فترسل مباشرة دون أن تراها النواة.

**المقترح:** بوابة شبكة صغيرة اسمها `labib-egress` تعمل **داخل الكمبيوتر السحابي نفسه** (داخل حاوية gVisor)، بمستخدم
خاص بها. قواعد iptables داخل الحاوية تحوّل اتصالات جلسات الوكلاء وحدها إليها، وتتعرف على كل جلسة من مجموعة (gid)
تخصّها. البوابة تعرف وجهة كل اتصال من اسم الخادم (SNI) دون فك التشفير، فتحبس الوجهات التي لا تفعل إلا الإرسال (مثل
خوادم البريد SMTP وروابط webhooks). وللخدمات المختلطة المختارة فقط (GitHub وGmail وOutlook وSlack وDiscord وتيليجرام
وStripe وX) تفتح الطلب بشهادة لبيب مؤقتة مقيّدة بأسماء تلك الخدمات، يثق بها الوكلاء وحدهم، فتعرف أن `POST` إلى
`/messages/send` إرسال، وأن `git push` دفع، وتترك القراءة تمرّ فورًا. الطلب المحبوس لا يُرسَل منه شيء قبل انتهاء العد،
ويظهر بالبطاقة نفسها (`outward.pending` و`outward.settled`). "تراجع" يعني أن الطلب لا يخرج أبدًا، ويتلقى الوكيل ردًا
واضحًا (403) يقول إن الشخص ضغط "تراجع".

**ما لا يُلمس أبدًا:** متصفح الشخص وطرفياته، وخدمات لبيب نفسها، ومزوّدو النماذج (Anthropic وOpenAI وغيرهما). ولا تُسجَّل
أجسام الطلبات ولا الترويسات ولا الرموز السرية في أي مكان.

**إذا تعطّل لبيب:** تُغلق الوجهات المحبوسة ولا تُفتح. وإذا توقفت البوابة نفسها، تنقطع شبكة الوكلاء كلها حتى تعود.

**على جهاز الشخص:** الجهاز الافتراضي المحلي له "باب" شبكة قائم (`door`)، ويأخذ الحبس نفسه حين يُربط بالتطبيق. أما
الوكلاء الذين يعملون على جهاز الشخص مباشرة، فيبقى لهم التحذير الحالي، ولحبسهم خيار لاحق يحتاج قرارك.

**المراحل:** تجربة gVisor على جهاز تجريبي (2 إلى 3 أيام)، ثم القواعد والبروتوكول، ثم حبس الوجهات، ثم فتح الخدمات
المختارة، ثم باب الجهاز المحلي، ثم التحصين. المجموع نحو 5 إلى 7 أسابيع عمل. يحتاج موافقتك على: تثبيت gVisor على host1،
وإضافة `NET_ADMIN` إلى صلاحيات الحاوية في `labib-hostd`، وتغيير صورة الكمبيوتر، ومبدأ شهادة لبيب للخدمات المختارة مع
نصها في سياسة الخصوصية. لا تغيير على CranL.

---

## 1. Where things stand

| Path an outward act can take | Held today? | Where |
|---|---|---|
| Connected apps, custom MCP (`agent.apps.execute`, `agent.connectors.call`) | yes | core, `@labib/outward` `hold` |
| WebMCP tools and a click on a page's Send/Post/Pay/Delete (desktop) | yes | `labib/packages/webmcp/src/host.ts`, `clickSpec` |
| Telegram group replies | yes | `telegramRunner.ts` |
| Claude Code and OpenCode shell commands that read as outward | yes, when the engine asks first | `CLAUDE_ASK_RULES`, `OPENCODE_BASH_RULES`, `commandOutward` |
| Codex, Cursor, Grok, Copilot, Gemini or a person-added engine on Full access | **no**, a warning | `engines.ts` `fullAccessWarns` |
| A script the agent writes and runs (`python send.py`), even on a held engine | **no** | `command.ts` header says so |
| Computer use on the shared screen (an agent clicks Send in Chromium on the cloud computer) | **no** | not covered anywhere today |

The gate (`createOutwardGate`) already has what a network hold needs: `holdAs(who, spec, run, notRun)` counts down,
emits `outward.pending` and `outward.settled`, answers `outward.undo`, and runs nothing that was undone or stopped. The
network hold should feed this gate rather than build a second one, so the windows, the phone and the setting
(`settings.undoSeconds`, 3 to 30 s, default 8) stay the same.

Two facts shape everything below.

1. **On the person's own computer, agent engines run as the person, on the person's machine.** `packages/agent-runtime`
   spawns the ACP agent as a normal child process. The local VM (`labib-vmd`) is a separate machine for computer use and
   is not even wired into the desktop app yet (MAP §2). Labib has no point on the person's own network today, and must
   never take one over (no system proxy, no system trust store).
2. **On the cloud computer, every agent runs inside one container, as user `labib`, through `setpriv`**
   (`apps/headless/src/agentUser.ts`). The core is `labib-core`. The screen, Chromium and the person's terminals are also
   `labib`. A per-uid rule alone can't tell an agent from the person.

## 2. Where agents' traffic can pass a Labib-controlled point

### 2.1 Cloud computer (container `lc-<id>` on host1, under gVisor `runsc`)

Three candidate points:

| Point | Sees who sent it | Verdict |
|---|---|---|
| On host1, outside the container (a per-host proxy on the `labib-computers-isolated` bridge, or host iptables) | only the container's IP: agents, the person's browser and the core look the same | **rejected**: it would hold the person and Labib's own services too |
| In the core (Node, `labib-core`) as an HTTP proxy agents are told to use (`HTTPS_PROXY`) | the session, if the env is per session | **rejected**: env proxies are advice. A program that ignores them goes straight out. The core also has six capabilities and is the wrong process to parse hostile bytes |
| **In the sandbox, a separate process `labib-egress`, with iptables in gVisor's netstack sending agent sessions' traffic to it** | uid and gid of the socket's owner | **recommended** |

How it works:

- **Session identity by gid.** The core already starts every program through `setpriv` (`asUser`, `setprivArgs`). For an
  agent session it adds one gid from a pool, `labib-n00` to `labib-n63`, as the **primary** gid
  (`--regid=labib-nNN --groups=labib`, so file access through group `labib` and the default ACL, or on a gVisor volume the setgid group `labib`, is unchanged). Children
  inherit it. With `--no-new-privs` and no `CAP_SETGID`, a process can't leave it. The person's terminals, the screen,
  Chromium and voxl keep gid `labib` and are never matched. The core keeps a lease table: gid to
  `{threadId, botId, providerId}`. A lease ends when the last process with that egid exits (the core scans `/proc`), not
  when the ACP session idles out, so a background script stays attributed to the chat that started it.
- **iptables inside the sandbox.** `labib-computer start`, as root and before any service starts, writes the rules with
  `iptables-legacy` (gVisor implements the legacy `setsockopt` interface, not nftables):
  - loopback passes (the core's gateway at 7443, MCP servers, local dev servers), except the egress's ports 3200 to
    3263, which each session gid reaches only on its own port;
  - for each session gid, `OUTPUT -m owner --gid-owner labib-nNN -p tcp -j REDIRECT --to-ports 32NN` (64 rules, one
    port per gid: gVisor's owner matcher takes one id per rule, and the port the connection arrives on tells the egress
    which session opened it);
  - UDP from those gids: port 53 is redirected to the egress resolver at 5353; every other UDP packet is rejected
    (`REJECT`, so QUIC fails at once and clients fall back to TCP instead of waiting), and then anything else from those
    gids (ICMP, other protocols) is dropped. This closes DNS to outside resolvers;
  - the same for IPv6 (`ip6tables-legacy`), or IPv6 dropped for those gids with `REJECT --reject-with tcp-reset` so
    clients fall back fast.
  The rules are set once by root and nothing running later can change them: the core's bounding set is its six
  capabilities (no `NET_ADMIN`), and agents have none. As built (`labib/images/computer/labib-net-rules`), they live in
  chains of their own, `LABIB-NET` in `nat` and `filter`, written with `iptables-legacy-restore --noflush` and jumped
  to from the top of `OUTPUT`, so writing them again replaces them and touches no other rule.
- **`labib-egress`** runs as its own user `labib-net` with no capabilities, listens on `127.0.0.1:3200` to `3263` (one
  port per session gid; transparent and explicit `CONNECT` on the same port, told apart by the first bytes) and
  `127.0.0.1:5353` (DNS). It reads the original destination with `SO_ORIGINAL_DST`, knows the session from the port
  (it can't read other users' `/proc/<pid>/fd`, and `/proc/net/tcp` gives a uid but no gid), and talks to the core over
  `/run/labib/egress.sock` (mode 0660, `labib-core:labib-net`). Rules let gid `labib-nNN` reach only port `32NN` on
  loopback, so one session can't borrow another's port. The rules use no negated matches, which gVisor has had trouble
  with.
- It is a Rust program built from the same crate as the local VM's door (§2.2): one strict host reader, one resolver
  that connects only to the addresses it resolved itself, one rule engine, two front ends.

gVisor caveat. gVisor's netfilter has an owner matcher for uid and gid
([OwnerMatcher](https://pkg.go.dev/github.com/weew2/gvisor/pkg/sentry/socket/netfilter)), and Istio-style uid-owner
REDIRECT rules have been run on it, with at least one reported problem around negated ports
([gvisor#9865](https://github.com/google/gvisor/issues/9865)). I did not find a source confirming `SO_ORIGINAL_DST` or
how the REDIRECT target behaves on today's `runsc`. **Phase 0 checks all of this on a scratch machine before anything
else is built.** If REDIRECT or `SO_ORIGINAL_DST` falls short, the fallback is the local VM door's model: explicit proxy
only (`HTTPS_PROXY`, `NODE_USE_ENV_PROXY=1`, git's `http.proxy`), and every other TCP and UDP packet from a session gid
is rejected, so a program that ignores the proxy has no network at all. That costs compatibility (some Node scripts) but
keeps the hold whole.

The rules need `NET_ADMIN` **and `NET_RAW`** in the container (the spike: with either alone gVisor reports "Table does
not exist" or "Operation not permitted"), and gVisor's runtime needs its `--net-raw` flag. hostd today grants
`COMPUTER_CAPS` = CHOWN, DAC_OVERRIDE, FOWNER, SETUID, SETGID, SETPCAP, KILL. Under `runsc`, both reach only gVisor's
own netstack, never host1's kernel. Under `runc` they would reach host1's netfilter code inside the container's
namespace, a real kernel attack surface. So: **hostd adds `NET_ADMIN` and `NET_RAW` only when the runtime is gVisor**
(`runsc`, or `runsc-net`: the same gVisor registered with `--net-raw`, so backup jobs can stay on plain `runsc` through
`HOSTD_JOB_RUNTIME`), which matches the owner's decision to build this together with gVisor. The start script uses them
once; the core's bounding set is its six, the egress's and the probes' are empty, and the screen's services drop both.

### 2.2 Local computer (`labib-vmd`, Cloud Hypervisor, and Virtualization.framework and Hyper-V)

The VM already has the right point. It has **no network card**. Every connection goes through the guest helper's HTTP
proxy at `127.0.0.1:3128` over vsock to `labib-vmd` (`crates/labib-vm/src/door.rs`), which reads the host strictly,
resolves it itself, sends `door.request`, waits for `door.decide`, and connects only to the addresses it resolved. A
program that ignores the proxy has no network.

The hold adds one step after the door's allow: the same rule engine as `labib-egress` decides whether this connection
(or request, §3) is outward, and if so `labib-vmd` sends a new notification, `door.hold {id, kind, action, rule}`, and
waits for `door.release {id, outcome}`. The app's VM service turns it into a gate `holdAs` call. A request nobody
answers is refused, the same as the door's 120 s rule.

Attribution inside the VM: the helper knows the peer of each proxy connection (loopback TCP, so `/proc/net/tcp` gives
the uid), and the VM is the agents' machine. While the person drives the screen (`person_drives`), connections from the
screen's browser are the person's and are never held.

What this does not cover: **agent engines on the person's own machine.** They don't run in the VM. Three options for
them, none in the first phases:

| Option | Covers | Cost | Recommendation |
|---|---|---|---|
| (a) Per-session jail: Linux user and network namespaces (bubblewrap-style `--unshare-net`) with only a Unix socket to an egress in `labib-vmd`; macOS Seatbelt (`sandbox-exec` profile allowing only the proxy port). This is the pattern Anthropic's sandbox runtime uses for Claude Code | Linux and macOS. Not Windows (WFP needs admin rights) | about 2 weeks. Ubuntu 24.04 restricts unprivileged user namespaces through AppArmor, so the AppImage needs a profile or a helper | later, and only if the owner wants it before (b) |
| (b) Run Full-access engines inside the VM, as the cloud computer does in its container | everything the engine does | large: sign-ins, workspaces and ACP over vsock all move | the long-run direction once phase 7 wires the VM in |
| (c) Set `HTTPS_PROXY` for the engine and call it held | nothing a program can't skip | small | **no**: a hold that is advice is worse than an honest warning |

Until (a) or (b), the desktop keeps today's warning for those engines.

## 3. What can be recognised without breaking TLS, and when to look inside

Three levels, each with its limits stated plainly.

### 3.1 Level 1: the destination (no TLS touched)

What the egress sees without decrypting: the destination address and port, the name in the TLS ClientHello (SNI) or the
`CONNECT` line, the `Host` header of plain HTTP, and which names the session's DNS lookups returned for that address.

Rules at this level hold or pass **a whole connection**. They fit destinations whose only purpose is sending:

| Destination | Kind | Why it's safe to hold whole |
|---|---|---|
| any host on ports 25, 465, 587 (SMTP submission) | send | submission only sends mail |
| `hooks.slack.com` | send | incoming webhooks only post |
| `api.sendgrid.com`, `api.mailgun.net`, `api.postmarkapp.com`, `api.resend.com` | send | email-sending APIs; reads wait the countdown too, which is rare for agents |
| `fcm.googleapis.com` | send | push only |

Limits, honestly:
- A held connection is held **once**. After it goes, everything else on that connection goes too (a second email in the
  same SMTP session, a second webhook on a kept-alive connection). Most scripts send one thing per connection; a loop
  that sends a hundred over one connection gets one countdown.
- Most real services are mixed (`api.github.com`, `gmail.googleapis.com`, `slack.com`, `discord.com`, `api.stripe.com`):
  holding them whole makes every read wait 8 s. These go to level 2, or pass.
- **Encrypted Client Hello** hides the real name behind the provider's public one. The egress resolver strips `HTTPS`
  and `SVCB` records (types 65 and 64) from answers to session gids, so clients get no ECH configuration and send the
  real name. A client with a hard-coded ECH config would still hide it; none of the agents' usual tools does.
- **Domain fronting** (an allowed name in SNI, another site in the `Host` header on the same CDN) is blocked by the big
  CDNs today. The egress connects to addresses it resolved for the SNI name, never to the address the program dialled,
  which closes the plain "SNI says X, address is Y" trick.
- SSH (`git push` to `git@github.com:`) carries no name. The resolver's record of which name gave which address labels
  it. Level 1 can't tell a fetch from a push over SSH. Recommendation: give session gids a git config that rewrites
  `git@github.com:`, `git@gitlab.com:` and `git@bitbucket.org:` to HTTPS (`url.<https>.insteadOf`), so pushes reach level
  2, and hold the rest of port 22 to those hosts whole.

### 3.2 Level 2: the request, for chosen hosts only (a Labib CA inside the sandbox)

For a short list of mixed services, the egress ends the agent's TLS with a certificate from a **Labib CA that only agent
sessions trust**, reads the request line and headers, decides, and opens its own verified TLS connection upstream
(real system roots, no downgrade). This is the only way to tell `GET /repos/a/b/issues` from `POST /repos/a/b/issues`.

The CA:
- **made fresh at each start of the computer**, key in the egress's memory only, never on disk, never in a backup;
- **name-constrained** (X.509 Name Constraints, `permittedSubtrees` of exactly the chosen hosts), so even a stolen key
  can't sign for a bank or any host not on the list;
- valid for at most 7 days;
- trusted only by agent sessions, through their environment: `SSL_CERT_FILE` and `CURL_CA_BUNDLE` pointing at
  `/run/labib-net/bundle.pem` (the system bundle plus the Labib CA; §11 says why not `/run/labib/net`), `NODE_EXTRA_CA_CERTS`, `REQUESTS_CA_BUNDLE`,
  `GIT_SSL_CAINFO`, `PIP_CERT`, `CARGO_HTTP_CAINFO`, `DENO_CERT`, `AWS_CA_BUNDLE`. **Never** added to
  `/etc/ssl/certs`, never to Chromium's NSS store, never on the person's own computer.

The first list, each rule a method and path pattern with its `OutwardAction` (verb and object from `action.ts`):

| Service and host | Held requests (examples) | Passes at once |
|---|---|---|
| GitHub, `api.github.com` | `POST`, `PATCH`, `PUT`, `DELETE` on `/repos/...` (issues, comments, pulls, merges, releases, contents), `POST /graphql` whose operation is a `mutation` | every `GET`; GraphQL queries |
| GitHub git over HTTPS, `github.com` | `POST /<owner>/<repo>.git/git-receive-pack` (push, `to` = `owner/repo`) | `git-upload-pack` (clone, fetch, pull) |
| Gmail, `gmail.googleapis.com` | `POST .../messages/send`, `.../drafts/send`, `.../messages/{id}/trash`, `DELETE` | reads, labels, drafts.create |
| Outlook and Teams, `graph.microsoft.com` | `POST /me/sendMail`, `.../messages/{id}/send`, `.../reply`, `.../forward`, `POST /chats/{id}/messages`, `/teams/.../messages`, `DELETE` | reads |
| Slack, `slack.com` | `/api/chat.postMessage`, `chat.update`, `chat.delete`, `files.upload`, `files.completeUploadExternal` | `conversations.*`, `users.*`, history reads |
| Discord, `discord.com` | `POST /api/v*/channels/{id}/messages`, `POST /api/webhooks/...`, `DELETE` | reads |
| Telegram, `api.telegram.org` | `/bot<token>/send*`, `forwardMessage`, `copyMessage`, `deleteMessage`, `editMessage*` | `getUpdates`, `getMe`, `getChat` |
| Stripe, `api.stripe.com` | `POST /v1/charges`, `/v1/payment_intents` and `/confirm`, `/v1/refunds`, `/v1/payouts`, `/v1/transfers`, `DELETE` | every `GET` |
| X, `api.x.com` and `api.twitter.com` | `POST /2/tweets`, `DELETE /2/tweets/{id}`, `POST /2/dm_conversations/...` | reads |
| WhatsApp Cloud and Facebook, `graph.facebook.com` | `POST /{id}/messages`, `/{id}/feed`, `DELETE` | reads |

Rules live as data in `@labib/outward` (`src/net.ts`, exported as JSON for the Rust egress), next to the tool-name and
command rules, so one package says what "outward" means everywhere. A rule declares which path parts are safe to show (a
repository's `owner/repo`), and everything else in the path is never shown. Telegram's path holds the bot's token, so
its rules show nothing from the path.

Limits, honestly:
- **A program that doesn't use the environment's roots** (a pinned certificate, a compiled-in root store such as Rust's
  `webpki-roots`, Java's own store) refuses Labib's certificate and fails to reach that host. The egress notices the
  client's `unknown_ca` alert, tells the core, and for that session and host falls back to level 1: the whole connection
  waits the countdown. The program's next try works, and is held whole. Phase 0 measures which of the agents' usual
  tools trust the environment (curl, git, gh, Node, Python requests and httpx, Go, Rust reqwest with native roots and with
  webpki roots, Bun, Deno).
- **GraphQL** says read or write in its body. Telling a GitHub mutation from a query needs the first bytes of the body.
  The design reads at most the first 4 KB in memory, takes only the operation keyword, and drops the rest at once.
  Without that, every `gh` call that writes through GraphQL passes unheld. This needs the owner's yes (open question 3).
- A service not on the list passes as it is today. An unknown site's `POST` is not held. The list grows by data, not
  code.
- Within a held request, the egress doesn't read the body to label it. The card says "GitHub · create issue
  (owner/repo)", never the issue's text.

### 3.3 Level 3: hold a whole destination on the person's request

For a service the list doesn't know, the person can add a host from the card or settings: "always wait before this bot
reaches `api.example.com`". It is a level-1 rule for that bot only. It covers in-house tools the list can never know.

### 3.4 What is never held and never looked inside

These pass as plain tunnels before any rule is read. The egress sees only the name, as any network would:
- **Labib's own services**: `*.labib.bot` (`run`, `relay`, computers), CranL's endpoints, anything the core itself opens.
  The core runs as `labib-core` and is never redirected in the first place.
- **Model providers the engines talk to**: `api.anthropic.com`, `claude.ai`, `console.anthropic.com`, `api.openai.com`,
  `chatgpt.com`, `auth.openai.com`, `generativelanguage.googleapis.com`, `api.x.ai`, Cursor's and Copilot's API hosts.
  Holding these would stop the agents thinking, and looking inside them would expose the person's whole conversation.
- **Package registries and system mirrors**: npm, PyPI, crates.io, Go proxy, Debian. Never outward.
- **The person's browser and terminals**, by construction: they never carry a session gid, never trust the Labib CA, and
  on the desktop Labib never touches system proxy settings or trust stores.

The never-touch list is checked first and can't be overridden by a level-2 or level-3 rule. A test pins it (§7).

## 4. The same countdown with Undo

### 4.1 Egress to core

`/run/labib/egress.sock`, one JSON object per line, the same shape as the VM door's messages:

```
egress → core  {"op":"hold","id":"h1","gid":"labib-n07","kind":"send","action":{"app":"Gmail","verb":"send","object":"email"},"rule":"gmail.send","level":2}
core   → egress {"op":"go","id":"h1"} | {"op":"refuse","id":"h1","outcome":"undone"|"stopped"|"unattributed"}
egress → core  {"op":"result","id":"h1","ok":true|false}        after it forwarded (status < 400, or the connection opened)
egress → core  {"op":"gone","id":"h1"}                          the program hung up during the countdown
egress → core  {"op":"fallback","gid":"labib-n07","host":"api.github.com"}   a program refused the Labib CA
```

The core resolves the gid lease to `{threadId, botId}` and calls the existing gate:

```ts
gate.holdAs(who, actionSpec(kind, action, `net: ${rule}`), () => egressResult(id), notRun)
```

so `outward.pending` and `outward.settled` go to the windows and the phone with no new event. Two small additions:
- `OutwardHold.via?: 'tool' | 'command' | 'web' | 'network'` (optional, so older phones ignore it). The card can say
  "held at the network" in small print.
- `OutwardGate.cancel(id, by)`: the program hung up during the countdown. It settles `stopped` with
  `by: 'program'`, because nothing was sent.

A gid with no live lease (the core restarted and lost its table) is refused (`unattributed`): there is no chat to show
the card in, and an unseen hold would be an unseen send.

**No double countdown.** Claude Code and OpenCode commands already wait at the command level. When the core lets such a
command go, it gives the egress a one-shot ticket `{gid, host, rule, until: now + 60 s}`, and the first matching request
from that session passes without a second card. This lets the network hold cover **every** agent session, held engines
included, which closes the `python send.py` gap the command rules admit to (open question 1).

### 4.2 What the program experiences

Nothing leaves before the countdown ends. That is the whole guarantee, and it holds at both levels because the egress
doesn't open the upstream connection until `go`.

| | Level 1 (whole connection) | Level 2 (one request) |
|---|---|---|
| During the countdown | the egress has accepted the TCP connection and read the ClientHello (or the `CONNECT` line), and connects nowhere. The program waits in its handshake | the egress has read the request head and stops reading the body (TCP backpressure, nothing buffered). Other requests on the same HTTP/2 connection carry on |
| Goes | connects upstream to addresses it resolved for that name, replays the ClientHello, splices | opens the upstream request, sends the head, streams the body |
| Undo | explicit proxy: `HTTP/1.1 403` with the text below, then close. Transparent: TCP reset. The program sees "connection reset" | a real HTTP answer: `403`, header `Labib-Outward: undone`, JSON `{"error":{"code":"labib_undo","message":"<notRunText>"}}`. The agent reads it in its tool output and knows not to retry |
| Turn stopped | as Undo, with the `stopped` text | as Undo, `Labib-Outward: stopped` |
| Program gives up first (its own timeout) | the hold is cancelled, nothing was sent; a retry starts a new card | same |

The 403 body reuses `notRunText` so the agent is told the same words it gets at the tool level: "Not done: the person
pressed Undo during the countdown, so Gmail · send email did not run (send). Don't try it again unless they ask you to."
403 is chosen because HTTP clients and SDKs retry 5xx and 429 on their own, and don't retry 403.

**Retries after Undo.** A program that sees a reset often tries again. After an Undo, the same session, host and rule
are refused at once for 60 s (as the door keeps a refusal for 30 s), and the settled card counts the tries ("tried again
twice") instead of raising new cards.

**Timeouts.** The countdown is at most 30 s. curl, git, Go's client and Python's requests have no default timeout; Node's
undici waits 300 s for headers. Some SDKs time out at 10 to 30 s. A program that gives up loses nothing and sends nothing,
which is the safe direction.

After `go`, Undo can't recall anything, exactly as at the tool level.

## 5. Privacy and secrets

- The egress runs as `labib-net`: no capabilities, no read access to `/data/core`, the agents' homes or the workspace.
- At level 1 it sees what any network sees: addresses, ports and names.
- At level 2 it sees headers and bodies **in memory only**, for the chosen hosts only, because the agent's TLS ends
  there. It reads the method, the path and the host; for GraphQL, the operation keyword in the first 4 KB (if the owner
  agrees). It never writes a header, a body, a query string or an unsafe path part anywhere: not to logs, not to disk,
  not to the core. The card's words come from the rule's fixed label and its declared safe parts.
- The egress's log has, per connection: time, gid, rule id or `pass`, level, outcome and duration. No names of passing
  hosts beyond the rule's own (so the log isn't a browsing history), no paths, no tokens.
- The CA key lives in the egress's memory only and dies with it; the CA can only sign for the listed hosts.
- A test sends a canary string in a body and in an `Authorization` header through every path, then searches every log,
  `/data`, `/run` and the core's events for it. It must be absent (§7).
- The person's browser, terminals and Labib's own traffic never reach the egress at all.
- `docs/legal` needs one paragraph in the privacy policy: Labib's software on the person's own computer reads the method
  and address of agents' requests to the listed services to hold sending, paying, posting and deleting; nothing of it
  leaves that computer or is kept.

## 6. Cost, performance and failure

### 6.1 Cost and performance on host1

- One static Rust binary in the image (estimated 5 to 8 MB with rustls and an HTTP/2 library), one process per running
  computer, no new container. Idle memory is expected at 5 to 10 MB, the size of `labib-sleeper` plus TLS. host1 runs one
  computer at a time and the watchdog's floor is 800 MB free, so this is noise.
- Pass-through traffic takes one more hop inside the sandbox: an accept, a peek at the first packet, a connect, and a
  copy loop. gVisor's loopback stays inside its own netstack, so the extra cost is CPU copies, not host networking.
  Expected: well under a millisecond per connection and a modest throughput cost on large downloads. **Measured in
  phase 0**, with budgets: `npm install` of a fixed lockfile at most 10% slower, a 500 MB download at most 15% slower,
  egress memory under 50 MB at 200 open connections.
- Level 2 costs one extra TLS handshake per connection to a chosen host. Agents' API calls are small, so this matters
  little.
- The backend and CranL do nothing new: the hold lives entirely inside the computer.

### 6.2 Failure modes: Labib down never means agents' traffic open

| What fails | What happens | Why that is the safe side |
|---|---|---|
| `labib-egress` crashes or is killed | session gids' TCP is still redirected to a closed port, so every connection is refused. As built, the egress is restarted within a second by its own loop in `labib-computer` (which runs as `labib-net`, so nothing stays root), not by the core; the core's "Your agents' internet is paused while Labib's network check restarts" message is not built yet | fail closed |
| The core is down, or its link to the egress is lost | the egress refuses every connection or request that matches a hold rule at once ("Labib isn't answering, so this wasn't sent") and passes the rest; it reconnects each second. A core that is up but gives no answer is waited for 45 s (the countdown is at most 30 s), then refused the same way | outward acts never go unseen; ordinary browsing and installs carry on |
| The core restarted and lost the leases | unattributed gids' held requests are refused until their processes end | no card nowhere means no send |
| The rules were never written (old hostd without `NET_ADMIN`/`NET_RAW`, a runtime without `--net-raw`, `runc` host, start failed) | `labib-computer start` writes `/run/labib/net-ready` only after a self-test: a process in each of the 64 session gids connects to a canary address and must arrive at the egress with its own group, its DNS must reach the egress's resolver and other UDP must be refused, and the person's and the core's own programs must not arrive. Without it, the core marks the network hold off for this computer and the Full-access warning stays as it is today | honest: the app says what isn't held |
| The gid pool (64) is used up | the core refuses to start a new agent session with a clear error | fail closed |
| A program refuses the Labib CA | that host falls back to level 1 for that session (§3.2) | still held, just coarser |
| Nobody's window or phone is open | the countdown runs and the action goes at the end, as at the tool level | same rule everywhere: no window has to be open |
| The egress has a bug that passes everything | caught by the start self-test (a held canary rule must hold) and the CI end-to-end suite | |
| A process outlives its session | its lease stays while it lives; the card goes to the chat that started it | |

### 6.3 What remains open, said plainly

The network hold catches agents doing what they were asked and the plain ways around the command rules. It is not a
wall against an agent set on getting around it:
- **The shared screen.** Agents' processes have `DISPLAY` and the session bus. An agent can type into the person's
  terminal or click in Chromium, whose traffic is (rightly) never held. Phase 6 moves agents to their own uid without X
  access, leaving computer use to the core, and adds a tool-level hold on computer-use clicks (reusing `clickSpec` with
  the clicked element's accessibility name).
- An unknown site's write passes, a service off the list passes, and an agent's own relay server passes. A strict mode
  ("ask the first time a bot reaches a new site", like the VM door) is possible later (open question 4).
- A connection held at level 1 lets everything after its first message through.
- On the person's own computer, engines outside the VM stay unheld until option (a) or (b) of §2.2.
- CranL sandboxes (`COMPUTE_PROVIDER=cranl`): whether they allow `NET_ADMIN` and iptables inside is a question for CranL.
  If not, the warning stays there.

## 7. How it is tested end to end

1. **Rules (TypeScript, `@labib/outward`).** Method and path to kind and label for each service; the never-touch list
   always wins; unsafe path parts never reach a label (a Telegram token in the path); Arabic labels through `actionLabel`.
2. **Egress units (Rust).** ClientHello and SNI parser under `cargo fuzz`; HTTP/1.1 and HTTP/2 heads; GraphQL keyword
   reader with a 4 KB cap; the state machine (hold, go, undone, stopped, gone, timeout, core silent) against a fake
   core; the CA's name constraints (a certificate for a host off the list must fail to verify).
3. **Integration in CI, no gVisor.** `unshare -rn` gives a network namespace where iptables-legacy works without root on
   the runner. Local upstreams with a test CA: an SMTP sink, a fake GitHub (API and `git-receive-pack`), a fake Gmail.
   Each case checks the core's `outward.pending` through a real `GatewayClient`, then:
   - Undo: the sink received nothing; curl shows the 403 body; `git push` fails with the Labib message;
   - go: exactly one delivery;
   - `GET` and `git-upload-pack` pass with no card;
   - a process with gid `labib` (the person's terminal) and one as `labib-core` are never redirected;
   - the egress killed: connections refused; the core stopped: held requests refused, others pass;
   - the canary body and token appear in no log, file or event;
   - a Claude Code command held at command level, then let go, makes no second card (the ticket).
4. **Docker end to end, opt-in** (`LABIB_HEADLESS_DOCKER=1 LABIB_NET_HOLD=1`, with `--runtime=runsc` where present):
   the real image and headless core, an agent session running a fixed script (git push over HTTPS, a Python SMTP send, a
   `gh`-style POST, an `npm install`), the same checks as step 3.
5. **Performance bench** (`labib/vmd/bench/egress.sh` or `scripts/net-hold-bench.mjs`): the budgets of §6.1, with and
   without the hold, under `runsc`, on a scratch machine.
6. **On host1, only after the owner's yes:** one computer, the owner's, through a short scenario list in the style of
   DEV-PLAN §3 (send a Gmail with Undo, let one go, git push, an `npm install`, kill the egress and watch the card), then
   deleted.

## 8. Phases, effort and what each needs from the owner

| Phase | What | Effort | Needs the owner's yes |
|---|---|---|---|
| 0. Spike | On a scratch Linux VM with KVM (the owner's machine, or a throwaway VPS), never host1: `runsc` with a container that has `NET_ADMIN`; check uid/gid owner match, REDIRECT, `SO_ORIGINAL_DST`, UDP drop, IPv6; the CA trust matrix of the agents' tools; first throughput numbers. Output: a short go or no-go note, and REDIRECT or explicit-proxy | 2 to 3 days | none (a throwaway VPS, if used, is a small spend) |
| 1. Rules and protocol | `labib/packages/outward/src/net.ts` and its JSON; `OutwardHold.via`; `OutwardGate.cancel`; the gid pool and leases in `apps/headless` (`agentUser.ts` takes the session's gid from the spawn's env); the egress socket server in the headless core; the ticket for already-held commands; tests | 3 to 4 days | none (code on a branch, merged as usual) |
| 2. Level 1 on the cloud computer (**built**, §10) | `labib-egress` crate in `labib/vmd/crates/`, sharing the door's host reader and resolver; transparent and explicit proxy; DNS resolver that strips HTTPS/SVCB; never-touch list; destination holds; Undo as 403 or reset; refusal kept 60 s; health and self-test; image: `iptables-legacy`, user `labib-net`, the binary, rules and `net-ready` in `labib-computer start`; hostd: `NET_ADMIN` and `NET_RAW` only under gVisor; the Full-access note says what the network now holds | 1 to 1.5 weeks | **gVisor on host1** with the `runsc-net` runtime (README "gVisor", already required before testers); **hostd change** (`NET_ADMIN`/`NET_RAW` under gVisor); **image change** and rebuilding the owner's computer |
| 3. Level 2 for chosen hosts | the ephemeral name-constrained CA; HTTP/1.1 and HTTP/2 termination; the first service list; synthetic 403; fallback on CA refusal; canary test; privacy-policy paragraph | 1 to 1.5 weeks | **the CA itself** (Labib reading method and path of agents' requests to listed services), **the list**, **the GraphQL body peek**, **the policy text** |
| 4. The local VM's door | `labib-vmd` uses the same crate: `door.hold` and `door.release`; the app turns them into gate holds. Comes after phase 7.2 and 7.3 wire the VM into the desktop app | 3 to 5 days | none beyond the VM wiring already planned |
| 5. Engines on the person's own computer (optional) | option (a) of §2.2 on Linux and macOS; Windows keeps the warning | about 2 weeks | **whether to do (a) at all**, or wait for (b) |
| 6. Hardening | agents on their own uid, separate from the screen's, without X access; tool-level hold for computer-use clicks; an optional strict mode for new sites | 1 week | **image change** (ownership of `/data/home` moves to the new user, done once at rebuild) |

Phases 0 to 3, the cloud computer, come to about 4 to 5 weeks; with 4 and 6, 5 to 7. Phase 0 decides whether to
continue. Nothing here changes the backend, the relay or CranL.

## 9. Open questions, each with a recommendation

1. **Should the network hold also cover Claude Code and OpenCode sessions, which are held at the command level?**
   Recommendation: yes, every agent session, with the one-shot ticket so an already-held command makes no second card.
   It closes the script gap at no cost to the person.
2. **Where does a card go when the chat that started a background process is gone?** Recommendation: the lease keeps the
   original `threadId` while the process lives; if the thread was deleted, the bot's newest thread. The protocol stays
   as it is.
3. **May the egress read the first 4 KB of a GitHub GraphQL body, in memory, to tell a mutation from a query?**
   Recommendation: yes. Without it, `gh`'s GraphQL writes go unheld, and the bytes are never stored or shown.
4. **Hold writes to sites that aren't on the list?** Recommendation: no for now. A card on every unknown `POST` is noise
   the person will learn to ignore. Revisit as an opt-in strict mode in phase 6.
5. **SSH to git hosts?** Recommendation: rewrite `git@` remotes to HTTPS for session gids so pushes are told from
   fetches, and hold what is left of port 22 to known git hosts as a whole connection.
6. **Run the network hold on host1 without gVisor during development?** Recommendation: no. `NET_ADMIN` under `runc`
   exposes host1's kernel; test locally until gVisor is on host1, as the owner's decision says.
7. **Once a computer has the network hold, does the Full-access warning go?** Recommendation: it stays, softer: "Labib
   holds sending, posting, paying and deleting on the services it knows; other sites and scripts run straight away."
   Saying less would overstate the hold.
8. **What does Undo answer?** Recommendation: `403` with `Labib-Outward: undone` and the `notRunText` words, because
   clients don't retry 403 on their own and the agent reads the reason.
9. **A CA made fresh at every start, or one kept per computer?** Recommendation: fresh, name-constrained, at most 7 days,
   key in memory only. Nothing to protect at rest, nothing in backups, and agents restart with the computer anyway.
10. **On the desktop: jail (option a) or engines in the VM (option b)?** Recommendation: neither yet. Keep the warning on
    the desktop, ship the cloud first, and decide when phase 7 wires the VM in. The VM is the cleaner end state.

## 10. Files this would touch (for whoever builds it)

- `labib/packages/outward/src/net.ts` (new), `src/index.ts` (`via`, `cancel`), `src/engines.ts` (what the network holds)
- `packages/protocol/src/wire.ts` (`OutwardHoldSchema.via`, optional)
- `apps/headless/src/agentUser.ts`, `deps.ts` (gid pool, leases, egress socket)
- `labib/vmd/crates/labib-egress/` (new), `crates/labib-vm/src/door.rs` (shared host reader and rule engine)
- `labib/images/computer/{Dockerfile,setup.sh,labib-computer}` (iptables-legacy, `labib-net`, rules, self-test)
- `labib/hostd/src/hostd.ts` (`NET_ADMIN` with `runsc` only), `labib/hostd/README.md` ("Isolation")
- `labib/packages/ui/src/notices/FullAccessNote.tsx`, the phone's `teamStrings.ts` (the softer line)
- `docs/legal/` (privacy paragraph), `docs/UPSTREAM.md` (any AppuBot file touched: `wire.ts`)

## 10. Phase 2 as built (2026-12-04, `Azizahmed/nh-egress`)

What exists, and where it differs from the sections above.

- **Crates.** `labib/vmd/crates/labib-netrules` holds what both the egress and the local VM's door read, with no I/O:
  the strict host reader (the door now uses it), the rules from `net-rules.json` (built in, with a `--rules` file to
  override), and the readers for a TLS ClientHello, an HTTP request head with its body framing, and a DNS message.
  `labib/vmd/crates/labib-egress` is the egress: tokio, two worker threads, no thread per connection (5 MB idle, about
  10 MB at 200 open connections in the integration test). `cargo fuzz` targets for the three readers are in
  `labib-netrules/fuzz`.
- **Ports.** 64 session ports from 3200, each transparent (REDIRECT, `SO_ORIGINAL_DST` for IPv4 and IPv6) and explicit
  (`CONNECT`, or an absolute-form plain HTTP request) on the same port; the resolver on 127.0.0.1:5353 and [::1]:5353;
  health on 127.0.0.1:3199 (`{ok, core, open, holding, sessions, rules}`); the core at `/run/labib/egress.sock`.
- **What is held at Level 1.** A destination rule (SMTP submission ports, webhook hosts) is held before a byte goes
  out: the TLS name (SNI) or the HTTP `Host` says where, the resolver's book names a connection that says nothing. One
  addition to §3: plain HTTP to a listed service is readable without any certificate, so the egress applies that
  service's **request** rules to it (method and path) and handles one request per connection there (`Connection:
  close`, exact body framing), so a held request can't be followed by an unseen one on the same connection. HTTPS to a
  listed service passes at Level 1 until phase 3.
- **Undo and refusals.** Plain HTTP gets a 403 with `Labib-Outward: undone` (or `stopped`, `unanswered`,
  `unattributed`) and a JSON body in the person's words; SMTP gets a 554 line; TLS gets a reset. A refusal for the same
  group, host and rule is repeated at once for 60 s. A connection to a held rule whose core link is down is refused at
  once.
- **Handshake abort as refusal.** Phase 2 terminates no TLS, so the rule "any handshake abort after Labib's certificate
  counts as a refusal" (spike, finding 5) exists only as the classifier phase 3 will use (`tls::after_certificate`).
- **DNS.** `HTTPS` and `SVCB` questions get an empty answer; an upstream answer carrying either is refused. A session's
  Client Hello with ECH anyway (a hard-coded configuration) is read by its outer name, as §3.1 accepts. The canary name `canary.labib-egress.invalid` and the
  canary addresses 192.0.2.1:9 and [2001:db8::1]:9 are answered by the egress itself, for the self-test.
- **Never touched.** The person's own and the core's traffic is never redirected (the rules match session gids only).
  A session's connection to a never-touch destination is spliced at once, whatever other rule would match, through
  the transparent and the explicit proxy alike, and counted only in the per-minute summary.
- **Start.** `labib-computer start` (and `labib-computer net` on its own) writes the rules, starts the egress as
  `labib-net`, runs the 64-group self-test plus the person and the core, and only then writes `net-ready`. The image
  pins the session groups to gids 3000 to 3063. After host1 (2026-12-04): gVisor loses about 1 to 4% of REDIRECTed
  connects made at the same moment (the SYN never reaches the egress; a fresh socket gets through), so the probes run
  8 at a time and each tries up to 3 times (`probe --tries`); a wrong answer is never retried, and every one of the 64
  groups must still pass. A failed test leaves the egress running and starts `labib-computer netcheck`, which reruns
  it after 15 s, then twice as long each time up to 15 min (about an hour in all; `LABIB_NET_RETRY_DELAYS`), and
  writes `net-ready` on the first pass. The core watches `net-ready` (every 5 s, `LABIB_NET_READY`) and opens its
  egress socket when it appears; sessions created before that are not held, and `outward.list` says `netHold` only
  once the socket is open.
- **IPv6.** The egress checks for an IPv6 route at start and every minute. Without one, a session's AAAA questions
  get an empty answer and nothing is dialled over IPv6, so dual-stack names connect over IPv4 (host1 reset about half
  of them before). A name's A and AAAA answers are kept side by side in the book (an AAAA answer used to replace the
  A one), and the egress tries the name's other addresses when the first refuses.
- **Copy path.** Each direction copies through a 256 KB buffer (32 KB before): under gVisor each read and write is a
  trap, and 32 KB held a 1-vCPU download to about half of the person's speed on host1. `splice(2)` was tried and was
  slower under systrap. `labib-egress/it/gvisor.sh` measures both findings under rootless gVisor (self-test and bench).
- **Not built in phase 2** (core side, next): the "internet paused" message while the egress restarts, the retry count
  on a settled card, the core restarting the egress (the start script's loop does it), and the phone and window
  showing which requests passed.
- **Tests.** Rust unit tests (state machine against a fake core, rules against `test/net-cases.json` from the
  TypeScript rules), `labib-egress/it/run.sh` (127 checks with level 2, in a user + network namespace with the real rules, the real
  core gate and the start script; no root), and the hostd tests for the capabilities. Not run here: the image under
  Docker with `runsc-net` (§7 step 4), which needs root to register the runtime; the commands are in the hostd README
  ("gVisor") and `network-hold-phase2.md`.

## 11. Phase 3 as built (2026-12-04, `Azizahmed/nh-level2`)

What exists, and where it differs from §3.2, §5 and §9. Results and the owner's commands are in
`network-hold-phase3.md`.

- **The CA** (`labib-egress/src/ca.rs`, `rcgen`). ECDSA P-256, made at each start of the egress, key in its memory
  only. `basicConstraints` CA with path length 0; name constraints permit exactly the listed service hosts (12 today,
  from `net-rules.json`'s services, never-touch hosts left out) and **exclude every IPv4 and IPv6 address**, so it can't
  sign for an address either. Valid from an hour back (clock skew) for `--ca-days` (default and most 7). One leaf key per
  start; a leaf per host, made on first use and kept. The egress **exits an hour before its CA ends**, and the start
  script's loop starts it again with a new one (the folder is rewritten; sessions started after that read the new one).
- **Where its public half lives.** `/run/labib-net/ca.pem` and `bundle.pem` (the system bundle plus the CA), 0644,
  written by the egress as `labib-net` (temporary file, then rename). Not `/run/labib/net`: `/run/labib` belongs to the
  agents' own user `labib`, which could swap a file the egress wrote. The start script makes the folder, empties it at
  each start and stop. No file there ever holds a key (unit and integration tests check).
- **Trust.** The core gives each agent session `SSL_CERT_FILE`, `CURL_CA_BUNDLE`, `REQUESTS_CA_BUNDLE`,
  `GIT_SSL_CAINFO`, `PIP_CERT`, `CARGO_HTTP_CAINFO`, `DENO_CERT`, `AWS_CA_BUNDLE` (the bundle) and
  `NODE_EXTRA_CA_CERTS` (the CA alone), only while `bundle.pem` exists (`netTrust`, `LABIB_NET_CA_DIR`). Nothing
  system-wide, not Chromium, not the person's terminals.
- **git.** `git@github.com:` and `ssh://git@github.com/` become `https://github.com/` for sessions, through
  `GIT_CONFIG_COUNT` after any count already set, given only where level 2 is on (without it, an HTTPS push would
  pass). **GitHub only**, not GitLab and Bitbucket as §9.5 said: their HTTPS has no level 2 rules, so rewriting them
  would turn a held SSH push into an unheld one. What still goes to port 22 of `github.com`, `gitlab.com` or
  `bitbucket.org` (`git.ssh`), or to their SSH-over-443 hosts (`git.ssh-alt`), waits whole as "Git over SSH · send
  request (host)".
- **What is terminated.** A session's TLS whose name (SNI, or for a connection without one, the resolver's book) is a
  listed service host, on any port. `CONNECT` to such a host opens the tunnel first and decides on what comes through:
  TLS is terminated, plain HTTP gets the request rules (closing phase 2's gap of plain HTTP inside `CONNECT`), and a TLS
  name other than the tunnel's is reset. One connection serves one service: a request whose authority isn't the
  certificate's name gets `421`. `CONNECT` and `Upgrade` (WebSockets) inside get `501`. HTTP/2 with up to 128 streams
  (a held write waits on its own stream while reads on the same connection carry on), or HTTP/1.1.
- **Deciding.** Method and path by the rules; GraphQL (`github.graphql`) by the operation word in at most the first
  4096 bytes of the body (`labib-netrules/src/graphql.rs`, the same answers as `net.ts` on the shared cases), read in
  memory and sent on whole. `git push`'s empty probe (`POST …/git-receive-pack` with the 4-byte body `0000`) passes;
  the real pack waits. A held request's body is read only to send it on after "go".
- **Upstream.** Its own TLS, verified against the system's roots (`--system-roots`), with ALPN to match the program's.
  An upstream that can't prove its name gets the program a `502`; nothing is downgraded. `--upstream-roots` adds a file
  of roots, for tests only.
- **Undo.** A `403` with `Labib-Outward: undone` (or `stopped`, `unanswered`) and the `notRunText` words, as in phase 2;
  HTTP/1.1 also closes the connection. The refusal is repeated at once for 60 s, as in phase 2.
- **A program hanging up while it waits** sends nothing: HTTP/2 drops the stream; for HTTP/1.1, which isn't read while
  a request waits, the egress watches the socket's TCP state. The core is told `gone` either way.
- **Fallback.** A program that refuses the certificate, by an alert, a reset or a close during the handshake, **or by
  finishing the handshake and hanging up within 5 s without a single request** (curl, git and other OpenSSL programs
  check the certificate only after the handshake, which the spike's classifier didn't foresee), puts that session and
  host on level 1 for an hour after its last use: the next connection waits whole as "<Service> · send request", then is
  spliced as sent. The core is told `{"op":"fallback","gid","host"}`; the log line has the group and the service id
  only.
- **Logs.** As phase 2: time, group, rule id, level, outcome and duration per held request; no host, path, header or
  body. The canary (a token in `Authorization` and a body, through plain HTTP, SMTP and level 2 over HTTP/1.1 and
  HTTP/2, and a commit message pushed through it) is in no log, card, core output, session environment or certificate
  file (integration test).
- **Level 2 off** when the system bundle can't be read, the roots are empty, or the folder can't be written: the egress
  keeps phase 2's behaviour (HTTPS to services passes), says so in its log and its health (`"level2": false`), and the
  core gives sessions no trust and no git rewrite. The start script's last line says which.
- **Not built:** WebSockets inside level 2, HTTP/3 (UDP stays refused), the window's and phone's words for a fallback,
  and level 2 in the local VM's door (phase 4).
