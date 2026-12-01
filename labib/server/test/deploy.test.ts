import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** What ships the server and checks it: the image installs only what runs, and CI's actions are pinned by commit. */
const ROOT = join(__dirname, '../../..');
const read = (f: string) => readFileSync(join(ROOT, f), 'utf8');

describe('the server image', () => {
  it('installs production dependencies only, and what runs the server is one of them', () => {
    const docker = read('Dockerfile.server');
    const install = /RUN pnpm install ([^\n]*)/.exec(docker)?.[1] ?? '';
    expect(install).toContain('--filter "@labib/server..."');
    expect(install).toMatch(/--prod(\s|$)/);
    expect(install).not.toContain('--prod=false');
    const pkg = JSON.parse(read('labib/server/package.json')) as { dependencies: Record<string, string>; devDependencies: Record<string, string> };
    // the CMD runs tsx, so it must survive a production install
    expect(docker).toContain('node_modules/.bin/tsx');
    expect(pkg.dependencies.tsx).toBeTruthy();
    expect(pkg.devDependencies.tsx).toBeUndefined();
    expect(pkg.dependencies.vitest).toBeUndefined();
  });
});

describe('Labib’s CI', () => {
  it('pins every action by its commit, not a tag that can move', () => {
    for (const f of ['.github/workflows/labib-ci.yml', '.github/workflows/labib-platforms.yml']) {
      const uses = [...read(f).matchAll(/uses:\s*([^\s#]+)/g)].map((m) => m[1]!);
      expect(uses.length, f).toBeGreaterThan(0);
      for (const u of uses) expect(u, `${f}: ${u}`).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
    }
  });
});
