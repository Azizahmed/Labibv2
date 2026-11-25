/**
 * The catalogue bundled into the window: the markdown files of `@labib/catalogue` (`data/`) embedded as text by the
 * bundler (`import.meta.glob` with `?raw`), then read with the catalogue's own reader. No Node file access in the window.
 * The page that uses it is a chunk of its own, so these 380 KB are fetched when Hire a team first opens, not at launch.
 */
import { loadCatalogue, type Catalogue } from '@labib/catalogue';

const PREFIX = '../../catalogue/data/';
const raw = import.meta.glob<string>('../../catalogue/data/**/*.md', { query: '?raw', import: 'default', eager: true });

/** The bundled files by path inside the catalogue folder (`index.md`, `teams/operations-office.md`, ...). */
export function bundledFiles(): Record<string, string> {
  const files: Record<string, string> = {};
  for (const [path, text] of Object.entries(raw)) files[path.startsWith(PREFIX) ? path.slice(PREFIX.length) : path] = text;
  return files;
}

let loaded: Catalogue | undefined;

/** The whole catalogue (read once). Throws what the reader throws when a bundled file breaks the format. */
export function bundledCatalogue(): Catalogue {
  if (!loaded) {
    const files = bundledFiles();
    const indexText = files['index.md'];
    if (indexText === undefined) throw new Error('the bundled catalogue has no index.md');
    loaded = loadCatalogue(indexText, files);
  }
  return loaded;
}
