/**
 * The packaged app (the AppImage) must carry @labib/tasks bundled into its main process. The desktop's main imports it
 * (`TASKS_INSTRUCTION` in services/bots.ts) and it is TypeScript source, so electron-vite has to bundle it: left external,
 * the packaged app `require`s src/index.ts from node_modules and stops at launch with ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING,
 * which no unit test sees. The check covers every @labib package the desktop depends on, not only this one.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '../../../..');
const desktop = join(root, 'apps/desktop');
const read = (path: string) => readFileSync(path, 'utf8');

/** the packages electron-vite bundles into main instead of leaving them in node_modules */
function bundledIntoMain(): string[] {
  const config = read(join(desktop, 'electron.vite.config.ts'));
  const main = config.slice(config.indexOf('main:'), config.indexOf('preload:'));
  const list = /externalizeDepsPlugin\(\{\s*exclude:\s*\[([^\]]*)\]/.exec(main)?.[1] ?? '';
  return [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]!);
}

/** the desktop's @labib dependencies whose entry is TypeScript source (Node can't load it from node_modules) */
function typescriptLabibDeps(): string[] {
  const deps = Object.keys((JSON.parse(read(join(desktop, 'package.json'))) as { dependencies: Record<string, string> }).dependencies);
  return deps.filter((name) => name.startsWith('@labib/')).filter((name) => {
    const pkg = JSON.parse(read(join(desktop, 'node_modules', name, 'package.json'))) as { main?: string };
    return /\.tsx?$/.test(pkg.main ?? '');
  });
}

describe('the packaged desktop app', () => {
  it('bundles @labib/tasks into its main process, which imports it', () => {
    expect(read(join(desktop, 'src/main/core/services/bots.ts'))).toContain("from '@labib/tasks'");
    expect(bundledIntoMain()).toContain('@labib/tasks');
  });

  it('bundles every @labib package it depends on that is TypeScript source', () => {
    const missing = typescriptLabibDeps().filter((name) => !bundledIntoMain().includes(name));
    expect(missing).toEqual([]);
  });
});
