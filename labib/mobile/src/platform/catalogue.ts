/**
 * Labib's hiring catalogue inside the app: @labib/catalogue's `data/` Markdown files bundled as text (a `.md` file is its
 * text: metro.md-transformer.js), read with the catalogue's own reader, the way the desktop's window embeds them
 * (labib/packages/ui/src/catalogueData.ts). Read once, the first time Hire or a marketplace opens.
 */
import { loadCatalogue, type Catalogue } from '@labib/catalogue';

declare const require: { context(dir: string, deep: boolean, match: RegExp): { keys(): string[]; (key: string): unknown } };

let loaded: Catalogue | undefined;

/** The whole catalogue. Throws what the reader throws when a bundled file breaks the format. */
export function bundledCatalogue(): Catalogue {
  if (loaded) return loaded;
  const ctx = require.context('../../../packages/catalogue/data', true, /\.md$/);
  const files: Record<string, string> = {};
  for (const key of ctx.keys()) {
    const text = ctx(key);
    files[key.replace(/^\.\//, '')] = typeof text === 'string' ? text : String((text as { default?: unknown }).default ?? '');
  }
  const index = files['index.md'];
  if (index === undefined) throw new Error('the bundled catalogue has no index.md');
  loaded = loadCatalogue(index, files);
  return loaded;
}
