/** Every block of a message takes its direction from its own text (Markdown.tsx `blockDir`), in either interface language. */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { markdownTree } from './Markdown';

const html = (text: string) => renderToStaticMarkup(markdownTree(text, false));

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

  it('lays an English block out left to right, even beside Arabic ones', () => {
    const out = html('Open the settings.\n\nثم اضغط حفظ.\n\n- First thing\n- ثاني شيء\n- X يفتح');
    expect(out).toContain('<p dir="ltr">Open the settings.</p>');
    expect(out).toContain('<p dir="rtl">ثم اضغط حفظ.</p>');
    expect(out).toContain('<li dir="ltr">First thing</li>');
    expect(out).toContain('<li dir="rtl">ثاني شيء</li>');
    // an item that opens with a Latin word reads left to right, as `dir="auto"` would
    expect(out).toContain('<li dir="ltr">X يفتح</li>');
  });

  it('directs headings, quotes, ordered lists and table cells on their own text', () => {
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
    const out = html('شغّل الأمر:\n\n```sh\nnpm test\n```');
    expect(out).toMatch(/dir="ltr"[^>]*data-slot="code-block"|data-slot="code-block"[^>]*dir="ltr"/);
    expect(out).toContain('<p dir="rtl">شغّل الأمر:</p>');
  });
});
