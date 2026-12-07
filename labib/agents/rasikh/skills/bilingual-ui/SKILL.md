---
name: bilingual-ui
description: Add or change text, layout or voice a person meets so it works in Arabic and English, right to left and left to right, on the computer and the phone.
---

# Arabic and English, side by side

## Where strings live

| Surface | File | Rule |
|---|---|---|
| Labib's screens on the desktop | `labib/packages/ui/src/i18n.ts` and the feature string files it spreads (`botWizard/strings.ts`, `market/strings.ts`, `genui/strings.ts`, `callText.ts`, …) | Keys start with `labib.`. `test/i18n.test.ts` requires an Arabic string for every English one, with the same `{params}` |
| New text inside an AppuBot screen (a registered edit) | The AppuBot file calls `t('labib.…')`, and the key and both languages are defined in `@labib/ui`, as `FailureCard.tsx` does with `labib.signIn.*` | Leave AppuBot's own `en.ts` and `ar.ts` in `packages/chat-core/src/i18n/` alone, so merges stay clean |
| Phone | `labib/mobile/src/core/strings.ts`, `teamStrings.ts`, `voiceStrings.ts` | `locales/*.json` holds the iOS permission strings only |
| Catalogue | the `@@@ ar …` sections | See `skills/catalogue-entry` |

Plurals use the six Arabic forms `_zero _one _two _few _many _other`, read with `tn()`. English needs `_one` and `_other`.

## Arabic that reads right

- Write Modern Standard Arabic as a native writer would, not as a word-for-word translation. Match the register of the strings around it. Use the glossary terms Labib already uses: وكيل/بوت, غرفة, مهارة, روتين, الكمبيوتر, مدير المكتب, الموافقة, الخزنة, وظّف فريقًا, المتجر.
- Keep product names, code, paths and keyboard shortcuts in Latin script, and wrap them in `<bdi>` or `unicode-bidi: isolate` so `Ctrl+,` and `v2.1.3` don't flip.
- Use Latin digits (`ar-SA-u-nu-latn`) and SAR for prices.

## Direction

- Use logical CSS only: `ms-`/`me-`, `ps-`/`pe-`, `start-`/`end-`, `text-start`, and `margin-inline-*`.
- Arrows, back, send and chevrons mirror in RTL, while icons with no direction stay as they are.
- Motion `x` values and arrow-key navigation flip too.
- Chat content takes its direction from its first strong character: `firstStrongDir` in `packages/chat-core/src/textDirection.ts`, and `dir="auto"` on inputs. Code blocks are always LTR.
- In Arabic the sidebar sits on the right. On Windows and Linux the window buttons are the renderer's own (`@labib/ui/windowButtons`), at the end side: right in English, left in Arabic; keep that corner clear with `--wco-end` and the top with `--wco-top`, never a physical side.
- Close buttons use the shared `CloseButton`, on the side away from the window's buttons.
- On the phone, screens set their own direction (`ui/kit.tsx` `Screen`). Android's mirroring changes only at the next launch, so anything outside a screen sets its direction from the language itself.

## Voice

- Arabic speech uses Nabra Saudi (82M, or 7M for small and fast). English uses Kokoro. See `MAP.md` §7.
- Arabic text is phonemized through `nabraText.ts`. Test new spoken strings by listening to them, not just by reading them.

## Done when

- `pnpm --filter @labib/ui test` passes (it includes the i18n check).
- The screen has been seen in Arabic and in English: in the mock preview (`?` switches in `MockGateway.ts`, with the language set in settings), in the real app, or on the emulator for the phone.
- The report names the screenshots.
