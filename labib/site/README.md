# labib/site

Labib's website (`labib.bot`): Arabic at `/` (right to left), English at `/en/`, with a language switch
on every page. Home, pricing, downloads and the four legal pages, built with Next.js as **static files** (`output:
'export'`). No server, no cookies, no analytics, no remote fonts: nginx serves the folder as it is.

It is its own small project, **not** a member of the pnpm workspace, so the app's install and CI don't pull Next.js in.

## Build

```sh
cd labib/site
pnpm install --ignore-workspace   # once; its own lockfile (pnpm-lock.yaml here)
pnpm build                        # copies the brand assets, then next build → out/
pnpm test                         # strings in both languages, prices against labib/server/src/plans.ts, legal pages
pnpm check                        # after a build: every page, lang/dir, titles, links, no outside requests
pnpm dev                          # http://localhost:3000 while editing
```

The output is **`labib/site/out/`** (git-ignored): one `index.html` per page (`/pricing/index.html`,
`/en/legal/terms/index.html`…), `404.html`, `_next/` (scripts and CSS) and `brand/` (the mark, its favicons, the logo and IBM Plex
Sans Arabic, copied from `labib/packages/brand` by `scripts/brand-assets.mjs`). Copy the whole folder to the web root.

## Where the content comes from

| What | Source |
|---|---|
| Every visible word, Arabic beside English | `lib/strings.ts` (`t()`, `tn()` for counts; Latin digits) |
| Prices | `lib/plans.ts`, held to `labib/server/src/plans.ts` by `test/plans.test.ts` |
| The pre-launch offer on Starter | not in the site's files: the pricing page and the home page's tag are built with Starter's own price and, once open, ask the server's public catalog (`lib/useStarterOffer.ts`, `lib/offer.ts`, `components/StarterPrice.tsx`). While the owner has the offer on there (`STARTER_OFFER`), the card shows the plan's price struck through beside the offer's, the label and the price that comes after, and the tag says the offer; off or out of reach, the plan's own price. Besides the account and admin pages, the site's one request to another address: Labib's own server, with no cookie |
| The ready teams, their agents and faces | `labib/packages/catalogue/data` and `@labib/avatar`, read at build time |
| Legal pages | `docs/legal/*.md` (Arabic part, `---`, English part), rendered by `lib/legal.ts` |
| Colours, logo, font, the site's address | `labib/packages/brand` |
| Download links | `lib/site.ts`: the latest release of `Azizahmed/labib-releases`, assets `Labib-Setup-x64.exe` (not signed yet: the page says what Windows shows) and `Labib-arm64-v8a.apk`. Mac and Linux show "not available now" and iPhone "coming soon", with no link: the latest release has no build of them |

## Serving it

The site is the CranL app `labib-site`, built from `Dockerfile.site` (nginx with the same rules as below) on each push to `main`. On a
server of one's own:

```nginx
server {
  server_name labib.bot www.labib.bot;
  root /var/www/labib-site;          # the contents of out/
  index index.html;

  # join and invite links belong to the backend
  location /j/ { return 302 https://run.labib.bot$request_uri; }

  location /_next/static/ { add_header Cache-Control "public, max-age=31536000, immutable"; }
  location / { try_files $uri $uri/ $uri.html =404; }
  error_page 404 /404.html;
}
```

The earlier one-page site's `legal/*.html` addresses now live at `/legal/<page>/`; add
`location ~ ^/legal/([a-z-]+)\.html$ { return 301 /legal/$1/; }` if old links matter.

## Third-party parts

Next.js, React and React DOM (MIT), marked (MIT) render the pages; vitest (MIT) and TypeScript (Apache-2.0) only test
and type-check. The shipped files contain Next.js/React's runtime, IBM Plex Sans Arabic (SIL OFL 1.1, its licence
served at `/brand/IBMPlexSansArabic-OFL.txt`), and the agents' faces from `@labib/avatar` (MIT AND Apache-2.0, the
owner's Fluffy Avatars kit). The halftone dots (`components/Halftone.tsx`) and the layout come from the owner's
earlier website.
