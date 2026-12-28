<!-- LABIB: whole file: Labib's own front page for the repository, naming AppuBot (docs/UPSTREAM.md) -->
<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="labib/packages/brand/assets/logo/labib-mark-dark.svg">
  <img src="labib/packages/brand/assets/logo/labib-mark.png" alt="Labib" width="120">
</picture>

**لبيب: فريق من الوكلاء الأذكياء يعمل على جهازك، أو في السحابة على مدار الساعة**

Labib: a team of AI agents that work in your own apps, on your computer or in the cloud around the clock.

</div>

> لبيب مبني على [AppuBot](https://github.com/sarthakguptadev/AppuBot) (رخصة Apache 2.0)، وليس من صنع AppuBot ولا يمثله.
> Labib is based on AppuBot (Apache-2.0); it is not made, sponsored or approved by AppuBot's maker. See [NOTICE](NOTICE).

## المستندات

- [الخطة الكاملة](docs/PLAN.md): المراحل، والمعمارية، والتسعير، والمخاطر
- [العلاقة مع AppuBot](docs/UPSTREAM.md): النسخة المعتمدة، وسجل التعديلات
- [خط الأساس](docs/BASELINE.md): نتيجة الاختبارات قبل أي تعديل
- [`labib/`](labib/README.md): كود لبيب الخاص

## التطوير

```sh
pnpm install                              # Node 22+, pnpm via corepack
pnpm -C packages/mcp-bridge build
pnpm typecheck && pnpm test
pnpm dev:desktop                          # the desktop app
node labib/scripts/upstream-guard.mjs     # every change to AppuBot's files is registered
node labib/scripts/rebrand.mjs --check    # the rebrand is complete
```

بعد كل دمج من المصدر الأصلي: `node labib/scripts/rebrand.mjs` (القسم 8.6 في الخطة).

## الرخصة

كود AppuBot برخصة Apache 2.0، وما أضافه لبيب في `labib/` حقوقه محفوظة لعزيز أحمد، 2026. الاستثناءات (اسم AppuBot وشعاره، ومكوّنات Rare UI) في [NOTICE](NOTICE).
