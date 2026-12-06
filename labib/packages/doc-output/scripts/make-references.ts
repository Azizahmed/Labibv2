/**
 * Writes Labib's reference documents (reference/labib-ar.docx and labib-en.docx) from src/reference.ts:
 *   pnpm --filter @labib/doc-output references
 * Commit what it writes; test/reference.test.ts fails while the committed files differ from the generator's output.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { referenceDocx, referenceFileName, type DocLang } from '../src/reference';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'reference');
for (const lang of ['ar', 'en'] as DocLang[]) {
  const file = join(dir, referenceFileName(lang));
  writeFileSync(file, referenceDocx(lang));
  console.log(`wrote ${file}`);
}
