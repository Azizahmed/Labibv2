/**
 * Builds the extension into dist/: a folder Chrome loads as it is ("Load unpacked"), or with --zip a file for the store.
 *   node scripts/build.mjs [--watch] [--zip]
 * LABIB_API points it at another account server (http://localhost:… for one run here), LABIB_OUT puts it elsewhere.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync, crc32 } from 'node:zlib';
import react from '@vitejs/plugin-react';
import { build } from 'vite';
import { SITE } from '../../packages/brand/src/site.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const brand = resolve(root, '../packages/brand');
const dist = process.env.LABIB_OUT ? resolve(process.env.LABIB_OUT) : join(root, 'dist');
const watch = process.argv.includes('--watch');
// whatever called this (a test runner has its own), React's build and its JSX have to be of one kind
process.env.NODE_ENV = watch ? 'development' : 'production';
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const api = (process.env.LABIB_API || SITE.api).replace(/\/$/, '');
if (!/^https?:\/\/[^/]+$/.test(api)) throw new Error(`Not an account server's address: "${api}"`);

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

const shared = {
  root, configFile: false, base: './', logLevel: 'warn', publicDir: false,
  define: { __LABIB_API__: JSON.stringify(api), 'process.env.NODE_ENV': JSON.stringify(watch ? 'development' : 'production') },
  resolve: { dedupe: ['react', 'react-dom', 'zod'] },
};
const out = { outDir: dist, emptyOutDir: false, target: 'chrome120', minify: !watch, sourcemap: watch ? 'inline' : false, modulePreload: false, chunkSizeWarningLimit: 3000, ...(watch ? { watch: {} } : {}) };

await build({
  ...shared, plugins: [react()],
  build: { ...out, rollupOptions: { input: { panel: join(root, 'panel.html'), mic: join(root, 'mic.html'), background: join(root, 'src/background/index.ts') }, output: { entryFileNames: (c) => (c.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js'), chunkFileNames: 'assets/[name]-[hash].js' } } },
});
// each content script is one file with no imports: Chrome runs it as a classic script
for (const name of ['tab', 'page', 'x']) {
  await build({ ...shared, build: { ...out, rollupOptions: { input: join(root, `src/content/${name}.ts`), output: { format: 'iife', name: `labib_${name}`, entryFileNames: `content/${name}.js`, codeSplitting: false } } } });
}

const manifest = readFileSync(join(root, 'static/manifest.json'), 'utf8').replaceAll('__API__', api);
writeFileSync(join(dist, 'manifest.json'), `${JSON.stringify({ ...JSON.parse(manifest), version }, null, 2)}\n`);
cpSync(join(root, 'static/_locales'), join(dist, '_locales'), { recursive: true });
for (const n of [16, 32, 48, 128]) { mkdirSync(join(dist, 'icons'), { recursive: true }); cpSync(join(brand, `assets/icons/png/${n}x${n}.png`), join(dist, `icons/${n}.png`)); }

// what the manifest names has to be there, and no page may lean on a script the policy refuses
for (const f of ['background.js', 'panel.html', 'mic.html', 'content/tab.js', 'content/page.js', 'content/x.js']) if (!existsSync(join(dist, f))) throw new Error(`The build left out ${f}`);
for (const f of ['tab', 'page', 'x']) if (/^\s*(import|export)\b/m.test(readFileSync(join(dist, `content/${f}.js`), 'utf8'))) throw new Error(`content/${f}.js isn't one classic script`);
console.log(`Labib in Chrome ${version} for ${api}: ${relative(process.cwd(), dist) || dist}`);

if (process.argv.includes('--zip')) {
  const file = join(dist, `labib-chrome-${version}.zip`);
  writeFileSync(file, zip(dist));
  console.log(relative(process.cwd(), file));
}

/** A plain zip: enough for the store, and no package for it. The store keeps its own key, so `key` is left out. */
function zip(dir) {
  const names = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && !e.name.endsWith('.zip')).map((e) => relative(dir, join(e.parentPath, e.name)).replaceAll('\\', '/')).sort();
  const parts = [], central = [];
  let at = 0;
  for (const name of names) {
    let body = readFileSync(join(dir, name));
    if (name === 'manifest.json') { const { key: _key, ...m } = JSON.parse(body.toString()); body = Buffer.from(JSON.stringify(m, null, 2)); }
    const data = deflateRawSync(body), n = Buffer.from(name);
    const h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(8, 4); h.writeUInt16LE(0, 6); h.writeUInt16LE(0x21, 8); h.writeUInt32LE(crc32(body), 10); h.writeUInt32LE(data.length, 14); h.writeUInt32LE(body.length, 18); h.writeUInt16LE(n.length, 22);
    parts.push(Buffer.from('504b0304', 'hex'), h, n, data);
    const tail = Buffer.alloc(14); tail.writeUInt32LE(at, 10);
    central.push(Buffer.from('504b01021400', 'hex'), h.subarray(0, 26), tail, n);
    at += 30 + n.length + data.length;
  }
  const dirBytes = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(names.length, 8); end.writeUInt16LE(names.length, 10); end.writeUInt32LE(dirBytes.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dirBytes, end]);
}
