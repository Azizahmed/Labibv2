# labib/site

The website for the trial domain (`labib.azoz.cloud`): one static page in Arabic (`index.html`, right to left) and
English (`en/index.html`), pricing from docs/PLAN.md section 6, downloads from the public `labib-releases` repo.
No build step. Deploy as a static site on CranL (docs/PLAN.md, phase 10). The legal links point at
docs/legal/*.md drafts until the reviewed pages are published.

Legal pages: `node labib/site/build-legal.mjs` renders docs/legal/*.md (drafts, to be reviewed by a Saudi lawyer)
into `legal/*.html`.
