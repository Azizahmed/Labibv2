# labib/site

Labib's website (`labib.bot`): Arabic at `/` (right to left), English at `/en/`, with a language switch
on every page. Home, plans, downloads, the four legal pages, the licences, the account page and the operators' panel (`/admin/`), built with Next.js as **static files** (`output:
'export'`). No server, no cookies, no analytics, no remote fonts: nginx serves the folder as it is.

It is its own small project, **not** a member of the pnpm workspace, so the app's install and CI don't pull Next.js in.

## Build

```sh
cd labib/site
pnpm install --ignore-workspace   # once; its own lockfile (pnpm-lock.yaml here)
pnpm build                        # copies the brand assets, then next build → out/
pnpm test                         # the words in both languages, prices and other facts against Labib's own code, legal pages
pnpm check                        # after a build: every page, lang/dir, titles, links, no outside requests
pnpm dev                          # http://localhost:3000 while editing
```

The output is **`labib/site/out/`** (git-ignored): one `index.html` per page (`/pricing/index.html`,
`/en/legal/terms/index.html`…), `404.html`, `sitemap.xml`, `robots.txt`, `_next/` (scripts and CSS), `faces/` (each ready agent's face, `app/faces`),
`social/` (the picture a shared link shows) and `brand/` (the favicons, the emails' mark and the font, copied by `scripts/brand-assets.mjs`). Copy the whole folder to the web root.

## The look

The site has its own look, drawn from Saudi craft: a Sadu cloth (`lib/sadu.ts`, `components/Sadu.tsx`) and a Najdi house
with painted doors (`House.tsx`, `Door.tsx`). The brand is charcoal and white: the tokens come from `@labib/brand`, the site's own grays
are in `lib/palette.ts`, and green (`--ok`) only says that something is available or worked. The font is
Thmanyah from `@labib/brand` (titles Serif Display, the rest Serif Text), as is the moving mark. Pieces of the
app keep the app's own colours (`.kit-look`). `components/Root.tsx` puts it all in every page's head. The design before
this one is `docs/design/website-2027/`.

`app/site.css` has the frame, the legal pages and the account and admin pages; `app/pages.css` has the pages about
Labib, all inside `.lb`. Every page opens light, whatever the device prefers. The header's button (`ThemeButton.tsx`) turns it
dark, and the browser remembers that; `lib/look.ts` sets it in the head, before anything is drawn. The pages read well without a script:
choosing a plan or yearly payment is radio buttons and CSS, and a script adds the offer, the team's size, the title's
changing word (`Cast.tsx`), the example's buttons and the closing computer.

## Words that wait

`lib/switches.ts` has `WHOLE_LABIB_IN_CLOUD`, off. On, the home and plans pages say that the whole Labib moves to the cloud
with a subscription. Turn it on only after step 10 of `docs/LAUNCH-LIST.md`, and change its two tests with it.

## With each release of the app

Look at `DOWNLOADS` in `lib/site.ts` again: the files' names and about how big they are. The teams are counted from the
catalogue in this repository, so a new team shows here as soon as the site is published: publish the app's release first.
After changing the first screen's title, the font or the mark, draw the shared links' pictures again:
`node scripts/social-pictures.mjs` after a build.

## Where the content comes from

| What | Source |
|---|---|
| Every visible word, Arabic beside English | `lib/strings.ts` (`t()`, `tn()` for counts; Latin digits) |
| Prices | `lib/plans.ts`, held to `labib/server/src/plans.ts` by `test/plans.test.ts` |
| Numbers set elsewhere (the countdown, free voice, 60 days, 14 days) | `lib/facts.ts`, held to the app's and the server's code and `docs/legal` by `test/facts.test.ts` |
| The four permission choices | the app's own words, held to `labib/packages/ui/src/appWords/strings.ts` by the same test |
| The pre-launch offer on Starter | not in the site's files: the pricing page and the home page's line are built with Starter's own price and, once open, ask the server's public catalog (`lib/useStarterOffer.ts`, `lib/offer.ts`, `components/StarterPrice.tsx`). While the owner has the offer on there (`STARTER_OFFER`), the card shows the plan's price struck through beside the offer's, the label and the price that comes after, and the line says the offer; off or out of reach, the plan's own price. Besides the account and admin pages, the site's one request to another address: Labib's own server, with no cookie |
| A team's own page, `/teams/<id>/` (one for each file in the catalogue) | `components/pages/Team.tsx`; the hire button is `components/HireTeam.tsx` |
| The ready teams, their agents and faces | `labib/packages/catalogue/data` and `@labib/avatar`, read at build time |
| Licences (`/licences/`) | the app's own list, `packages/chat-core/src/credits.ts` with `credits.json` and `origin.json`, read at build time by `lib/credits.ts`; what each part does is in `labib/packages/ui/src/words/settings.ts` (`credits.used.*`). `Dockerfile.site` copies these folders too. The list reads `packages/protocol`, whose one use of zod the site doesn't need: `lib/zod.ts` stands in for it |
| Legal pages | `docs/legal/*.md` (Arabic part, `---`, English part), rendered by `lib/legal.ts` |
| Colours, logo, font, the site's address | `labib/packages/brand` |
| Download links | `lib/site.ts`: the latest release of `Azizahmed/labib-releases`, with every file named there: Windows (not signed yet: the page says what Windows shows), Mac for both chips (no Apple Developer ID yet: the page says how to open it the first time), the two Linux files and the Android APK. Which devices the pages show, in which order, and what is ready: `lib/devices.ts`. iPhone and the Chrome extension are "coming soon", with no link to a store |

## Serving it

The site is the CranL app `labib-site`, built from `Dockerfile.site` (nginx with the same rules as below) on each push to `live` (root `AGENTS.md`, Rules). On a
server of one's own:

```nginx
server {
  server_name labib.bot www.labib.bot;
  root /var/www/labib-site;          # the contents of out/
  index index.html;
  absolute_redirect off;             # behind a proxy: /en goes to /en/, not to this server's own port

  # join and invite links belong to the backend
  location /j/ { return 302 https://run.labib.bot$request_uri; }

  location /_next/static/ { add_header Cache-Control "public, max-age=31536000, immutable"; }
  location /faces/ { add_header Cache-Control "public, max-age=604800"; }
  location / { try_files $uri $uri/ $uri.html =404; }
  error_page 404 /404.html;
}
```

The earlier one-page site's `legal/*.html` addresses now live at `/legal/<page>/`; add
`location ~ ^/legal/([a-z-]+)\.html$ { return 301 /legal/$1/; }` if old links matter.

## Third-party parts

Next.js, React and React DOM (MIT), marked (MIT) render the pages; vitest (MIT) and TypeScript (Apache-2.0) only test
and type-check. The shipped files contain Next.js/React's runtime, Thmanyah (its own licence, `labib/packages/brand/assets/fonts/Thmanyah-LICENSE.pdf`:
a website needs Thmanyah's written yes, see `components/Root.tsx`), and the agents' faces from `@labib/avatar` (MIT AND Apache-2.0, the
owner's Fluffy Avatars kit), and a few icons from Hugeicons' free set (MIT; `components/icons.ts`), the app's own set. The
logos of the devices are from Simple Icons (CC0; `components/DeviceLogo.tsx`); each belongs to its owner.
