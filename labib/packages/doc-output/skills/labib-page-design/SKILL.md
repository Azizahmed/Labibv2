---
name: labib-page-design
description: "Labib's default for the design of any web page you build: a show_page page, a share link, labib-doc --to html, or an HTML file. Direction, type, color, layout, Arabic right to left, and a check before you hand it over. Use it unless the user names another skill or style."
---

# Designing a page

Use this for every page you build for the user, a page they asked for and a visual answer alike (`show_page` asks which: `user_asked_for_page`). If the user names another skill, a style, a brand or an example to follow, theirs wins: follow it exactly, and use this skill only for what they left open.

## 1. Start from the subject

Before any code, settle three things in a line each: what the page is about, who reads it, and the one job it does for them. Distinct design comes from the subject's own world (its materials, its vocabulary, how its people already present things), not from a house style. A dashboard for a finance team and a page about a school trip should not look alike.

Pick the mode, because it decides how bold to be:

- **Read** (a report, a summary, a comparison, research): structure for understanding first. Most pages you make are this.
- **Operate** (a tracker, a dashboard, a tool): scannable, consistent, familiar patterns. Ambition shows as precision and restraint.
- **Persuade** (a pitch, an offer, an invitation): one bold idea, clear call to action.
- **Experience** (a gallery, a portfolio, a showcase): the work leads, the frame steps back.

## 2. Plan, then check the plan

Write a short plan before the HTML:

- **Color:** 4 to 6 named hex values (background, surface, text, muted text, one accent, and a status color if the data needs one).
- **Type:** one family, or two clearly different ones, and the role of each.
- **Layout:** one sentence, and where the eye lands first.
- **The memorable thing:** one element that carries the page. Keep everything around it quiet.

Then read the plan back and ask whether it is what you would make for any similar page. Generated pages cluster around a few looks. Each is fine when the brief asks for it, and a tell when nobody chose it:

- a warm cream background with a high-contrast serif and a terracotta accent;
- a near-black background with one acid-green or vermilion accent;
- identical rounded cards with the same soft gray shadow, one radius on everything, gradient washes as decoration;
- a small all-caps label above every heading, `A · B · C` meta strings, a `→` after every link;
- a big number with a small label and a gradient accent as the default opening.

Change any part of the plan that is a default rather than a choice.

## 3. Arabic and direction

- Arabic page: `<html lang="ar" dir="rtl">`. English page: `lang="en" dir="ltr"`. A block in the other language gets its own `dir` and `lang`; text the user typed or that came from data gets `dir="auto"`.
- Lay out with logical CSS only: `margin-inline-start`, `padding-inline`, `inset-inline-end`, `text-align: start`, `border-inline-start`. Never `left` or `right` for layout, so the same page works in both directions.
- Mirror what points somewhere (arrows, chevrons, back and next, progress that moves along the line). Leave icons with no direction as they are.
- Wrap numbers, codes, Latin names, dates and amounts inside Arabic text in `<bdi>` (or `unicode-bidi: isolate`) so `v2.1`, `+966 50…` and `15%` don't flip.
- Use Latin digits in Arabic: `n.toLocaleString('ar-SA-u-nu-latn')`. Amounts in Saudi riyals: `1,250 ر.س` or `SAR 1,250`, the same way everywhere on the page.
- Arabic letters join, so never add `letter-spacing` to Arabic, never use `text-transform: uppercase` or italic for emphasis: use weight, size or color.
- Arabic needs more height: body `line-height` 1.7 to 1.9, headings about 1.4.
- Titles, legends, labels and the reading start sit on the right in Arabic. Timelines and steps run right to left.
- Write the Arabic as a native writer would: everyday words, no tanween, no word-for-word translation.

## 4. Fonts

A page has no internet: no Google Fonts, no CDN links, nothing fetched. Use system stacks that cover Arabic, or embed a font as a base64 `@font-face` only if you have its file and its license allows it (Noto and other OFL fonts do).

- Arabic text: `"Noto Naskh Arabic", "Noto Sans Arabic", "Segoe UI", "Geeza Pro", Tahoma, sans-serif`
- Arabic headings: `"Noto Sans Arabic", "Segoe UI", "Geeza Pro", Tahoma, sans-serif`
- Latin text: `system-ui, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif` (or a serif stack when the subject calls for one)
- Numbers in tables: add `font-variant-numeric: tabular-nums`.

## 5. Type

- Body 16 to 18px (Arabic 17 to 19px), lines no longer than about 75 characters (`max-width: 70ch`).
- A clear scale with real steps between levels. Headings balanced: `text-wrap: balance`.
- More space above a heading than below it.
- Don't accent one word of a headline in another color or italic, don't put all-caps labels or eyebrows over headings, and don't number sections 01 / 02 / 03 unless the content really is a sequence.

## 6. Color and surfaces

- Contrast: body text at least 4.5:1 against its background, large text 3:1. On a colored surface, tint the muted text from that color instead of gray.
- One accent, used for what matters (the main action, the key number, the selected item). Status colors only for status.
- Pick light or dark from where the page will be read, not by category. If you support both, use `prefers-color-scheme` with tokens on `:root`.
- Show elevation once: a border or a shadow, not both. Shadows have an offset and a soft blur.
- Avoid: gradient text, glass and blur as decoration, a colored bar down one side of a rounded box, hard offset shadows, emoji standing in for icons (draw small inline SVG icons in one stroke weight), and stripes or grids as background texture.

## 7. Layout

- Structure carries information: borders, numbers and dividers should say something about the content, not decorate it.
- Not everything is a card. Never put cards inside cards. When you use cards, radius 12 to 16px.
- Tight spacing inside a group, generous spacing between groups.
- Responsive down to a phone (about 360px wide): no horizontal scroll, tables that scroll inside their own box, nothing cut off.

## 8. Data

- Tables: numbers aligned to the end and with the unit in the header (`المبلغ (ر.س)`), the same decimals in a column, totals that add up.
- Charts: inline SVG you draw yourself. Label values and series directly instead of relying on a legend. No 3D. A pie only for a few parts of one whole. Every axis says what it measures.
- Never invent numbers. If a value is an example, label it as one.

## 9. Words and motion

- Write in the user's language, in plain words, from the reader's side. Buttons say what happens ("Save the report", not "Submit"). Errors say what went wrong and how to fix it. An empty state says what to do next.
- Use the real content. Never lorem ipsum.
- Motion only to show a change or for one moment on load, never a fade-in on every section. Respect `prefers-reduced-motion`.

## 10. Before you hand it over

- Read the page back as the user will see it. If you can take a screenshot (computer use or a headless browser), look at it at phone width and at desktop width, and fix overflow, cut text and clashes.
- Check: right direction, Latin digits, contrast, visible keyboard focus, every requested item present and easy to find.
- Changing a page the user already has: keep its identity and everything they didn't ask to change. Build it again whole under the same title so it replaces the old one.

---
Adapted for Labib from Anthropic's `frontend-design` skill (Apache-2.0) and `impeccable` by Paul Bakaus (Apache-2.0). See NOTICE.
