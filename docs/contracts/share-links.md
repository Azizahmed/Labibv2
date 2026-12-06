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
core's user only. A revoke or an expiry deletes the copy.

## Who may do what (decided in the core, `@labib/share` host)

| Caller | May |
|---|---|
| A bot (`agent.share.create`) | share a page shown in one of **its own** chats (the page's file belongs to a thread of the calling bot, and a `page` part of that thread's bot messages carries it), and only after the person taps **Share** on the card the core shows in the chat. An uploaded HTML file or another bot's page is `not_found`. The same page again returns its existing link without a new card. |
| A bot (`agent.share.list`, `agent.share.revoke`) | its own links only; another bot's link is `not_found` |
| The person (`shares.list`, `shares.revoke`; owner and full devices) | every link; a team member's phone, those of their own bots |
| A limited device | nothing (`LIMITED_ALLOWED` leaves `shares.*` out) |

The card says who shares what, that anyone with the link can open it without signing in, until when, and that it can be
revoked in Settings › Shared pages. Only the person answers it (`AgentBridgeService.ask`), in every approval mode.

## Limits (one place: `SHARE_LIMITS` in wire.ts; the owner's values, 2026-12-06)

| | |
|---|---|
| Expiry | 30 days by default; a bot may ask for 1 to 90 |
| Live links per computer | 50 |
| Page size | 2 MB (its pictures built in) |
| Views | 60 per minute per visitor address, 600 per minute per computer (429 past them) |

## The public route

`GET`/`HEAD /p/<key>` on the computer's gateway port, answered by the share host on the gateway's edge (apps/headless
`start.ts`) before the gateway's own rules. Anything else under `/p` is a 404 of its own; any path outside it is not this
route's, so it opens nothing else of the computer. Other methods are 405.

Every answer carries:

- `content-security-policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; worker-src 'none'; manifest-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'; sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox`
  (an opaque origin: no cookie, storage or same-origin request to the computer; nothing fetched from anywhere);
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
activity in the heartbeat, so the backend's idle sweep puts the computer back to sleep as usual. nginx is unchanged.

## Audit

`<dataDir>/labib-shares/audit.jsonl` (0600): one line for every share, refusal, unanswered card, revoke and expiry, with
the share and page ids, the bot, the chat, sizes and times. Never the key, the page or its title.

## Bots' tools (`@labib/share/bridge`, on a cloud computer only: `APPUBOT_CLOUD=1`)

`share_page {page_id, days?}`, `list_shared_pages {}`, `revoke_shared_page {id}`. `show_page` answers the page's
`page_id` there.
