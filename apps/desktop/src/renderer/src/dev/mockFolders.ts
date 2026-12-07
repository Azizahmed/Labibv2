// LABIB: the whole file is Labib's (Settings › Agent capabilities › Folders in the mock preview)
/**
 * `?folders=1`: two folders allowed (one for every agent, one for Ledger alone); `?folders=rules`: the same, on a
 * computer where agents are kept to them only by the engines' own rules (Settings warns).
 */
import type { FileAccessStatus } from '@appubot/protocol';
import { IDS } from './mockIds';
import type { MockGateway } from './MockGateway';

const which = (): string => new URLSearchParams(location.search).get('folders') ?? '';

export function mockFoldersOption(g: MockGateway): void {
  if (!which()) return;
  g.db.settings = {
    ...g.db.settings,
    fileAccess: { folders: [{ path: '/Users/sarthak/Projects/website' }, { path: '/Users/sarthak/Documents/Invoices', botIds: [IDS.ledger] }] },
  };
  g.emit('settings.updated', g.db.settings); // the hello already carried the settings
}

export const mockFileAccessStatus = (): FileAccessStatus => (which() === 'rules' ? { level: 'rules', why: 'platform' } : { level: 'sandboxed' });
