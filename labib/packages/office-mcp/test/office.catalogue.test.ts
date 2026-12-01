/**
 * The catalogue in the installed app (Jadawel 1171 #48): main is one bundle inside app.asar, so the package's `data/`
 * isn't beside it. electron-builder ships the folder as `resources/catalogue/`, next to `resources/bridge/`, and the
 * host reads it from there; in development it reads the package's own folder.
 */
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { BUILTIN_DIR, loadCatalogueFromDir } from '@labib/catalogue/node';
import { createOfficeHost, defaultCatalogueDir } from '../src';
import { startOffice } from './harness';

const root = mkdtempSync(join(tmpdir(), 'labib-resources-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('the catalogue the Office manager hires from', () => {
  it('is read from resources/catalogue beside the bridge in an installed app', () => {
    const resources = join(root, 'resources');
    mkdirSync(join(resources, 'bridge'), { recursive: true });
    writeFileSync(join(resources, 'bridge', 'bridge.mjs'), '');
    cpSync(BUILTIN_DIR, join(resources, 'catalogue'), { recursive: true });
    const dir = defaultCatalogueDir(join(resources, 'bridge', 'bridge.mjs'));
    expect(dir).toBe(join(resources, 'catalogue'));
    expect(loadCatalogueFromDir(dir).teams.length).toBeGreaterThanOrEqual(12);
  });

  it('falls back to the package’s own folder in development', () => {
    expect(defaultCatalogueDir('/nonexistent/bridge.mjs')).toBe(BUILTIN_DIR);
    expect(defaultCatalogueDir(undefined)).toBe(BUILTIN_DIR);
  });

  it('catalogue_teams lists them through the host', async () => {
    const o = await startOffice();
    try {
      const r = await o.core.services.office!.call(o.manager, 'catalogue_teams', {});
      expect(r.isError).toBeFalsy();
      expect((JSON.parse(r.text.slice(r.text.indexOf('['), r.text.lastIndexOf(']') + 1)) as unknown[]).length).toBeGreaterThanOrEqual(12);
    } finally { await o.stop(); }
    expect(typeof createOfficeHost).toBe('function');
  });
});
