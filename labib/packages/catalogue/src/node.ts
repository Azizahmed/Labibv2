/** The loader for Node (the main process, scripts, tests): reads a catalogue folder from its index. */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCatalogue, type Catalogue } from './catalogue';
import { CatalogueFormatError } from './errors';
import { parseIndex } from './parse';

/** Labib's own catalogue folder, copied from Labib (Rust) (`data/`). */
export const BUILTIN_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');

/** Reads `index.md` and every file it lists from `dir` (default: Labib's own catalogue). */
export function loadCatalogueFromDir(dir: string = BUILTIN_DIR): Catalogue {
  const indexText = readFileSync(join(dir, 'index.md'), 'utf8');
  let listed: string[];
  try {
    listed = parseIndex(indexText).entries;
  } catch (e) {
    throw e instanceof CatalogueFormatError ? e.inFile('index.md') : e;
  }
  const files: Record<string, string> = {};
  for (const path of listed) files[path] = readFileSync(join(dir, path), 'utf8');
  return loadCatalogue(indexText, files);
}

/** The raw text of every file a catalogue folder lists, keyed by index path: what a bundler embeds for the renderer. */
export function readCatalogueFiles(dir: string = BUILTIN_DIR): { indexText: string; files: Record<string, string> } {
  const indexText = readFileSync(join(dir, 'index.md'), 'utf8');
  const files: Record<string, string> = {};
  for (const path of parseIndex(indexText).entries) files[path] = readFileSync(join(dir, path), 'utf8');
  return { indexText, files };
}
