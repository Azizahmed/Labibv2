/**
 * PDFs are searchable only where they come out in the right reading order (the owner's condition, 2026-12-08). This is
 * the golden test, over Arabic and English PDFs from two producers (test/fixtures/pdf/README.md):
 *
 * - Cloud computer: poppler's `pdftotext`, installed in the image. It runs when `pdftotext` is on PATH (else skipped
 *   with the reason). Checked on 2026-12-08 with poppler 26.01 (this machine) and 25.03 (Debian trixie, the image's).
 * - Desktop app: no PDF reader ships (poppler is GPL and stays out of the AppImage). pdf.js (pdfjs-dist 6.5.438, the
 *   licence-compatible candidate) was tried on these fixtures on 2026-12-08 and failed: it gives Arabic glyph by glyph
 *   in visual order as presentation forms, and joins neighbouring glyphs unpredictably ("زات ا", "دي، و"), so no
 *   reordering by position can be trusted. The desktop lists PDFs as not searchable; the test below holds it to that.
 */
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractFile } from '../src/extract';
import { foldText } from '../src/normalize';

const DIR = resolve(__dirname, 'fixtures/pdf');
const hasPdftotext = (() => { try { execFileSync('pdftotext', ['-v'], { stdio: 'ignore' }); return true; } catch { return false; } })();

const AR = ['سياسة الإجازات السنوية', 'يستحق الموظف إجازة سنوية مدتها ثلاثون', 'بعد إكمال سنة كاملة في الخدمة', 'الميزانية التشغيلية لعام 2025', 'بلغت الميزانية المعتمدة للمشروع 4500000 ريال سعودي', 'وتشمل الرواتب والتشغيل'];
const EN = ['Annual Leave Policy', 'An employee is entitled to thirty days of annual leave', 'Operating Budget 2025', 'The approved budget for the project is 4,500,000 SAR'];

const inOrder = (text: string, parts: string[]) => {
  let at = -1;
  for (const p of parts) {
    const i = foldText(text).indexOf(foldText(p), at + 1);
    expect(i, `"${p}" in reading order`).toBeGreaterThan(at);
    at = i;
  }
};

describe.each(['chrome', 'libreoffice'])('PDFs made by %s', (maker) => {
  it.skipIf(!hasPdftotext)('cloud computer (pdftotext): Arabic in reading order, whole words', async () => {
    const x = await extractFile(join(DIR, `policy-ar.${maker}.pdf`), 'policy.pdf', { extractor: 'cloud' });
    expect(x.status).toBe('ready');
    expect(x.text.startsWith('## Page 1\n')).toBe(true);
    inOrder(x.text, AR);
    expect(x.text).not.toMatch(/[\uFB50-\uFDFF\uFE70-\uFEFF]/); // no presentation forms
    expect(x.text).not.toMatch(/[\u202A-\u202E]/); // no bidi marks
  });
  it.skipIf(!hasPdftotext)('cloud computer (pdftotext): English in reading order', async () => {
    const x = await extractFile(join(DIR, `policy-en.${maker}.pdf`), 'policy.pdf', { extractor: 'cloud' });
    expect(x.status).toBe('ready');
    inOrder(x.text, EN);
  });
  it('desktop app: listed, not searchable', async () => {
    expect((await extractFile(join(DIR, `policy-ar.${maker}.pdf`), 'policy.pdf', { extractor: 'desktop' })).status).toBe('unsupported');
  });
});

it.runIf(!hasPdftotext)('pdftotext is not on this machine: the cloud side of the golden test was skipped', () => {
  console.warn('pdf.golden: pdftotext not found; install poppler-utils to run the cloud side');
});
