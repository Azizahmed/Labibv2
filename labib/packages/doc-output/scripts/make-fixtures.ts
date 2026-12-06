/**
 * Refreshes test/fixtures/weavon-<version>/: the XML the pinned Weavon writes for test/golden/*.md with the direction
 * filter, before labib-doc's post-processing. ooxml.test.ts runs on these, so the post-processor is tested on real
 * Weavon output without the binary. Run after a Weavon update: pnpm --filter @labib/doc-output fixtures
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_FILTER, DEFAULT_REFERENCE_DIR, weavonArgs } from '../src/cli.mjs';
import { readZip } from '../src/zip.mjs';
import { findWeavon, readPin } from '../test/weavon';

const pin = readPin();
const found = await findWeavon(pin);
if ('skip' in found) throw new Error(found.skip);
const here = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(here, 'test', 'fixtures', `weavon-${pin.version}`);
mkdirSync(out, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'labib-doc-fixtures-'));
try {
  const make = (name: string, kind: 'docx' | 'pptx', lang: 'ar' | 'en') => {
    const file = join(work, `${name}.${kind}`);
    execFileSync(found.bin, weavonArgs({ kind, lang, reference: join(DEFAULT_REFERENCE_DIR, `labib-${lang}.docx`), filter: DEFAULT_FILTER, input: join(here, 'test', 'golden', `${name}.md`), output: file }));
    return readZip(readFileSync(file));
  };
  writeFileSync(join(out, 'report-ar-document.xml'), make('report-ar', 'docx', 'ar').get('word/document.xml')!);
  writeFileSync(join(out, 'report-en-document.xml'), make('report-en', 'docx', 'en').get('word/document.xml')!);
  const deck = make('deck-ar', 'pptx', 'ar');
  for (const n of [2, 3, 4, 5]) writeFileSync(join(out, `deck-ar-slide${n}.xml`), deck.get(`ppt/slides/slide${n}.xml`)!);
  console.log(`wrote ${out} with ${found.version}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
