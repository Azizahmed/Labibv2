import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { BROWSE_MAX, FolderRefused, browseFolders } from '../src';

const top = realpathSync(mkdtempSync(join(tmpdir(), 'labib-browse-')));
const home = join(top, 'home');
mkdirSync(join(home, 'Documents', 'Invoices 10'), { recursive: true });
mkdirSync(join(home, 'Documents', 'Invoices 2'));
mkdirSync(join(home, '.ssh'));
mkdirSync(join(home, 'many'));
mkdirSync(join(top, 'outside', 'secret'), { recursive: true });
writeFileSync(join(home, 'notes.txt'), 'x');
let linked = true;
try { symlinkSync(join(top, 'outside'), join(home, 'link'), 'junction'); } catch { linked = false; }
afterAll(() => rmSync(top, { recursive: true, force: true }));

describe('the folders of this computer, to choose one (`folders.browse`)', () => {
  it('lists folders by name: no files, no hidden ones, no links', async () => {
    const at = await browseFolders(home);
    expect(at).toEqual({ path: home, folders: ['Documents', 'many'].map((name) => ({ name, path: join(home, name) })) });
  });

  it('opens one, with the way back up', async () => {
    const at = await browseFolders(home, join(home, 'Documents'));
    expect(at.parent).toBe(home);
    expect(at.folders.map((f) => f.name)).toEqual(['Invoices 2', 'Invoices 10']);
  });

  it('never leaves the home folder, by a path, by dots or by a link', async () => {
    await expect(browseFolders(home, join(top, 'outside'))).rejects.toBeInstanceOf(FolderRefused);
    await expect(browseFolders(home, `${home}/Documents/../../outside`)).rejects.toBeInstanceOf(FolderRefused);
    await expect(browseFolders(home, 'Documents')).rejects.toBeInstanceOf(FolderRefused);
    if (linked) await expect(browseFolders(home, join(home, 'link'))).rejects.toBeInstanceOf(FolderRefused);
    await expect(browseFolders(home, join(home, 'gone'))).rejects.toThrow();
  });

  it('stops at a sensible number', async () => {
    for (let n = 0; n <= BROWSE_MAX; n++) mkdirSync(join(home, 'many', `f${n}`));
    const at = await browseFolders(home, join(home, 'many'));
    expect(at.folders).toHaveLength(BROWSE_MAX);
    expect(at.more).toBe(true);
  });
});
