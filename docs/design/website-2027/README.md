# The new website and sign-in: a proposal

Open [index.html](index.html). It works from the disk, without the internet. Nothing here is live, and no app, server or website code was changed.

## The idea

- The site and the sign-in pages still wear the old navy and amber. The app is cream and moss green, set in Thmanyah Sans, with a mark that has two eyes. The new pages use the app's own colours, letters, buttons and agent faces.
- **The eyes say what is going on.** Open: working, or available. Closed: asleep, or not out yet. Looking down: reading what you type. Looking sideways: at whatever needs you. Smiling: done.
- The home page shows a sales team doing one job, and the visitor makes the decision in it: allow, undo or reject.
- "Close your computer" shows what a subscription is for. Your computer's eyes close and the cloud computer's stay open.
- Connecting is always the same picture: two devices with a line between them.

## What to approve

1. **The direction**, and which first screen: the team over the app window (recommended) or Labib's big face.
2. **Signing in:** Google and an email code (recommended), or Google only. Either way passwords go. With Google only, anyone without a Google account can't get in.
3. **The font on the web.** Thmanyah's licence allows websites only when the font is part of a packaged product, and forbids letting people download the font files. A website sends the files to every visitor, so ask ask@thmanyah.com for a written yes first. If they say no, use IBM Plex Sans Arabic, which is free to use and already in the brand package.
4. **"Recommended" on the Pro plan** in place of the app's "Most popular". There are no customers yet, so "most popular" isn't true. The app should change too.
5. **«اربط جوالك» in place of «اقرن هاتفا»**, with «كمبيوتر» and «جوال» used everywhere. The app and the Chrome extension still mix them with «حاسوب», «جهاز» and «هاتف».
6. **Offering the Windows file before it is signed.** The download page explains the Windows warning in plain words. The other choice is to wait for the signed version (step 20).

## What must not be published yet

Yellow notes mark these on the pages.

| Text | When |
|---|---|
| The whole Labib moves to the cloud, a daily copy comes down, and it moves back when a plan ends | After step 10. The "Text after step 10" button shows that version |
| The countdown with Undo before sending, posting, paying or deleting | After it has been checked for every permission setting (list, part D) |
| Google Play, Chrome store and App Store buttons | After steps 18, 17 and 19. No store link exists today |
| A cloud computer in Saudi Arabia | Shown as "on request", without a price. The price isn't set |
| Company registration number, VAT number, address | Waiting for the owner |

The quotation, the tasks and `sara@example.com` are examples. There are no invented customers, reviews or numbers. The offer (44 for the first month, then 89), plan limits, 60 days and 14 days come from the launch list and the code.

## How it would be built, in order

1. **Colours and mark.** Share the app's `labib` colours, the vector mark and its eye states from `labib/packages/brand`. The site and the server both read them from there.
2. **Sign-in, code, account, invite and payment pages**, in `labib/server/src/http/pages.ts`. These are what people see most, and the change is small. The pages stay plain HTML with one inline style and script that carry the nonce. The style is 11 KB (3.5 KB compressed). The mock-ups' look is in `source/served.css`.
   - New behaviour: the email code becomes available to everyone (today it is for development only), sign-up and sign-in become one step, passwords go, and cancelling asks once before it happens.
   - Accounts that have a password today must be able to get in with the same email. Test that before removing passwords.
3. **Fonts on those pages.** The server's policy allows none today. Add `font-src 'self'` and one route that sends the font files (about 80 KB for each weight) with a long cache time. Everything else in the policy stays. Until they load, or if they never do, the pages use the system's font.
4. **Connecting.** The web app's opening screens in `apps/desktop` (today a bare spinner), the phone's pairing screen in `labib/mobile`, and the extension's code screen.
5. **The website**, in `labib/site`: home, plans, then download. Prices, limits, team names and versions keep coming from the code, so they can't drift.
6. **Switch to the "after step 10" text** when one home is on for everyone.

## Checked

In Chrome: every page and every state, in both languages, light and dark, at 1280, 768, 390 and 320 pixels wide (624 views). Nothing runs off the side, all text has enough contrast, every button has a name, and nothing is loaded from the internet. By keyboard and mouse: the approval and its countdown, the tabs, closing the computer, sign-in with Arabic digits, plan prices, and pairing from start to finish. Movement stops for people who ask their device for less motion.

Not checked: Safari and Firefox, a real iPhone or Android phone, a screen reader, and the Arabic text with a second native reader. The pairing code is a drawing and does not scan.

## Files

`ar/` and `en/` are the pages. `source/` makes them: `node node_modules/tsx/dist/cli.mjs docs/design/website-2027/source/build.mts` from the repository's root. `assets/mock.js` and `assets/mock.css` are only the bar at the bottom. The agents' faces are drawn by Labib's own avatar package. `shots/` has the pictures.
