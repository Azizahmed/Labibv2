# Share links («الصفحات المشتركة»)

A page a bot showed in the chat (`show_page`), published as a link anyone can open in a browser, without Labib and
without signing in. Part of what a subscriber gets: only a Labib cloud computer serves them (the owner's decision,
2026-12-06). A desktop without a cloud computer answers `unavailable`; there is no relay path.

## The link

`https://<computer id>.c.labib.bot/p/<key>`: the cloud computer's own public address (`CloudDeps.publicUrl`, from the
backend's bootstrap), then `/p/` and a key of 32 random bytes as base64url (256 bits, exactly 43 characters,
`SHARE_KEY_RE` in `packages/protocol/src/wire.ts`). The key is the only secret: whoever has the link opens the page.

The page stays on the computer (PLAN: the computer holds the data; the backend never stores pages):
`<dataDir>/labib-shares/` (0700) holds `shares.json` and a copy of each shared page (`pages/<id>.html`), both 0600, the
core's user only. A revoke or an expiry deletes the copy. A shared page is listed in Pages from then on, a visual answer
too (`FilesService.setInPages`); the person may take it out, and the link stays in Settings › Shared pages.

## Who may do what (decided in the core, `@labib/share` host)

| Caller | May |
|---|---|
| A bot (`agent.share.create`) | share a page shown in **the chat it asks from** (the page's file belongs to that thread, of the calling bot, and a `page` part of its bot messages carries it), and only after the person taps **Share** on the card the core shows there. A page from another of its chats, an uploaded HTML file or another bot's page is `not_found`. The same page again returns its existing link without a new card. |
| A bot (`agent.share.list`, `agent.share.revoke`) | its own links only; another bot's link is `not_found` |
| The person (`shares.list`, `shares.revoke`; owner and full devices) | every link; a team member's phone, those of their own bots |
| A limited device | nothing (`LIMITED_ALLOWED` leaves `shares.*` out) |

The card says who shares what (the page's title, when it was shown in this chat, and how it begins: its first heading,
else its title or first words), that anyone with the link can open it without signing in, until when, and that it can be
revoked in Settings › Shared pages. Only the person whose bot it is may answer it, in every approval mode: the
computer's owner, or a full-access device of the bot's team member (a bot without a member: the owner's own full
devices). A limited device, another member's device, or an answer with no device behind it (Telegram, a chat channel)
is refused with `share_answer_forbidden` and the card stays open (`OpenHooks.allow` in `AgentBridgeService.open`;
`chat.answer` passes who answered). Who allowed it goes in the audit.

The refusals a person can meet carry their own codes, which the window says through `t()` in English and Arabic
(@labib/ui serverWords `labib.server.error.<code>`, the same words as `SHARE_ERRORS`): `share_forbidden` (a limited
device asked for the links), `share_not_found` (a link that is gone), `share_answer_forbidden`. The ones a bot reads
(its tool's answer) stay English.

## Limits (one place: `SHARE_LIMITS` in wire.ts; the owner's values, 2026-12-06)

| | |
|---|---|
| Expiry | 30 days by default; a bot may ask for 1 to 90 |
| Live links per computer | 50 |
| Page size | 2 MB (its pictures built in) |
| Views | 60 per minute per visitor address, 600 per minute per computer (429 past them). The visitor's limit is checked first; only a request within it and with a well-formed key counts against the computer's, so one address can't use up everyone's |

## The public route

`GET`/`HEAD /p/<key>` on the computer's gateway port, answered by the share host on the gateway's edge (apps/headless
`start.ts`) before the gateway's own rules. The route decides on the path exactly as sent (never resolved): anything
else under `/p`, `/p/../control/status` and encoded forms included, is a 404 of its own; any path outside it is not this
route's, so it opens nothing else of the computer. Other methods are 405.

The visitor's address is the one host1's nginx saw: nginx replaces `X-Forwarded-For` with `$remote_addr` and clears
`CF-Connecting-IP`, and the computer reads `X-Forwarded-For` alone, its last entry (gateway.ts `forwardedAddress`; the
same for pairing tries and channel sockets).

Every answer carries:

- `content-security-policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; worker-src 'none'; manifest-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'; sandbox allow-scripts allow-popups`
  (an opaque origin: no cookie, storage or same-origin request to the computer; nothing fetched from anywhere; a tab
  the page opens stays in the sandbox). What it can't stop: the page's own script may navigate it (or a tab it opens)
  to another site and carry what is on the page, or what the visitor types, in that address. Serving shared pages from
  a domain of their own, apart from the computer's, would be the stronger isolation (a follow-up for the owner);
- `x-robots-tag: noindex, nofollow, noarchive, nosnippet`, `referrer-policy: no-referrer`, `cache-control: no-store`,
  `x-content-type-options: nosniff`, `x-frame-options: DENY`, COOP and CORP `same-origin`, a Permissions-Policy that
  allows nothing.

The page gets the chat's theme variables (light or dark by the visitor's system), a robots meta, and a small
«صُنع بلبيب» / "Made with Labib" footer in the language the person used when they allowed it, linking to the Labib site
(the owner's decision, 2026-12-06). The chat's own view of the same page (`/pages/:id`) has no footer.

An unknown, expired or revoked key answers the same 404 page, in Arabic and English.

## A sleeping computer

nginx on the host sends a request the computer doesn't answer to `labib-hostd`'s `/knock` (`X-Labib-Path`).
`wakesFor` wakes a computer in idle sleep for `/p/` followed by exactly 43 base64url characters (as for `/secure`,
`/telegram/` and `/hooks/`), and for `/p` paths the knock answers a small bilingual HTML page instead of JSON: "This page
is waking up" with a 5-second refresh while it wakes, "not available right now" otherwise. Visitors don't count as
activity in the heartbeat, so the backend's idle sweep puts the computer back to sleep as usual.

The key is the whole secret, so it is written to no log on the host: nginx's `location ^~ /p/` has `access_log off` and
`error_log /dev/null` (the error log would name it whenever the computer sleeps), the knock location turns its access
log off for `/p/`, and labib-hostd logs a wake for a shared page as `/p/…` (`loggedPath`).

## Audit

`<dataDir>/labib-shares/audit.jsonl` (0600): one line for every share, refusal, unanswered card, revoke and expiry, with
the share and page ids, the bot, the chat, sizes and times. Never the key, the page or its title.

## Bots' tools (`@labib/share/bridge`, on a cloud computer only: `APPUBOT_CLOUD=1`)

`share_page {page_id, days?}`, `list_shared_pages {}`, `revoke_shared_page {id}`. `show_page` answers the page's
`page_id` there.

## A shared agent (`kind: 'agent'`; the owner's decisions, 2026-12-08)

A person shares one of their agents as a link: anyone with Labib who opens it sees what the agent does and which
skills it has, and adds a copy with one button. It reuses everything above (the cloud computer's own address, the
43-character key, `<dataDir>/labib-shares/`, revoke, expiry, the 50 live links, the view limits, the audit, Settings ›
Shared pages, hostd waking a sleeping computer). Nothing is hosted on the backend. Without a cloud computer the agent
is shared as a file instead (`bots.share.file`, a `.labib-agent` zip the person sends however they like).

**What goes, and only that:** the name, the short description, the avatar (and its character, `character.json`), the
instructions, and the files of its skills (`.claude/skills/<name>/…`, SKILL.md first). **Never:** memory, chats, files,
routines, connectors, Vault values, sign-ins, model logins, the working folder. A skill file that looks like a secret
(by its name, `.env`, `*.pem`, `credentials…`; by its shape, private keys and the usual token forms; or because it holds
one of this computer's Vault values or model logins) is left out; a SKILL.md that is left out drops its whole skill.
Instructions that look like they hold a secret block the share (`agent_share_secret`) until the person takes it out.
The sharer sees exactly what goes, and what was left out and why, before the link or the file is made
(`bots.share.contents`).

**A snapshot.** The package is made when the link is; later changes don't reach anyone. Sharing the same agent again
refreshes the same link (same key, a new package and a new expiry). Revoke deletes the package: the link answers 404
and nobody can add from it any more; those who added it keep their copy.

**The page** (`GET /p/<key>` of an agent share) is the share package's own (`@labib/share` `agentPage.ts`): no script
at all (`default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none';
frame-ancestors 'none'`), in the reader's language by their `Accept-Language` (Arabic or English, the sharer's language
otherwise), Labib's mark, the agent's face, name, description and skills by name (what the sharer wrote is text,
never markup), **Add to Labib** (`labib://agent/add?link=<this link>`, desktop and phone), **Download the file**
(`?get=package`: the zip as an attachment, with a sandbox CSP), the expiry, and the «صُنع بلبيب» footer. nginx passes
the query on to the computer; hostd's knock sees only the path, so `?get=package` wakes a sleeping computer as well.

**Adding** (`bots.share.open` then `bots.share.add`, on the receiver's computer):

- A link is fetched by the receiver's core only when it is `https://<label>.c.labib.bot/p/<43 chars>` exactly
  (`parseAgentShareUrl` in `packages/protocol/src/agentShare.ts`: no other host, port, user, query or fragment), with
  `?get=package` appended, redirects not followed, a timeout, and the body read with a 5 MB cap. A 404 or 410 is
  `agent_share_gone`, a 429 `agent_share_busy`, the waking page is retried a few times, anything else
  `agent_share_unreachable`.
- The zip is read strictly: only `manifest.json`, `bot.json`, `character.json` and `workspace/.claude/skills/<skill>/…`
  entries; sizes checked from the central directory before anything is inflated (2 MB a file, 10 MB in all, 300 files,
  50 skills); every skill has a SKILL.md; the JSON is checked against the schemas. Anything else is
  `agent_share_invalid`. Nothing in it is run.
- The receiver sees the instructions and every skill file in full before Add.
- Added, it is a new agent on **Auto** (`modeId: 'auto'`, "approve for me", never Full access), on the receiver's
  default model login, with computer use off. A name already taken gets "(copy)" («(نسخة)»).

**Who may:** `bots.share.contents`, `.file`, `.link`: the owner, a full device, or a team member's device for their own
agents (the share host checks the bot's member again); `bots.share.open`, `.add`: owner and full devices. Limited
devices and bots: nothing (`LIMITED_ALLOWED`, `AGENT_ALLOWED` leave `bots.share.*` out).
