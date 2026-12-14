/** Every block of a message takes its direction cleanly, keeping Arabic messages 100% RTL even when starting with Latin names. */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { markdownTree } from './Markdown';

const html = (text: string, locale = 'en') => renderToStaticMarkup(markdownTree(text, false, locale));

// a bot's reply in Arabic with a Latin word in the first paragraph and in a list item (the 2026-11 report)
const ARABIC = 'ما أقدر أفتح المتصفح على الكمبيوتر وأدخل منصة X؛ التحكم بالشاشة مقفل عندي حالياً.\n\nتقدر تسوي أحد هذين الخيارين:\n- تفتح X بنفسك من المتصفح على الكمبيوتر.\n- أحاول أجيب لك المعلومات اللي تبيها من الإنترنت كنص.';

describe('markdown block direction', () => {
  it('lays an Arabic paragraph with a Latin word in it out right to left', () => {
    const out = html(ARABIC);
    expect(out).toContain('<p dir="rtl">ما أقدر أفتح');
    expect(out).toContain('<p dir="rtl">تقدر تسوي');
    expect(out).toContain('<ul dir="rtl">');
    expect(out).toContain('<li dir="rtl">تفتح X بنفسك');
    expect(out).not.toContain('dir="ltr"');
  });

  it('keeps Arabic paragraphs starting with Latin brand/tool names right to left', () => {
    const mixed = 'Labib هادئ الآن. أنا الوكيل الوحيد في مساحة Personal، ولا غرف ولا مهام مجدولة.\n\nCodex مفعّل لكنه غير مثبّت على الجهاز، فلن يعمل عليه أي وكيل قبل تثبيته. أما GitHub Copilot فمثبّت ومسجّل الدخول.';
    const out = html(mixed, 'ar');
    expect(out).toContain('<p dir="rtl">Labib هادئ الآن.');
    expect(out).toContain('<p dir="rtl">Codex مفعّل لكنه غير مثبّت');
    expect(out).not.toContain('dir="ltr"');
  });

  it('keeps every non-code block in an Arabic chat 100% RTL when the app is in Arabic', () => {
    const out = html('المحركات\n\n| المحرك | مفعّل |\n|---|---|\n| Claude Code | نعم |\n| Codex | نعم |\n\nCodex مفعّل لكنه غير مثبّت.', 'ar');
    expect(out).toContain('<table dir="rtl">');
    expect(out).toContain('<td dir="rtl">Claude Code</td>');
    expect(out).toContain('<td dir="rtl">Codex</td>');
    expect(out).toContain('<p dir="rtl">Codex مفعّل');
  });

  it('lays an English block out left to right, even beside Arabic ones in English mode', () => {
    const out = html('Open the settings.\n\nثم اضغط حفظ.\n\n- First thing\n- ثاني شيء\n- X يفتح');
    expect(out).toContain('<p dir="ltr">Open the settings.</p>');
    expect(out).toContain('<p dir="rtl">ثم اضغط حفظ.</p>');
    expect(out).toContain('<li dir="ltr">First thing</li>');
    expect(out).toContain('<li dir="rtl">ثاني شيء</li>');
    // Arabic prose opening with a single Latin word stays RTL so words and punctuation never scramble
    expect(out).toContain('<li dir="rtl">X يفتح</li>');
  });

  it('directs headings, quotes, ordered lists and table cells on their own text in English mode', () => {
    const out = html('# عنوان\n\n> اقتباس X\n\n1. واحد\n2. two\n\n| الاسم | Name |\n|---|---|\n| أحمد | Ann |');
    expect(out).toContain('<h1 dir="rtl">عنوان</h1>');
    expect(out).toContain('<blockquote dir="rtl">');
    expect(out).toContain('<ol dir="rtl">');
    expect(out).toContain('<li dir="ltr">two</li>');
    expect(out).toContain('<table dir="rtl">');
    expect(out).toContain('<th dir="rtl">الاسم</th>');
    expect(out).toContain('<th dir="ltr">Name</th>');
    expect(out).toContain('<td dir="rtl">أحمد</td>');
  });

  it("leaves a block with no letters to its parent, and never reads inline code as the block's direction", () => {
    const out = html('123 ٣٠٪\n\n`npm run build` ثم انتظر');
    expect(out).toContain('<p>123 ٣٠٪</p>');
    expect(out).toContain('<p dir="rtl"><code>npm run build</code> ثم انتظر</p>');
  });

  it('keeps fenced code left to right inside an Arabic message', () => {
    const out = html('شغّل الأمر:\n\n```sh\nnpm test\n```', 'ar');
    expect(out).toMatch(/dir="ltr"[^>]*data-slot="code-block"|data-slot="code-block"[^>]*dir="ltr"/);
    expect(out).toContain('<p dir="rtl">شغّل الأمر:</p>');
  });
});
