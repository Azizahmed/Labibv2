/**
 * LABIB: "Tidy my Downloads" checks the folders first (wave 3, #3c). While agents may not open Downloads on this computer,
 * the starter opens Settings › Folders with Downloads ready to add instead of sending a message the agent can only refuse;
 * Allow goes back to where the person was and sends it then. Allowed already, or on a cloud computer, it is sent at once.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const sent: unknown[][] = [];
vi.mock('../../../lib/actions', async (orig) => ({
  ...(await orig<typeof import('../../../lib/actions')>()),
  sendMessage: vi.fn(async (...a: unknown[]) => { sent.push(a); return true; }),
}));
let computer: 'local' | 'cloud' = 'local';
vi.mock('../../../lib/gateway', async (orig) => ({ ...(await orig<typeof import('../../../lib/gateway')>()), activeComputer: () => computer }));

describe('Tidy my Downloads checks the folders first', async () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {} }; });
  const { getState, setState } = await import('../../../lib/store');
  const { openRoutines, routinesOpen, closeRoutines } = await import('../../routines/routinesPage');
  const { folderToAllow } = await import('@labib/ui/folders');
  const { carryOnStarter, downloadsToAllow, runDownloadsStarter, waitingStarter } = await import('./folderStarter');

  const facts = (folders: { path: string; botIds?: string[] }[] | undefined, platform = 'linux', homeDir = '/home/sara') =>
    ({ settings: folders ? { fileAccess: { folders } } : {}, system: { homeDir, platform } }) as never;

  beforeEach(() => {
    sent.length = 0;
    computer = 'local';
    closeRoutines();
    setState({ settingsSection: null, settingsTarget: null, selectedBotId: 'a', ...(facts([]) as object) });
  });

  it('names Downloads until it, or a folder holding it, is allowed for that agent', () => {
    expect(downloadsToAllow(facts([]), 'a', 'local')).toBe('/home/sara/Downloads');
    expect(downloadsToAllow(facts([{ path: '/home/sara/Downloads', botIds: ['b'] }]), 'a', 'local')).toBe('/home/sara/Downloads');
    expect(downloadsToAllow(facts([{ path: '/home/sara/Downloads/' }]), 'a', 'local')).toBeNull();
    expect(downloadsToAllow(facts([{ path: '/home/sara', botIds: ['a'] }]), 'a', 'local')).toBeNull();
    expect(downloadsToAllow(facts([{ path: '/home/sar' }]), 'a', 'local')).toBe('/home/sara/Downloads');
    expect(downloadsToAllow(facts([], 'win32', 'C:\\Users\\Sara'), 'a', 'local')).toBe('C:\\Users\\Sara\\Downloads');
    expect(downloadsToAllow(facts([{ path: 'c:/users/sara/downloads' }], 'win32', 'C:\\Users\\Sara'), 'a', 'local')).toBeNull();
  });

  it('asks nothing on a cloud computer or a computer without folder rules', () => {
    expect(downloadsToAllow(facts([]), 'a', 'cloud')).toBeNull();
    expect(downloadsToAllow(facts(undefined), 'a', 'local')).toBeNull();
  });

  it('opens Settings › Folders with Downloads ready, then Allow goes back and sends the starter', async () => {
    openRoutines();
    expect(await runDownloadsStarter('a', 't1', 'Tidy my Downloads')).toBe(false);
    expect(sent).toHaveLength(0);
    expect(getState().settingsSection).toBe('folders');
    expect(folderToAllow(getState().settingsTarget)).toBe('/home/sara/Downloads');
    expect(waitingStarter()).toMatchObject({ botId: 'a', path: '/home/sara/Downloads' });
    carryOnStarter('/somewhere/else');
    expect(getState().settingsSection).toBe('folders');
    carryOnStarter('/home/sara/Downloads');
    expect(getState().settingsSection).toBeNull();
    expect(routinesOpen()).toBe(true);
    await vi.waitFor(() => expect(sent).toEqual([['a', 't1', 'Tidy my Downloads']]));
    expect(waitingStarter()).toBeNull();
  });

  it('sends at once when Downloads is allowed, and on a cloud computer', async () => {
    setState(facts([{ path: '/home/sara/Downloads' }]));
    expect(await runDownloadsStarter('a', null, 'go')).toBe(true);
    setState(facts([]));
    computer = 'cloud';
    expect(await runDownloadsStarter('a', null, 'go')).toBe(true);
    expect(sent).toHaveLength(2);
    expect(getState().settingsSection).toBeNull();
  });
});
